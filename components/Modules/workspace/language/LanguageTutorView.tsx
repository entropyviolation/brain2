/**
 * LanguageTutorView — the language tutor (`language-tutor`).
 *
 * One room, in the language being learned. French, Spanish, Italian, Mandarin,
 * and Japanese. The level is the Language study copy. A new script at A1
 * starts with the alphabet. Sounds stay available as a reference. Conversation
 * is text, voice, or both. The twenty is written blind, corrected, then
 * rewritten without the correction, and a finished day becomes a lesson.
 * An exam follows the real test's shape and can set the level.
 *
 * Records are items on the module's lists. Points are marks on the Marks list.
 */
"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import type { AttributeValue, Task } from "@/lib/types"
import type { ModuleInstance, ModuleView } from "@/lib/modules-store"
import { useModulesStore } from "@/lib/modules-store"
import { useTaskStore } from "@/lib/task-store"
import { createListItem, withCategoryDefaults } from "@/lib/item-utils"
import { withItemWriteSource } from "@/lib/item-write-source"
import { formatLocalDateKey } from "@/lib/date-utils"
import { useDashboardStore } from "@/lib/widgets/dashboard-store"
import { useVocabStore } from "@/lib/vocab-store"
import { speak } from "@/lib/vocab-speech"
import { VOCAB_LANG_ENDONYM, VOCAB_LANG_LABEL, vocabLevelsFor } from "@/lib/vocab-words"
import {
  CEFR_LABEL,
  CEFR_LEVELS,
  examLevelName,
  isCefrLevel,
  vocabLevelForCefr,
  type CefrLevel,
} from "@/lib/widgets/language-levels"
import { applyCefrLevel } from "@/components/Home/widgets/language-study-settings"
import { tutorAsk } from "@/lib/language-tutor/call"
import {
  buildLevelPaper,
  scorePaper,
  suggestedLevel,
  writingPoints,
  type Paper,
} from "@/lib/language-tutor/exams"
import {
  isTutorLang,
  needsScript,
  skillLabel,
  tutorCopy,
  tutorEndonym,
  tutorFace,
  tutorSpeechTag,
  type CopyKey,
  type TutorLang,
  type TutorPage,
} from "@/lib/language-tutor/languages"
import {
  correctionRequest,
  lessonRequest,
  parseCorrections,
  parseGrade,
  parseLesson,
  parseTalk,
  retryRequest,
  talkRequest,
  writingRequest,
  type TutorLesson,
} from "@/lib/language-tutor/prompts"
import {
  examItems,
  lessonAttrs,
  lessonItems,
  markItems,
  sentenceAttrs,
  sentenceItems,
  talkItems,
} from "@/lib/language-tutor/records"
import {
  POINTS,
  examPoints,
  hasRef,
  learnedRefs,
  nextTalkPoints,
  retryPoints,
  scoreOf,
} from "@/lib/language-tutor/score"
import {
  drillChoices,
  drillSets,
  drillsFor,
  gateDrills,
  nextDrill,
  practiceLocked,
  readRef,
  writeRef,
  type Drill,
} from "@/lib/language-tutor/script"
import { soundsFor } from "@/lib/language-tutor/sounds"
import {
  applyCorrections,
  applyRetryGrade,
  beginRetry,
  correctionVisible,
  mergeTwenty,
  phaseOf,
  rowView,
  setRetry,
  type SentenceRow,
} from "@/lib/language-tutor/sentences"
import "./language-tutor.css"

const WRITE = { surface: "module", name: "Language tutor" } as const

const SET_NAME: Record<string, string> = {
  hira: "ひらがな",
  "hira-voice": "がざだばぱ",
  kata: "カタカナ",
  "kata-voice": "ガザダバパ",
  "hira-yoon": "ゃゅょ",
  "kata-yoon": "ャュョ",
  initial: "声母",
  final: "韵母",
  tone: "声调",
  hanzi: "汉字",
}

const SET_READING: Record<string, string> = {
  hira: "Hiragana",
  "hira-voice": "Dakuten",
  kata: "Katakana",
  "kata-voice": "Dakuten",
  "hira-yoon": "Yoon",
  "kata-yoon": "Yoon",
  initial: "shēngmǔ",
  final: "yùnmǔ",
  tone: "shēngdiào",
  hanzi: "hànzì",
}

