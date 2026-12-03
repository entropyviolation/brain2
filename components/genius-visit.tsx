/**
 * components/genius-visit.tsx — Drop by and talk with a keeper, with no task on the table
 *
 * The keeper speaks first, from code: what changed in what it keeps since your last talk (`lib/geniuses/visit.ts`).
 * Nothing is stored until you answer; then the opener, your line and its reply are kept as one visit talk. Its reply
 * may come with keys: take a step it suggested today (offered and accepted as its mission), or remember what you said.
 * "Goodbye" closes the visit. Five exchanges at most. The lab's Visit tab shows the same call with its exact prompt.
 */
"use client"

import { useMemo, useState } from "react"
import { personalityFor } from "@/lib/baby-animal-personality"
import { useBabyAnimalsStore } from "@/lib/baby-animals-store"
import { friendRewardPoints } from "@/lib/friend-reward"
import { faceNameFor, liveContext, liveRun, liveVault } from "@/lib/geniuses/live"
import { readArea } from "@/lib/geniuses/read"
import { turnOf, type Sent } from "@/lib/geniuses/run"
import { useGeniusesStore } from "@/lib/geniuses/store"
import type { Genius, VisitReply } from "@/lib/geniuses/types"
import { lastTalkAt, newsSince, openingLine, visit, VISIT_TURNS } from "@/lib/geniuses/visit"

type Reply = VisitReply & { suggestId?: string }

/** Take a step the keeper suggested: offered and accepted as its mission, until the end of today. */
export function takeKeeperStep(g: Genius, taskId: string, title: string, line: string): void {
  const friend = useBabyAnimalsStore.getState()
  const faceName = faceNameFor(g) || g.name
  const p = personalityFor(friend.personalities, g.animalId, faceName)
  friend.offerMission({
    animalId: g.animalId,
    displayName: faceName,
    title,
    line,
    blurb: `${title} is in ${(g.area || "what it keeps").toLowerCase()}.`,
    source: "nextAction",
    taskId,
    kind: "mission",
    points: friendRewardPoints(p.rewardScale),
    effect: p.dialogEffect,
    geniusId: g.id,
  })
  friend.acceptMission(taskId)
}

export function GeniusVisit({ genius }: { genius: Genius }) {
  const talks = useGeniusesStore((s) => s.talks)
  const talk = [...talks].reverse().find((t) => t.geniusId === genius.id && t.kind === "visit" && t.outcome === "open") ?? null
  const [said, setSaid] = useState("")
  const [busy, setBusy] = useState(false)
  const [last, setLast] = useState<Sent<Reply> | null>(null)
  const [done, setDone] = useState<"" | "kept" | "took">("")
  const name = genius.name
  // The opener is computed fresh each time the page opens a new visit; it is stored only once you answer.
  const opener = useMemo(() => {
    const v = liveVault()
    const news = newsSince(genius, v, lastTalkAt(genius.id, useGeniusesStore.getState().talks))
    return { news, line: openingLine(genius, readArea(genius, v), news) }
  }, [genius, talk?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const lines = talk?.lines ?? [{ at: "", who: "genius" as const, text: opener.line, by: "script" as const }]
  const over = turnOf(talk?.lines ?? []) > VISIT_TURNS

  async function send() {
    const text = said.trim()
    if (!text || busy || over) return
    setBusy(true)
    try {
      const store = useGeniusesStore.getState()
      let id = talk?.id
      if (!id) {
        id = store.startTalk(genius.id, "a visit", null, "visit")
        store.addTalkLine(id, { who: "genius", text: opener.line, by: "script" })
      }
      const current = useGeniusesStore.getState().talks.find((t) => t.id === id)!
      const sent = await visit({ context: liveContext(genius, id), news: opener.news, talk: current, said: text, run: await liveRun(), overrides: store.prompts })
      store.addTalkLine(id, { who: "you", text })
      store.addTalkLine(id, { who: "genius", text: sent.value.line, by: sent.by })
      setLast(sent)
      setDone("")
      setSaid("")
    } finally {
      setBusy(false)
    }
  }

  const goodbye = () => {
    if (talk) useGeniusesStore.getState().endTalk(talk.id, "ended")
    setLast(null)
    setDone("")
  }

  const reply = last?.value

  return (
    <section className="genius-talk genius-visit" aria-label={`Visit ${name}`}>
      <ol className="genius-talk-lines">
        {lines.map((l, i) => (
          <li key={i} className={`genius-talk-line${l.who === "you" ? " is-you" : ""}`}>
            {l.who === "genius" ? <b>{name}: </b> : null}
            {l.text}
          </li>
        ))}
      </ol>
      {reply && (reply.suggest || reply.keep) ? (
        <div className="friend-key-row is-wrap">
          {reply.suggest && reply.suggestId && done !== "took" ? (
            <button
              type="button"
              className="friend-key is-primary"
              data-no95=""
              onClick={() => {
                takeKeeperStep(genius, reply.suggestId!, reply.suggest!, reply.line)
                if (talk) useGeniusesStore.getState().endTalk(talk.id, "accepted")
                setDone("took")
              }}
            >
              Take it on today: {reply.suggest}
            </button>
          ) : null}
          {reply.keep && done !== "kept" ? (
            <button
              type="button"
              className="friend-key"
              data-no95=""
              onClick={() => {
                useGeniusesStore.getState().addNote(genius.id, reply.keep!.said, null, "picked-up")
                setDone("kept")
              }}
            >
              Remember: “{reply.keep.said}”
            </button>
          ) : null}
        </div>
      ) : null}
      {done === "took" ? <p className="genius-talk-meta">It is {name}’s mission now, until the end of today. See the Journal.</p> : null}
      {done === "kept" ? <p className="genius-talk-meta">{name} will remember that.</p> : null}
      {last && last.by === "script" ? <p className="genius-talk-meta">{last.why === "model off" ? "No local model: scripted answer." : `Scripted answer (${last.why}).`}</p> : null}
      <label className="baby-friend-mission-ask" htmlFor={`genius-visit-said-${genius.id}`}>
        {over ? `${name} has to go. Come by again.` : `Talk with ${name}: news, a question, how it is going.`}
      </label>
      <textarea
        id={`genius-visit-said-${genius.id}`}
        className="fm-input baby-friend-decline-why"
        rows={2}
        value={said}
        disabled={over || busy}
        onChange={(event) => setSaid(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) void send()
        }}
      />
      <div className="friend-key-row">
        <button type="button" className="friend-key is-primary" data-no95="" disabled={!said.trim() || busy || over} onClick={() => void send()}>
          {busy ? `${name} is thinking…` : "Say it"}
        </button>
        {talk ? (
          <button type="button" className="friend-key" data-no95="" onClick={goodbye}>
            Goodbye
          </button>
        ) : null}
      </div>
    </section>
  )
}
