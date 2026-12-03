/**
 * components/Lab/LinkBimby/LinkBimbyLab.tsx — Try the Link BIMBY on a saved link
 *
 * Pick one of your saved links (or paste a URL), read what the page says (Peek, optionally watching the video), and see
 * the guesses. Nothing is filed, linked or reviewed here: a dry run of `guessLink`. The real keys are on Inbox → Links.
 * Engine: `lib/link-bimby/`.
 */
"use client"

import { useMemo, useState } from "react"
import { chatCrew } from "@/lib/bim-flow/chat-models"
import { embedScores, ollamaCall } from "@/lib/bim-flow/ollama"
import { peekLink } from "@/lib/link-bimby/peek"
import { guessLink } from "@/lib/link-bimby/suggest"
import { reviewedReadings } from "@/lib/link-bimby/store"
import type { LinkPeek, LinkReading } from "@/lib/link-bimby/types"
import { useTaskStore } from "@/lib/task-store"
import { LabCols, LabFrame, Plate, RailStep, Sheet } from "../LabFrame"

export function LinkBimbyLab() {
  const tasks = useTaskStore((s) => s.tasks)
  const lists = useTaskStore((s) => s.lists)
  const links = useMemo(() => tasks.filter((t) => t.savedLink?.url).slice(-40).reverse(), [tasks])
  const [id, setId] = useState("")
  const [watch, setWatch] = useState(false)
  const [busy, setBusy] = useState(false)
  const [peek, setPeek] = useState<LinkPeek | null>(null)
  const [reading, setReading] = useState<LinkReading | null>(null)
  const [err, setErr] = useState("")

  const link = links.find((t) => t.id === id) ?? null

  async function go() {
    if (!link?.savedLink?.url) return
    setBusy(true)
    setErr("")
    setReading(null)
    try {
      const p = await peekLink(link.savedLink.url, { watch })
      setPeek(p)
      const crew = await chatCrew().catch(() => null)
      const r = await guessLink({
        link,
        tasks,
        lists,
        peek: p,
        call: crew ? ollamaCall(crew.main) : null,
        ladder: crew?.pick ?? [],
        embed: (q, texts) => embedScores(q, texts),
        reviewed: reviewedReadings(),
      })
      setReading(r)
    } catch (e) {
      setErr(e instanceof Error ? e.message : "The guess failed.")
    }
    setBusy(false)
  }

  return (
    <LabFrame title="Link BIMBY" note="Peek, pool, pick, clean. A dry run on one saved link: nothing is filed, linked or reviewed. The real keys are on Inbox → Links.">
      <LabCols
        rail={
          <>
            <RailStep n={1} title="A saved link" em={`${links.length} newest`}>
              <select value={id} onChange={(e) => setId(e.target.value)} aria-label="Saved link">
                <option value="">Choose a saved link…</option>
                {links.map((t) => (
                  <option key={t.id} value={t.id}>{(t.title || t.savedLink?.url || "").slice(0, 80)}</option>
                ))}
              </select>
              {link?.savedLink?.url && <p className="lf-wrap"><code>{link.savedLink.url}</code></p>}
            </RailStep>
            <RailStep n={2} title="Peek">
              <label className="lf-switch">
                <input type="checkbox" checked={watch} onChange={(e) => setWatch(e.target.checked)} />
                <span>Watch the video (one to two minutes the first time)</span>
              </label>
            </RailStep>
            <RailStep n={3} title="Guess">
              <button data-no95 type="button" className="lf-key is-go" disabled={busy || !link} onClick={() => void go()}>{busy ? "Working…" : "Guess"}</button>
            </RailStep>
          </>
        }
      >
        {err && <Plate lamp="dim" word="Failed" sub={err} />}
        {busy && <Plate lamp="wait" word="Reading" sub={watch ? "Peeking and watching the page." : "Peeking at the page."} />}
        {!busy && !reading && !err && (
          <div className="lf-empty">
            <b>No guess yet.</b>
            Choose a saved link in 01, then press Guess.
          </div>
        )}

        {reading && (
          <Plate
            lamp={reading.guesses.length ? "on" : "dim"}
            word={reading.gist || "No gist"}
            sub={`by ${reading.by}${reading.model ? ` · ${reading.model}` : ""}${reading.fallback ? ` · ${reading.fallback}` : ""}`}
            right={<><b>{reading.guesses.length}</b><span>guesses</span></>}
          />
        )}

        {peek && (
          <Sheet k="Peek" aside={peek.watched ? "watched" : peek.watchError ? `not watched: ${peek.watchError}` : undefined}>
            <p><b>{peek.title}</b></p>
            <p className="lf-dim lf-small">{[peek.site, peek.author].filter(Boolean).join(" · ")}</p>
            {peek.description && <p className="lf-small">{peek.description.slice(0, 400)}</p>}
          </Sheet>
        )}
        {peek === null && reading && <p className="lf-dim">The page did not answer (the Mac is needed to peek).</p>}

        {reading && reading.guesses.length > 0 && (
          <Sheet k="Guesses">
            <table className="lf-table">
              <thead><tr><th>Where</th><th>Why</th><th>Use</th><th>Sure</th></tr></thead>
              <tbody>
                {reading.guesses.map((g) => (
                  <tr key={`${g.kind}-${g.id}`}>
                    <td><span className="lf-chip is-corn">{g.kind}</span> {g.name}</td>
                    <td>{g.why}</td>
                    <td>{g.use}</td>
                    <td className="lf-num">{Math.round(g.sure * 100)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Sheet>
        )}
      </LabCols>
    </LabFrame>
  )
}
