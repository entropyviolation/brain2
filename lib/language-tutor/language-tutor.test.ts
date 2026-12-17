import { describe, expect, it } from "vitest"
import { buildLevelPaper, scorePaper, suggestedLevel, writingPoints } from "@/lib/language-tutor/exams"
import { tutorFace, isTutorLang, needsScript } from "@/lib/language-tutor/languages"
import { parseCorrections, parseGrade, parseLesson, parseTalk } from "@/lib/language-tutor/prompts"
import { sentenceAttrs, sentenceFrom, sentenceItems } from "@/lib/language-tutor/records"
import { examPoints, hasRef, nextTalkPoints, scoreOf, streakOf } from "@/lib/language-tutor/score"
import { drillChoices, drillsFor, gateDone, nextDrill, practiceLocked, readRef, writeRef } from "@/lib/language-tutor/script"
import {
  applyCorrections,
  applyRetryGrade,
  beginRetry,
  blankTwenty,
  correctionVisible,
  phaseOf,
  rowView,
  setRetry,
} from "@/lib/language-tutor/sentences"
import { seededRandom } from "@/lib/language-study/placement/scorer"

describe("twenty sentences", () => {
  it("hides every correction until the twenty are written", () => {
    const rows = blankTwenty()
    rows[0] = { ...rows[0]!, draft: "bonjour", correction: "Bonjour.", note: "", draftGrade: 40, retry: "", hiding: false, retryGrade: null, review: "" }
    expect(phaseOf(rows)).toBe("write")
    expect(correctionVisible(rows, 1)).toBe(false)
  })

  it("shows a correction, then hides it for the rewrite, then grades", () => {
    let rows = blankTwenty().map((row) => ({ ...row, draft: `phrase ${row.n}` }))
    expect(phaseOf(rows)).toBe("correct")
    rows = applyCorrections(
      rows,
      rows.map((row) => ({ n: row.n, correction: `Mieux ${row.n}`, note: "accord", grade: 50 })),
    )
    expect(phaseOf(rows)).toBe("retry")
    expect(rowView(rows[0]!).showCorrection).toBe(true)
    rows = beginRetry(rows, 1)
    expect(rowView(rows[0]!).mode).toBe("retry")
    expect(correctionVisible(rows, 1)).toBe(false)
    expect(correctionVisible(rows, 2)).toBe(true)
    rows = setRetry(rows, 1, "Mieux 1")
    rows = applyRetryGrade(rows, 1, 90, "Bien.")
    expect(rowView(rows[0]!).showReview).toBe(true)
    expect(rowView(rows[0]!).showCorrection).toBe(true)
    expect(phaseOf(rows)).toBe("retry")
  })

  it("opens the lesson only when every rewrite is graded", () => {
    let rows = blankTwenty().map((row) => ({ ...row, draft: "x", correction: "y" }))
    for (const row of rows) {
      rows = beginRetry(rows, row.n)
      rows = setRetry(rows, row.n, "y")
      rows = applyRetryGrade(rows, row.n, 70, "ok")
    }
    expect(phaseOf(rows)).toBe("lesson")
  })

  it("does not grade a rewrite that is still empty", () => {
    let rows = blankTwenty().map((row) => ({ ...row, draft: "x", correction: "y" }))
    rows = beginRetry(rows, 3)
    rows = applyRetryGrade(rows, 3, 80, "ok")
    expect(rows[2]!.retryGrade).toBeNull()
    expect(rows[2]!.hiding).toBe(true)
  })
})

