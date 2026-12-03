/**
 * components/Lab/Geniuses/VisitTab.tsx — Drop by a keeper with no task on the table
 *
 * The same call as the Visit chat on a friend's Genius page (`components/genius-visit.tsx`), with its insides shown:
 * what the keeper keeps, the news since your last talk, the code's opening line, the exact prompt (editable before you
 * send), the raw JSON, and whether a suggested step matched an open step. The visit is kept as memory, `kind: "visit"`.
 */
"use client"

import { useMemo, useState } from "react"
import { keepsLine } from "@/lib/geniuses/keeper"
import { turnOf, type Sent } from "@/lib/geniuses/run"
import { useGeniusesStore } from "@/lib/geniuses/store"
import type { VisitReply } from "@/lib/geniuses/types"
import { lastTalkAt, newsLines, newsSince, openingLine, visit, visitPrompt, VISIT_TURNS } from "@/lib/geniuses/visit"
import { btn, card, field, GeniusSelect, PromptBox, SentMeta, useAreaVault, useContextFor, usePromptDraft, type useModelBar } from "./lab-kit"

export function VisitTab({ bar }: { bar: ReturnType<typeof useModelBar> }) {
  const geniuses = useGeniusesStore((s) => s.geniuses)
  const talks = useGeniusesStore((s) => s.talks)
  const store = useGeniusesStore.getState
  const [geniusId, setGeniusId] = useState(geniuses[0]?.id ?? "")
  const [talkId, setTalkId] = useState<string | null>(null)
  const [said, setSaid] = useState("")
  const [busy, setBusy] = useState(false)
  const [last, setLast] = useState<Sent<VisitReply & { suggestId?: string }> | null>(null)
  const contextFor = useContextFor()
  const vault = useAreaVault()

  const genius = geniuses.find((g) => g.id === geniusId) ?? geniuses[0]
  const talk = talks.find((t) => t.id === talkId) ?? null
  const context = useMemo(() => (genius ? contextFor(genius, talk?.id) : null), [genius, contextFor, talk?.id])
  const news = useMemo(() => (genius ? newsSince(genius, vault, lastTalkAt(genius.id, talks, talk?.id)) : null), [genius, vault, talks, talk?.id])
  const opener = genius && context && news ? openingLine(genius, context.read, news) : ""
  const lines = talk?.lines ?? [{ at: "", who: "genius" as const, text: opener, by: "script" as const }]
  const built = useMemo(() => (context && news ? visitPrompt(context, news, { lines }, said) : { system: "", user: "" }), [context, news, lines, said])
  const draft = usePromptDraft(built)
  const over = turnOf(talk?.lines ?? []) > VISIT_TURNS

  if (!genius || !context || !news) return <p className="text-sm">No geniuses. Add one on the Geniuses tab.</p>

  async function send() {
    if (!said.trim() || busy || over) return
    setBusy(true)
    try {
      let id = talk?.id
      if (!id) {
        id = store().startTalk(genius!.id, "a visit", null, "visit")
        store().addTalkLine(id, { who: "genius", text: opener, by: "script" })
        setTalkId(id)
      }
      const current = useGeniusesStore.getState().talks.find((t) => t.id === id)!
      const sent = await visit({ context: context!, news: news!, talk: current, said, run: bar.run, prompt: draft.edited ? draft.prompt : undefined, overrides: store().prompts })
      store().addTalkLine(id, { who: "you", text: said })
      store().addTalkLine(id, { who: "genius", text: sent.value.line, by: sent.by })
      setLast(sent)
      setSaid("")
      draft.rebuild()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <GeniusSelect value={genius.id} onChange={(id) => { setGeniusId(id); setTalkId(null); setLast(null) }} />
        <span className="text-xs opacity-60">{context.animal} · tone {context.tone} · {genius.origin === "operation" ? "operation keeper" : "project keeper"}</span>
      </div>
      <section className={card} aria-label="What it keeps and the news">
        <p className="text-sm">{keepsLine(context.keeps)}</p>
        <pre className="whitespace-pre-wrap text-xs opacity-80">{newsLines(news)}</pre>
      </section>
      <section className={card} aria-label="Visit">
        <h2 className="text-sm font-semibold">Visit · exchange {Math.min(turnOf(talk?.lines ?? []), VISIT_TURNS)} of {VISIT_TURNS}{talk ? ` · ${talk.outcome}` : " · not stored until you answer"}</h2>
        <ol className="space-y-1 text-sm">
          {lines.map((l, i) => (
            <li key={i} className={l.who === "you" ? "text-right" : ""}>
              <span className={l.who === "you" ? "inline-block rounded bg-neutral-100 px-2 py-1 dark:bg-neutral-800" : ""}>
                {l.who === "genius" ? <b>{genius.name}: </b> : null}
                {l.text}
              </span>
              {l.who === "genius" && l.by === "script" ? <span className="ml-2 text-xs opacity-60">script</span> : null}
            </li>
          ))}
        </ol>
        {last ? (
          <div className="space-y-1">
            <SentMeta sent={last} />
            {last.value.suggest ? <p className="text-xs">Card it would offer: <b>take it on today</b> “{last.value.suggest}” (matched an open step)</p> : null}
            {last.value.keep ? (
              <p className="text-xs">
                It would like to remember: “{last.value.keep.said}”{" "}
                <button type="button" className="underline" onClick={() => store().addNote(genius.id, last.value.keep!.said, null, "picked-up")}>Remember</button>
              </p>
            ) : null}
          </div>
        ) : null}
        <textarea
          className={`${field} min-h-16`}
          placeholder={over ? "Five exchanges: the visit is over." : "Say anything: news, a question, how it is going"}
          value={said}
          disabled={over}
          onChange={(e) => setSaid(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void send() }}
        />
        <PromptBox draft={draft} />
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={btn} disabled={busy || !said.trim() || over} onClick={() => void send()}>{busy ? "Thinking…" : "Send"}</button>
          {talk ? <button type="button" className={btn} onClick={() => { store().endTalk(talk.id, "ended"); setTalkId(null); setLast(null) }}>Goodbye</button> : null}
        </div>
      </section>
    </div>
  )
}