type SpeechRec = {
  lang: string
  interimResults: boolean
  continuous: boolean
  onresult: ((event: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null
  onerror: (() => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
}

function speechCtor(): (new () => SpeechRec) | null {
  if (typeof window === "undefined") return null
  const host = window as unknown as { SpeechRecognition?: new () => SpeechRec; webkitSpeechRecognition?: new () => SpeechRec }
  return host.SpeechRecognition ?? host.webkitSpeechRecognition ?? null
}

function Cap({
  children,
  sub,
  onClick,
  primary,
  pressed,
  disabled,
}: {
  children: string
  sub?: string
  onClick?: () => void
  primary?: boolean
  pressed?: boolean
  disabled?: boolean
}) {
  const cls = ["todo-cap", primary ? "is-primary" : "", pressed ? "is-mod" : ""].filter(Boolean).join(" ")
  return (
    <button type="button" className={cls} data-no95 onClick={onClick} disabled={disabled} aria-pressed={pressed || undefined}>
      <span>
        {children}
        {sub ? <span className="lt-sub">{sub}</span> : null}
      </span>
    </button>
  )
}

export function LanguageTutorView({ view, module }: { view: ModuleView; module?: ModuleInstance }) {
  const tasks = useTaskStore((s) => s.tasks)
  const lists = useTaskStore((s) => s.lists)
  const addTask = useTaskStore((s) => s.addTask)
  const updateTask = useTaskStore((s) => s.updateTask)
  const updateModule = useModulesStore((s) => s.updateModule)
  const copies = useDashboardStore((s) => s.copies)
  const favorites = useVocabStore((s) => s.favorites)

  const savedLang = isTutorLang(module?.config.tutorLang) ? module.config.tutorLang : "fr"
  const [lang, setLang] = useState<TutorLang>(() => readFocus() ?? savedLang)
  const [page, setPage] = useState<TutorPage>("home")
  const [rows, setRows] = useState<SentenceRow[]>(() => mergeTwenty([]))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [mode, setMode] = useState<"text" | "voice" | "both">("both")
  const [draft, setDraft] = useState("")
  const [hearing, setHearing] = useState(false)
  const [glossOn, setGlossOn] = useState(false)
  const [setId, setSetId] = useState("")
  const [study, setStudy] = useState<Drill | null>(null)
  const [drill, setDrill] = useState<{ drill: Drill; side: "read" | "write"; choices: { text: string; ok: boolean }[]; miss: boolean } | null>(null)
  const [paper, setPaper] = useState<Paper | null>(null)
  const [step, setStep] = useState(0)
  const [picks, setPicks] = useState<(number | null)[]>([])
  const [shown, setShown] = useState(false)
  const [writing, setWriting] = useState("")
  const [result, setResult] = useState<{ percent: number; passed: boolean; review: string; level: CefrLevel } | null>(null)
  const [openWorksheet, setOpenWorksheet] = useState<Set<number>>(new Set())
  const editing = useRef(false)
  const rowsRef = useRef(rows)
  const busyRef = useRef(false)
  const mic = useRef<SpeechRec | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  const today = formatLocalDateKey(new Date())
  const copy = copies.find((item) => item.kind === "vocab" && (item.key === lang || item.settings.lang === lang))
  const native = copy?.settings.role === "native"
  const cefr: CefrLevel = isCefrLevel(copy?.settings.cefr) ? copy.settings.cefr : "A1"
  const tag = tutorSpeechTag(lang)
  const ids = {
    sentences: view.config.categoryId,
    lessons: view.config.lessonsCategoryId,
    exams: view.config.examsCategoryId,
    talk: view.config.talkCategoryId,
    marks: view.config.marksCategoryId,
  }

  const inList = (id?: string) => (id ? tasks.filter((task) => task.lists?.includes(id)) : [])
  const marks = useMemo(() => markItems(inList(ids.marks)), [tasks, ids.marks])
  const learned = useMemo(() => learnedRefs(marks, lang), [marks, lang])
  const score = useMemo(() => scoreOf(marks, lang, today), [marks, lang, today])
  const locked = practiceLocked(lang, cefr, learned, native)
  const savedRows = useMemo(() => mergeTwenty(sentenceItems(inList(ids.sentences), lang, today).map((item) => item.row)), [tasks, ids.sentences, lang, today])
  const savedKey = JSON.stringify(savedRows)
  const talks = useMemo(() => talkItems(inList(ids.talk), lang), [tasks, ids.talk, lang])
  const lessons = useMemo(() => lessonItems(inList(ids.lessons), lang), [tasks, ids.lessons, lang])
  const exams = useMemo(() => examItems(inList(ids.exams), lang), [tasks, ids.exams, lang])
  const phase = phaseOf(rows)
  const gate = gateDrills(lang)
  const gateKnown = gate.filter((item) => learned.has(readRef(item.id)) && learned.has(writeRef(item.id))).length

  useEffect(() => {
    const focus = readFocus()
    if (!focus) return
    clearFocus()
    setLang(focus)
    if (module) updateModule(module.id, { config: { tutorLang: focus } })
  }, [module, updateModule])

  useEffect(() => {
    if (!editing.current) {
      rowsRef.current = savedRows
      setRows(savedRows)
    }
  }, [savedKey]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (locked && (page === "talk" || page === "twenty" || page === "exam")) setPage("letters")
  }, [locked, page])

  useEffect(() => () => {
    mic.current?.stop()
    abortRef.current?.abort()
  }, [])

  function face(key: CopyKey) {
    return tutorFace(lang, key, locked)
  }

  function say(text: string, slow = cefr === "A1" || cefr === "A2") {
    speak(text, tag, { slow })
  }

  function signal() {
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    return controller.signal
  }

  function addItem(listId: string | undefined, title: string, attributes: Record<string, AttributeValue>) {
    if (!listId) return
    const list = lists.find((item) => item.id === listId)
    if (!list) return
    const seeded = withCategoryDefaults(createListItem(title, [listId]), list)
    const item: Task = { ...seeded, attributes: { ...(seeded.attributes ?? {}), ...attributes } }
    withItemWriteSource(WRITE, () => addTask(item))
  }

  function patch(id: string, attributes: Record<string, AttributeValue>) {
    const task = useTaskStore.getState().tasks.find((item) => item.id === id)
    if (!task) return
    withItemWriteSource(WRITE, () => updateTask({ ...task, attributes: { ...(task.attributes || {}), ...attributes } }))
  }

  function persistRow(row: SentenceRow) {
    if (!ids.sentences) return
    if (!row.draft.trim() && !row.correction.trim()) return
    const current = useTaskStore.getState().tasks.filter((task) => task.lists?.includes(ids.sentences!))
    const existing = sentenceItems(current, lang, today).find((item) => item.row.n === row.n)
    const attributes = sentenceAttrs(lang, today, row)
    if (existing) patch(existing.id, attributes)
    else addItem(ids.sentences, `${lang} ${today} ${row.n}`, attributes)
  }

  function award(kind: string, points: number, ref: string) {
    if (!ids.marks || points <= 0) return
    const current = markItems(useTaskStore.getState().tasks.filter((task) => task.lists?.includes(ids.marks!)))
    if (hasRef(current, lang, ref)) return
    addItem(ids.marks, ref, { language: lang, day: today, kind, points, ref })
  }

  function chooseLang(next: TutorLang) {
    setLang(next)
    setPage("home")
    setPaper(null)
    setResult(null)
    setDrill(null)
    setError("")
    if (module) updateModule(module.id, { config: { tutorLang: next } })
  }

  function takeLevel(level: CefrLevel) {
    if (copy) applyCefrLevel(copy.id, lang, level)
    else {
      useVocabStore.getState().addLanguage(lang)
      useVocabStore.getState().setLevel(lang, vocabLevelForCefr(level, vocabLevelsFor(lang)))
    }
  }

  async function correctDrafts() {
    const source = rowsRef.current
    if (phaseOf(source) === "write" || busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setError("")
    try {
      const parsed = await tutorAsk(correctionRequest(VOCAB_LANG_LABEL[lang], cefr, source), parseCorrections, signal())
      const next = applyCorrections(source, parsed)
      rowsRef.current = next
      setRows(next)
      next.forEach((row) => {
        persistRow(row)
        if (row.draft.trim()) award("draft", POINTS.draft, `draft:${today}:${row.n}`)
      })
    } catch {
      setError("model")
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  async function gradeRetry(n: number) {
    const row = rowsRef.current.find((item) => item.n === n)
    if (!row || busyRef.current || !row.retry.trim()) return
    busyRef.current = true
    setBusy(true)
    setError("")
    try {
      const parsed = await tutorAsk(retryRequest(VOCAB_LANG_LABEL[lang], cefr, row), parseGrade, signal())
      const next = applyRetryGrade(rowsRef.current, n, parsed.grade, parsed.review)
      rowsRef.current = next
      setRows(next)
      const graded = next.find((item) => item.n === n)
      if (graded) {
        persistRow(graded)
        award("retry", retryPoints(graded.retryGrade ?? 0), `retry:${today}:${n}`)
      }
    } catch {
      setError("model")
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  async function makeLesson() {
    if (phaseOf(rowsRef.current) !== "lesson" || busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setError("")
    try {
      const lesson = await tutorAsk(lessonRequest(VOCAB_LANG_LABEL[lang], cefr, rowsRef.current), parseLesson, signal())
      addItem(ids.lessons, lesson.title, lessonAttrs(lang, today, cefr, lesson))
      setPage("lesson")
    } catch {
      setError("model")
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  async function sendTalk(text: string) {
    const said = text.trim()
    if (!said || busyRef.current || locked) return
    busyRef.current = true
    setDraft("")
    setBusy(true)
    setError("")
    addItem(ids.talk, said.slice(0, 48), { language: lang, day: today, role: "me", text: said, gloss: "", mode })
    award("talk", nextTalkPoints(markItems(useTaskStore.getState().tasks.filter((task) => ids.marks && task.lists?.includes(ids.marks))), lang, today), `talk:${today}:${Date.now()}`)
    const history = [...talks.slice(-11).map((turn) => ({ role: turn.role, text: turn.text })), { role: "me" as const, text: said }]
    const facts = studyFacts()
    try {
      const reply = await tutorAsk(talkRequest(VOCAB_LANG_LABEL[lang], cefr, history, facts), parseTalk, signal())
      addItem(ids.talk, reply.reply.slice(0, 48), { language: lang, day: today, role: "tutor", text: reply.reply, gloss: reply.gloss, mode })
      if (mode !== "text") say(reply.reply)
    } catch {
      setError("model")
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  async function greet() {
    if (busyRef.current || talks.length) return
    busyRef.current = true
    setBusy(true)
    setError("")
    try {
      const reply = await tutorAsk(talkRequest(VOCAB_LANG_LABEL[lang], cefr, [], studyFacts()), parseTalk, signal())
      addItem(ids.talk, reply.reply.slice(0, 48), { language: lang, day: today, role: "tutor", text: reply.reply, gloss: reply.gloss, mode })
      if (mode !== "text") say(reply.reply)
    } catch {
      setError("model")
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  function studyFacts(): string[] {
    const facts: string[] = []
    const words = favorites[lang] ?? []
    if (words.length) facts.push(`Words they saved: ${words.slice(-12).join(", ")}`)
    const notes = rows.map((row) => row.note).filter(Boolean).slice(0, 4)
    if (notes.length) facts.push(`Notes from today's sentences: ${notes.join(" | ")}`)
    const latest = lessons[lessons.length - 1]
    if (latest) facts.push(`Latest lesson: ${latest.lesson.title}`)
    return facts
  }

  function hear() {
    const Ctor = speechCtor()
    if (!Ctor) {
      setError("mic")
      return
    }
    mic.current?.stop()
    const rec = new Ctor()
    mic.current = rec
    rec.lang = tag
    rec.interimResults = true
    rec.continuous = false
    rec.onresult = (event) => {
      let interim = ""
      let finalText = ""
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const piece = event.results[i]?.[0]?.transcript ?? ""
        if (event.results[i]?.isFinal) finalText += piece
        else interim += piece
      }
      if (interim) setDraft(interim)
      if (finalText) {
        if (mode === "voice") void sendTalk(finalText)
        else setDraft(finalText)
      }
    }
    rec.onerror = () => setHearing(false)
    rec.onend = () => setHearing(false)
    setHearing(true)
    try {
      rec.start()
    } catch {
      setHearing(false)
      setError("mic")
    }
  }

  function openDrill(item: Drill, side: "read" | "write") {
    setStudy(null)
    setDrill({ drill: item, side, choices: drillChoices(lang, item, side === "read" ? "reading" : "face", Math.random), miss: false })
    if (side === "write") say(item.say)
  }

  function answerDrill(ok: boolean) {
    if (!drill) return
    if (!ok) {
      setDrill({ ...drill, miss: true })
      return
    }
    const ref = drill.side === "read" ? readRef(drill.drill.id) : writeRef(drill.drill.id)
    award("glyph", drill.side === "read" ? POINTS.glyphRead : POINTS.glyphWrite, ref)
    const learnedNext = new Set(learned)
    learnedNext.add(ref)
    const following = nextDrill(lang, learnedNext)
    if (following) openDrill(following.drill, following.side)
    else setDrill(null)
  }

  function startPaper(level: CefrLevel) {
    const next = buildLevelPaper(lang, level)
    setPaper(next)
    setStep(0)
    setPicks(next.items.map(() => null))
    setShown(false)
    setWriting("")
    setResult(null)
    const first = next.items[0]
    if (first?.passage) say(first.passage)
  }

  async function finishPaper() {
    if (!paper || busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setError("")
    try {
      let writingScore: number | null = null
      let review = ""
      if (writing.trim()) {
        try {
          const graded = await tutorAsk(writingRequest(VOCAB_LANG_LABEL[lang], paper.level, paper.writing.prompt, writing), parseGrade, signal())
          writingScore = writingPoints(graded.grade, paper.writing.worth)
          review = graded.review
        } catch {
          setError("model")
        }
      }
      const scored = scorePaper(paper, picks, writingScore)
      const level = suggestedLevel(paper.level, scored.passed, scored.percent)
      setResult({ percent: scored.percent, passed: scored.passed, review, level })
      addItem(ids.exams, `${paper.levelName} ${today}`, {
        language: lang,
        day: today,
        level: paper.level,
        exam: paper.examName,
        score: scored.correct,
        total: scored.total,
        passed: scored.passed,
        placed: level,
      })
      award("exam", examPoints(scored.percent), `exam:${today}:${paper.level}:${Date.now()}`)
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  if (!ids.sentences) return <p className="lt-quiet">This view needs the Language tutor lists.</p>

  const pages: TutorPage[] = ["home", ...(needsScript(lang) ? (["letters"] as const) : []), "sounds", "talk", "twenty", "exam", "lesson"]
  const latestLesson = lessons[lessons.length - 1]
  const activeSet = setId || drillSets(lang)[0] || ""
  const chart = drillsFor(lang).filter((item) => item.set === activeSet)

  return (
    <div className="lt" lang={tag}>
      <div className="lt-rail" role="tablist">
        {pages.map((id) => {
          const label = face(id)
          const blocked = locked && (id === "talk" || id === "twenty" || id === "exam")
          return (
            <Cap key={id} pressed={page === id} disabled={blocked} sub={label.sub} onClick={() => setPage(id)}>
              {label.main}
            </Cap>
          )
        })}
      </div>

      {error === "model" ? <p className="lt-quiet">{tutorCopy(lang, "modelDown")}</p> : null}
      {error === "mic" ? <p className="lt-quiet">No speech recognition in this browser.</p> : null}

      {page === "home" ? (
        <section>
          <h2 className="lt-title">{tutorEndonym(lang)}</h2>
          <p className="lt-quiet">
            {cefr} · {CEFR_LABEL[cefr]} · {examLevelName(lang, cefr)}
          </p>
          <div className="lt-meters">
            <div className="lt-meter">
              <p className="lt-kicker">{face("score").main}</p>
              <span className="lt-num">{score.points}</span>
            </div>
            <div className="lt-meter">
              <p className="lt-kicker">{face("streak").main}</p>
              <span className="lt-num">{score.streak}</span>
            </div>
            <div className="lt-meter">
              <p className="lt-kicker">{face("level").main}</p>
              <span className="lt-num">{cefr}</span>
            </div>
            {needsScript(lang) ? (
              <div className="lt-meter">
                <p className="lt-kicker">{face("letters").main}</p>
                <span className="lt-num">
                  {gateKnown}/{gate.length}
                </span>
              </div>
            ) : null}
          </div>
          <div className="lt-row">
            {(["fr", "es", "it", "zh", "ja"] as const).map((id) => (
              <Cap key={id} pressed={lang === id} onClick={() => chooseLang(id)}>
                {VOCAB_LANG_ENDONYM[id]}
              </Cap>
            ))}
          </div>
          {locked ? <p className="lt-quiet">{face("locked").main}</p> : null}
          <div className="lt-row">
            <Cap primary onClick={() => setPage(locked ? "letters" : "twenty")}>
              {locked ? face("letters").main : face("twenty").main}
            </Cap>
          </div>
        </section>
      ) : null}

      {page === "letters" && needsScript(lang) ? (
        <section>
          <h2 className="lt-title">{face("letters").main}</h2>
          <p className="lt-quiet">{face("lettersHelp").main}</p>
          <div className="lt-row">
            {drillSets(lang).map((id) => (
              <Cap key={id} pressed={activeSet === id} onClick={() => setSetId(id)}>
                {locked ? SET_READING[id] ?? id : SET_NAME[id] ?? id}
              </Cap>
            ))}
            <Cap
              primary
              disabled={!nextDrill(lang, learned)}
              onClick={() => {
                const next = nextDrill(lang, learned)
                if (next) openDrill(next.drill, next.side)
              }}
            >
              {face("drill").main}
            </Cap>
          </div>
          {drill ? (
            <div className="lt-panel">
              <p className="lt-kicker">{face(drill.side).main}</p>
              {drill.side === "read" || drill.miss ? <p className="lt-glyph">{drill.drill.face}</p> : null}
              {drill.side === "write" || drill.miss ? <p className="lt-reading">{drill.drill.reading}</p> : null}
              {drill.miss ? <p className="lt-quiet">{drill.drill.note}</p> : null}
              <div className="lt-row">
                <Cap onClick={() => say(drill.drill.say)}>{face("listen").main}</Cap>
                {drill.miss ? (
                  <Cap onClick={() => openDrill(drill.drill, drill.side)}>{face("again").main}</Cap>
                ) : (
                  drill.choices.map((choice) => (
                    <Cap key={choice.text} onClick={() => answerDrill(choice.ok)}>
                      {choice.text}
                    </Cap>
                  ))
                )}
              </div>
            </div>
          ) : null}
          {study && !drill ? (
            <div className="lt-panel">
              <p className="lt-glyph">{study.face}</p>
              <p className="lt-reading">{study.reading}</p>
              <p className="lt-quiet">{study.note}</p>
              <Cap onClick={() => say(study.say)}>{face("listen").main}</Cap>
            </div>
          ) : null}
          <div className="lt-chart">
            {chart.map((item) => {
              const known = learned.has(readRef(item.id)) && learned.has(writeRef(item.id))
              return (
                <Cap key={item.id} pressed={known} onClick={() => { setDrill(null); setStudy(item) }}>
                  {item.face}
                </Cap>
              )
            })}
          </div>
        </section>
      ) : null}

      {page === "sounds" ? (
        <section>
          <h2 className="lt-title">{face("sounds").main}</h2>
          <p className="lt-quiet">{tutorCopy(lang, "soundsHelp")}</p>
          {soundsFor(lang).map((group) => (
            <div key={group.id} className="lt-panel">
              <h3 className="lt-kicker">
                {group.title}
                {group.reading ? <span className="lt-sub">{group.reading}</span> : null}
              </h3>
              {group.sounds.map((sound) => (
                <div key={sound.id} className="lt-sound">
                  <strong>{sound.symbol}</strong>
                  <p>
                    {sound.ipa ? <span className="lt-quiet">/{sound.ipa}/ </span> : null}
                    {sound.how}
                    <span className="lt-sub">{sound.example}</span>
                  </p>
                  <div className="lt-row">
                    <Cap onClick={() => say(sound.say, true)}>{face("listen").main}</Cap>
                    <Cap
                      pressed={hasRef(marks, lang, sound.id)}
                      disabled={hasRef(marks, lang, sound.id)}
                      onClick={() => award("sound", POINTS.sound, sound.id)}
                    >
                      {face("gotIt").main}
                    </Cap>
                  </div>
                </div>
              ))}
            </div>
          ))}
        </section>
      ) : null}

      {page === "talk" ? (
        <section>
          <h2 className="lt-title">{face("talk").main}</h2>
          <div className="lt-row">
            {(["text", "voice", "both"] as const).map((id) => (
              <Cap key={id} pressed={mode === id} onClick={() => setMode(id)}>
                {face(id).main}
              </Cap>
            ))}
            <Cap pressed={glossOn} onClick={() => setGlossOn((value) => !value)}>
              {face("gloss").main}
            </Cap>
          </div>
          <div className="lt-talk">
            {talks.length === 0 ? <p className="lt-quiet">{tutorCopy(lang, "emptyTalk")}</p> : null}
            {talks.map((turn) => (
              <div key={turn.id} className={turn.role === "me" ? "lt-bubble is-me" : "lt-bubble"}>
                <span className="lt-who">{turn.role === "me" ? tutorCopy(lang, "you") : tutorCopy(lang, "tutor")}</span>
                <p>{turn.text}</p>
                {glossOn && turn.gloss ? <p className="lt-quiet">{turn.gloss}</p> : null}
                {turn.role === "tutor" ? (
                  <Cap onClick={() => say(turn.text)}>{face("listen").main}</Cap>
                ) : null}
              </div>
            ))}
          </div>
          <div className="lt-row">
            {mode !== "voice" ? (
              <input
                className="lt-field"
                value={draft}
                lang={tag}
                spellCheck={false}
                placeholder={tutorCopy(lang, "talkPlaceholder")}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") void sendTalk(draft)
                }}
              />
            ) : null}
            {mode !== "text" ? (
              <Cap pressed={hearing} onClick={hear}>
                {face("voice").main}
              </Cap>
            ) : null}
            {talks.length === 0 ? (
              <Cap primary disabled={busy} onClick={() => void greet()}>
                {face("start").main}
              </Cap>
            ) : (
              <Cap primary disabled={busy || !draft.trim()} onClick={() => void sendTalk(draft)}>
                {face("send").main}
              </Cap>
            )}
          </div>
        </section>
      ) : null}

      {page === "twenty" ? (
        <section>
          <h2 className="lt-title">{face("twenty").main}</h2>
          {phase === "write" ? <p className="lt-quiet">{tutorCopy(lang, "twentyHelp")}</p> : null}
          {phase === "retry" ? <p className="lt-quiet">{tutorCopy(lang, "twentyHold")}</p> : null}
          <div className="lt-lines">
            {rows.map((row) => {
              const viewRow = rowView(row)
              const showFix = correctionVisible(rows, row.n)
              return (
                <div key={row.n} className="lt-line">
                  <span className="lt-n">{row.n}</span>
                  <div>
                    {phase === "write" || viewRow.mode === "draft" ? (
                      <textarea
                        className="lt-area"
                        lang={tag}
                        spellCheck={false}
                        autoCorrect="off"
                        value={row.draft}
                        onFocus={() => {
                          editing.current = true
                        }}
                        onChange={(event) => {
                          const text = event.target.value
                          editing.current = true
                          setRows((current) => {
                            const next = current.map((item) => (item.n === row.n ? { ...item, draft: text } : item))
                            rowsRef.current = next
                            return next
                          })
                        }}
                        onBlur={(event) => {
                          editing.current = false
                          const text = event.target.value
                          const current = rowsRef.current.find((item) => item.n === row.n)
                          if (!current) return
                          const next = { ...current, draft: text }
                          rowsRef.current = rowsRef.current.map((item) => (item.n === row.n ? next : item))
                          persistRow(next)
                        }}
                      />
                    ) : (
                      <p>{row.draft}</p>
                    )}
                    {viewRow.mode === "retry" ? (
                      <textarea
                        className="lt-area"
                        lang={tag}
                        spellCheck={false}
                        value={row.retry}
                        onChange={(event) => {
                          const text = event.target.value
                          setRows((current) => {
                            const next = setRetry(current, row.n, text)
                            rowsRef.current = next
                            return next
                          })
                        }}
                      />
                    ) : null}
                    {showFix ? (
                      <p className="lt-correction">
                        <span className="lt-kicker">{tutorCopy(lang, "correction")}</span> {row.correction}
                        {row.note ? <span className="lt-quiet"> {row.note}</span> : null}
                        {viewRow.showDraftGrade && row.draftGrade != null ? (
                          <span className="lt-quiet"> {row.draftGrade}</span>
                        ) : null}
                      </p>
                    ) : null}
                    {viewRow.showReview ? (
                      <p className={row.retryGrade != null && row.retryGrade >= 70 ? "lt-good" : "lt-bad"}>
                        {row.review} {row.retryGrade ?? ""}
                      </p>
                    ) : null}
                    <div className="lt-row">
                      {viewRow.mode === "corrected" ? (
                        <Cap
                          onClick={() => {
                            const next = beginRetry(rowsRef.current, row.n)
                            rowsRef.current = next
                            setRows(next)
                            const begun = next.find((item) => item.n === row.n)
                            if (begun) persistRow(begun)
                          }}
                        >
                          {face("retry").main}
                        </Cap>
                      ) : null}
                      {viewRow.mode === "retry" ? (
                        <Cap primary disabled={busy || !row.retry.trim()} onClick={() => void gradeRetry(row.n)}>
                          {face("check").main}
                        </Cap>
                      ) : null}
                      {showFix ? <Cap onClick={() => say(row.correction)}>{face("listen").main}</Cap> : null}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
          <div className="lt-row">
            {phase === "write" || phase === "correct" ? (
              <Cap primary disabled={busy || phase === "write"} onClick={() => void correctDrafts()}>
                {face("submit").main}
              </Cap>
            ) : null}
            {phase === "lesson" ? (
              <Cap primary disabled={busy} onClick={() => void makeLesson()}>
                {face("lessonReady").main}
              </Cap>
            ) : null}
          </div>
        </section>
      ) : null}

      {page === "exam" ? (
        <section>
          <h2 className="lt-title">{face("exam").main}</h2>
          {!paper ? (
            <>
              <p className="lt-quiet">{tutorCopy(lang, "examHelp")}</p>
              <div className="lt-row">
                {CEFR_LEVELS.map((level) => (
                  <Cap key={level} primary={level === cefr} onClick={() => startPaper(level)}>
                    {`${level} · ${examLevelName(lang, level)}`}
                  </Cap>
                ))}
              </div>
              {exams.slice(-3).reverse().map((item) => (
                <p key={item.id} className="lt-quiet">
                  {item.day} · {item.exam} {item.level} · {item.score}/{item.total} · {item.passed ? tutorCopy(lang, "passed") : tutorCopy(lang, "failed")}
                </p>
              ))}
            </>
          ) : result ? (
            <div className="lt-panel">
              <p className="lt-num">{result.percent}</p>
              <p>{result.passed ? tutorCopy(lang, "passed") : tutorCopy(lang, "failed")}</p>
              {result.review ? <p>{result.review}</p> : null}
              <div className="lt-row">
                <Cap primary onClick={() => takeLevel(result.level)}>
                  {`${tutorCopy(lang, "useLevel")} ${result.level}`}
                </Cap>
                <Cap onClick={() => { setPaper(null); setResult(null) }}>{face("again").main}</Cap>
              </div>
            </div>
          ) : step < paper.items.length ? (
            <ExamStep
              paper={paper}
              step={step}
              shown={shown}
              lang={lang}
              onHear={() => {
                const item = paper.items[step]
                if (item?.passage) say(item.passage)
              }}
              onPick={(index) => {
                setPicks((current) => current.map((pick, at) => (at === step ? index : pick)))
                setShown(true)
              }}
              pick={picks[step] ?? null}
              onNext={() => {
                const next = step + 1
                setStep(next)
                setShown(false)
                const item = paper.items[next]
                if (item?.passage) say(item.passage)
              }}
            />
          ) : (
            <div className="lt-panel">
              <p className="lt-kicker">{tutorCopy(lang, "writing")}</p>
              <p>{paper.writing.prompt}</p>
              <textarea className="lt-area" lang={tag} spellCheck={false} value={writing} onChange={(event) => setWriting(event.target.value)} />
              <Cap primary disabled={busy} onClick={() => void finishPaper()}>
                {face("submit").main}
              </Cap>
            </div>
          )}
        </section>
      ) : null}

      {page === "lesson" ? (
        <section>
          <h2 className="lt-title">{face("lesson").main}</h2>
          {latestLesson ? <LessonBody lang={lang} lesson={latestLesson.lesson} open={openWorksheet} onOpen={(index) => {
            setOpenWorksheet((current) => new Set(current).add(index))
            award("worksheet", POINTS.worksheet, `ws:${latestLesson.id}:${index}`)
          }} /> : <p className="lt-quiet">{face("lessonReady").main}</p>}
        </section>
      ) : null}
    </div>
  )
}

function readFocus(): TutorLang | null {
  if (typeof window === "undefined") return null
  try {
    const value = window.sessionStorage.getItem("brain2-tutor-focus")
    return isTutorLang(value) ? value : null
  } catch {
    return null
  }
}

function clearFocus() {
  try {
    window.sessionStorage.removeItem("brain2-tutor-focus")
  } catch {
    // The room keeps the language it already opened.
  }
}

function ExamStep({
  paper,
  step,
  shown,
  pick,
  lang,
  onHear,
  onPick,
  onNext,
}: {
  paper: Paper
  step: number
  shown: boolean
  pick: number | null
  lang: TutorLang
  onHear: () => void
  onPick: (index: number) => void
  onNext: () => void
}) {
  const item = paper.items[step]
  if (!item) return null
  return (
    <div className="lt-panel">
      <p className="lt-kicker">
        {skillLabel(lang, item.skill)} · {step + 1}/{paper.items.length}
      </p>
      {item.passage && item.skill === "listening" ? <Cap onClick={onHear}>{tutorCopy(lang, "listen")}</Cap> : null}
      {item.passage && item.skill !== "listening" ? <p>{item.passage}</p> : null}
      {item.passage && item.skill === "listening" && shown ? <p className="lt-quiet">{item.passage}</p> : null}
      <p>{item.stem}</p>
      <div className="lt-lines">
        {item.choices.map((choice, index) => {
          const right = index === item.answer
          const mine = pick === index
          return (
            <div key={`${index}-${choice}`} className="lt-choice">
              <Cap disabled={shown} pressed={mine} onClick={() => onPick(index)}>
                {String(index + 1)}
              </Cap>
              <p className={shown && right ? "lt-good" : shown && mine ? "lt-bad" : undefined}>{choice}</p>
            </div>
          )
        })}
      </div>
      {shown ? <p className="lt-quiet">{item.why}</p> : null}
      {shown ? (
        <Cap primary onClick={onNext}>
          {tutorCopy(lang, "next")}
        </Cap>
      ) : null}
    </div>
  )
}

function LessonBody({
  lang,
  lesson,
  open,
  onOpen,
}: {
  lang: TutorLang
  lesson: TutorLesson
  open: Set<number>
  onOpen: (index: number) => void
}) {
  const [tries, setTries] = useState<Record<number, string>>({})
  const vocab = Array.isArray(lesson.vocab) ? lesson.vocab : []
  const grammar = Array.isArray(lesson.grammar) ? lesson.grammar : []
  const worksheet = Array.isArray(lesson.worksheet) ? lesson.worksheet : []
  return (
    <div className="lt-lines">
      <h3 className="lt-title">{lesson.title}</h3>
      <p>{lesson.overview}</p>
      {vocab.length ? (
        <div className="lt-panel">
          <h3 className="lt-kicker">{tutorCopy(lang, "vocab")}</h3>
          {vocab.map((item) => (
            <p key={item.word}>
              <strong>{item.word}</strong> {item.meaning}
              {item.example ? <span className="lt-quiet"> {item.example}</span> : null}
            </p>
          ))}
        </div>
      ) : null}
      {grammar.map((item) => (
        <div key={item.name} className="lt-panel">
          <h3 className="lt-kicker">{item.name}</h3>
          <p>{item.explanation}</p>
          {item.examples ? <p>{item.examples}</p> : null}
        </div>
      ))}
      {worksheet.length ? (
        <div className="lt-panel">
          <h3 className="lt-kicker">{tutorCopy(lang, "worksheet")}</h3>
          {worksheet.map((item, index) => (
            <div key={`${index}-${item.prompt}`}>
              <p>{item.prompt}</p>
              <textarea
                className="lt-area"
                lang={tutorSpeechTag(lang)}
                spellCheck={false}
                value={tries[index] ?? ""}
                onChange={(event) => setTries((current) => ({ ...current, [index]: event.target.value }))}
              />
              {open.has(index) ? (
                <p className="lt-good">{item.answer}</p>
              ) : (
                <Cap disabled={!tries[index]?.trim()} onClick={() => onOpen(index)}>
                  {tutorCopy(lang, "reveal")}
                </Cap>
              )}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  )
}