describe("alphabet gate", () => {
  it("lets a Latin language through, and holds Japanese and Mandarin at A1", () => {
    expect(needsScript("fr")).toBe(false)
    expect(practiceLocked("fr", "A1", new Set())).toBe(false)
    expect(practiceLocked("ja", "A1", new Set())).toBe(true)
    expect(practiceLocked("zh", "A2", new Set())).toBe(false)
    expect(practiceLocked("ja", "A1", new Set(), true)).toBe(false)
  })

  it("teaches hiragana and katakana, including the voiced marks, before yoon", () => {
    const drills = drillsFor("ja")
    const a = drills.find((drill) => drill.face === "あ")
    const ka = drills.find((drill) => drill.face === "ア")
    const ga = drills.find((drill) => drill.face === "が")
    const kya = drills.find((drill) => drill.face === "きゃ")
    expect(a?.reading).toBe("a")
    expect(a?.gate).toBe(true)
    expect(ka?.reading).toBe("a")
    expect(ga?.reading).toBe("ga")
    expect(kya?.reading).toBe("kya")
    expect(kya?.gate).toBe(false)
    expect(drills.find((drill) => drill.face === "しゃ")?.reading).toBe("sha")
    expect(drills.find((drill) => drill.face === "じゃ")?.reading).toBe("ja")
    const ids = drills.map((drill) => drill.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it("opens the gate when every required glyph is read and written", () => {
    const learned = new Set<string>()
    expect(gateDone("ja", learned)).toBe(false)
    for (const drill of drillsFor("ja")) {
      if (!drill.gate) continue
      learned.add(readRef(drill.id))
      learned.add(writeRef(drill.id))
    }
    expect(gateDone("ja", learned)).toBe(true)
    expect(practiceLocked("ja", "A1", learned)).toBe(false)
  })

  it("asks for the reading before the shape", () => {
    const next = nextDrill("zh", new Set())
    expect(next?.side).toBe("read")
    expect(next?.drill.face).toBe("b")
    const learned = new Set([readRef(next!.drill.id)])
    expect(nextDrill("zh", learned)?.side).toBe("write")
  })

  it("puts the right choice in the four, once", () => {
    const drill = drillsFor("ja").find((item) => item.face === "あ")!
    const choices = drillChoices("ja", drill, "reading", seededRandom(3))
    expect(choices.filter((choice) => choice.ok).map((choice) => choice.text)).toEqual(["a"])
    expect(new Set(choices.map((choice) => choice.text)).size).toBe(choices.length)
  })

  it("includes a first set of characters for Mandarin", () => {
    const person = drillsFor("zh").find((drill) => drill.face === "人")
    expect(person?.reading).toBe("rén")
    expect(person?.gate).toBe(true)
    expect(drillsFor("fr")).toEqual([])
  })
})

describe("score", () => {
  const today = "2026-12-16"

  it("pays a ref once and caps talk", () => {
    const marks = [
      { language: "fr", day: today, kind: "glyph", points: 2, ref: "ja:hira:あ:read" },
      { language: "fr", day: today, kind: "talk", points: 2, ref: "t1" },
    ]
    expect(hasRef(marks, "fr", "t1")).toBe(true)
    expect(hasRef(marks, "es", "t1")).toBe(false)
    const full = Array.from({ length: 10 }, (_, i) => ({ language: "fr", day: today, kind: "talk", points: 2, ref: `t${i}` }))
    expect(nextTalkPoints(full, "fr", today)).toBe(0)
    expect(nextTalkPoints(marks, "fr", today)).toBe(2)
  })

  it("counts a glyph only when it is read and written, and keeps a streak", () => {
    const marks = [
      { language: "ja", day: "2026-12-14", kind: "glyph", points: 2, ref: "ja:hira:あ:read" },
      { language: "ja", day: "2026-12-15", kind: "glyph", points: 3, ref: "ja:hira:あ:write" },
      { language: "ja", day: "2026-12-15", kind: "sound", points: 1, ref: "ja:r" },
      { language: "fr", day: today, kind: "draft", points: 3, ref: "other" },
    ]
    const score = scoreOf(marks, "ja", today)
    expect(score.glyphs).toBe(1)
    expect(score.sounds).toBe(1)
    expect(score.points).toBe(6)
    expect(score.streak).toBe(2)
    expect(streakOf(["2026-12-16"], today)).toBe(1)
    expect(streakOf(["2026-12-10"], today)).toBe(0)
    expect(examPoints(100)).toBe(20)
    expect(examPoints(55)).toBe(12)
  })
})

describe("exam paper", () => {
  it("keeps the right answer inside the shuffled choices", () => {
    const paper = buildLevelPaper("fr", "A1", seededRandom(7))
    expect(paper.examName).toContain("DELF")
    expect(paper.items.length).toBeGreaterThan(0)
    for (const item of paper.items) {
      expect(item.choices[item.answer]).toBeTruthy()
      expect(item.choices.length).toBeGreaterThan(1)
    }
    expect(paper.writing.worth).toBe(paper.items.length)
  })

  it("passes at half, and a high pass steps up", () => {
    const paper = buildLevelPaper("es", "B1", seededRandom(1))
    const right = paper.items.map((item) => item.answer)
    const perfect = scorePaper(paper, right, paper.writing.worth)
    expect(perfect.passed).toBe(true)
    expect(perfect.percent).toBe(100)
    const none = scorePaper(paper, right.map(() => -1), 0)
    expect(none.passed).toBe(false)
    const writing = writingPoints(50, paper.writing.worth)
    expect(writing).toBe(Math.round(paper.writing.worth / 2))
    expect(suggestedLevel("B1", true, 80)).toBe("B2")
    expect(suggestedLevel("B1", true, 60)).toBe("B1")
    expect(suggestedLevel("A1", false, 20)).toBe("A1")
    expect(suggestedLevel("C2", true, 90)).toBe("C2")
  })
})

describe("tutor replies", () => {
  it("reads a correction, a talk turn, a grade, and a lesson", () => {
    expect(parseCorrections({ sentences: [{ n: 1, correction: "Bonjour.", note: "majuscule", grade: 40 }] })).toEqual([
      { n: 1, correction: "Bonjour.", note: "majuscule", grade: 40 },
    ])
    expect(parseCorrections({ sentences: [] })).toBeNull()
    expect(parseTalk({ reply: "Salut.", gloss: "Hi." })).toEqual({ reply: "Salut.", gloss: "Hi." })
    expect(parseGrade({ grade: 80, review: "Bien." })?.grade).toBe(80)
    const lesson = parseLesson({
      title: "Le matin",
      overview: "On parle du matin.",
      vocab: [{ word: "le matin", meaning: "morning", example: "Le matin, je lis." }],
      grammar: [],
      worksheet: [{ prompt: "Écris une phrase.", answer: "Le matin, je lis." }],
    })
    expect(lesson?.vocab[0]?.word).toBe("le matin")
    expect(parseLesson({ title: "x", overview: "y", worksheet: [] })).toBeNull()
  })

  it("round-trips a sentence onto an item", () => {
    const row = { ...blankTwenty()[3]!, draft: "ciao", hiding: true }
    const attrs = sentenceAttrs("it", "2026-12-16", row)
    const back = sentenceFrom({ id: "s", attributes: attrs })
    expect(back?.draft).toBe("ciao")
    expect(back?.hiding).toBe(true)
    expect(sentenceItems([{ id: "s", attributes: attrs }], "it", "2026-12-16")).toHaveLength(1)
    expect(sentenceItems([{ id: "s", attributes: attrs }], "fr", "2026-12-16")).toHaveLength(0)
  })
})

describe("chrome", () => {
  it("leads with the reading before the script is known", () => {
    expect(isTutorLang("de")).toBe(false)
    expect(isTutorLang("ja")).toBe(true)
    expect(tutorFace("fr", "twenty", false).main).toBe("20 phrases")
    expect(tutorFace("ja", "letters", true).main).toBe("Moji")
    expect(tutorFace("ja", "letters", false).main).toBe("もじ")
    expect(tutorFace("zh", "twenty", false).sub).toBe("èrshí jù")
    expect(tutorFace("zh", "twenty", true).main).toBe("èrshí jù")
  })
})
