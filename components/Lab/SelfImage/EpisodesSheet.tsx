/**
 * components/Lab/SelfImage/EpisodesSheet.tsx — Episodes on a timeline, with Name, Merge and Nothing
 *
 * §7 of `docs/BRAIN_MODEL_PLAN.md` ("Episodes: where contexts come from"), `lib/episodes/`. Behind its own switch
 * (off by default). The strip shows each day's score against the days around it (a bar), dark days (too few live
 * sources, law 12) as a dotted floor, and each Episode as a band above. Pick a band or a row to act on it: Name (with
 * a kind), Merge (pick two or more), or Nothing. A name you give wins; a proposed name shows dim until you say one.
 * Propose names asks the local model, for unnamed Episodes only.
 */
"use client"

import { useState } from "react"
import { Sheet } from "@/components/Lab/LabFrame"
import { DEFAULT_MODEL, ollamaCall } from "@/lib/bim-flow/ollama"
import { spanLabel } from "@/lib/episodes/name"
import { episodeKindOf } from "@/lib/episodes/scopes"
import { currentEpisodes, episodeThreshold, mergeEpisodeIds, nameEpisode, nothingEpisode, proposeNamesWithModel, runEpisodesNow, useEpisodesStore } from "@/lib/episodes/store"
import { EPISODE_KINDS, type EpisodeKind } from "@/lib/episodes/types"
import type { StreamRow } from "@/lib/stream/stream"
import "./episodes.css"

const DAY_W = 7
const H = 64
const BAND = 14
const KIND_LABEL: Record<EpisodeKind, string> = { trip: "Trip", sick: "Sick", crunch: "Crunch", holiday: "Holiday", change: "Change" }

export function EpisodesSheet({ byDay }: { byDay?: ReadonlyMap<string, readonly StreamRow[]> } = {}) {
  const enabled = useEpisodesStore((s) => s.enabled)
  const setEnabled = useEpisodesStore((s) => s.setEnabled)
  const proposals = useEpisodesStore((s) => s.proposals)
  const scores = useEpisodesStore((s) => s.scores)
  const words = useEpisodesStore((s) => s.words)
  const proposedNames = useEpisodesStore((s) => s.proposedNames)
  const lastRunDay = useEpisodesStore((s) => s.lastRunDay)
  const episodes = currentEpisodes({ proposals, scores, words, proposedNames })
  const [picked, setPicked] = useState<string[]>([])
  const [draft, setDraft] = useState<{ id: string; name: string; kind: EpisodeKind | "" } | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const pick = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))
  const index = new Map(scores.map((s, i) => [s.day, i]))
  const xOf = (day: string) => (index.get(day) ?? 0) * DAY_W
  const live = episodes.filter((e) => e.status !== "nothing").length

  const run = () => {
    const out = runEpisodesNow(new Date(), byDay)
    setPicked([])
    setNote(`${out.length} ${out.length === 1 ? "Episode" : "Episodes"} over ${scores.length || "the last"} days.`)
  }
  const saveName = () => {
    if (draft && nameEpisode(draft.id, draft.name, draft.kind || undefined)) setDraft(null)
  }
  const merge = () => {
    if (mergeEpisodeIds(picked)) setPicked([])
  }
  const askModel = async () => {
    setBusy(true)
    try {
      const n = await proposeNamesWithModel(ollamaCall(DEFAULT_MODEL, undefined, { background: true }))
      setNote(n ? `The model proposed ${n} ${n === 1 ? "name" : "names"}. They stay proposals until you name.` : "No model names. Code names stay.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet k="Episodes" aside={`${live} found · runs of days that differ from the days around them`}>
      <div className="si-garden">
        <div className="lf-row si-readers">
          <label className="lf-switch">
            <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
            <span>
              <b>Episodes</b>
              <span className="lf-dim"> · each night, code reads sleep, places, spend, people and pens for runs of days that stand out. A dead phone is never a quiet run.</span>
            </span>
          </label>
          <button type="button" className="lf-key is-small" disabled={!enabled} onClick={run}>
            Run now
          </button>
          <button type="button" className="lf-key is-small" disabled={!enabled || busy || !episodes.some((e) => !e.name && e.status !== "nothing")} onClick={askModel}>
            {busy ? "Asking" : "Propose names"}
          </button>
        </div>

        {scores.length ? (
          <svg className="ep-strip" viewBox={`0 0 ${scores.length * DAY_W} ${H}`} preserveAspectRatio="none" role="img" aria-label="Episode strip">
            {scores.map((s, i) =>
              s.dark ? (
                <rect key={s.day} className="ep-dark" x={i * DAY_W + 1} y={H - 3} width={DAY_W - 2} height={2}>
                  <title>{`${s.day} · dark: too few live sources`}</title>
                </rect>
              ) : (
                <rect key={s.day} className="ep-bar" x={i * DAY_W + 1} y={H - 2 - Math.min(1, s.score / 4) * (H - BAND - 6)} width={DAY_W - 2} height={Math.max(1, Math.min(1, s.score / 4) * (H - BAND - 6))}>
                  <title>{`${s.day} · ${s.score.toFixed(2)}`}</title>
                </rect>
              ),
            )}
            <line className="ep-threshold" x1={0} x2={scores.length * DAY_W} y1={H - 2 - (episodeThreshold() / 4) * (H - BAND - 6)} y2={H - 2 - (episodeThreshold() / 4) * (H - BAND - 6)} />
            {episodes.map((e) => (
              <rect
                key={e.id}
                className={`ep-band is-${e.status}${picked.includes(e.id) ? " is-picked" : ""}`}
                x={xOf(e.from)}
                y={2}
                width={Math.max(DAY_W, xOf(e.to) - xOf(e.from) + DAY_W)}
                height={BAND}
                onClick={() => pick(e.id)}
              >
                <title>{`${e.name ?? e.proposedName ?? ""} · ${spanLabel(e)}`}</title>
              </rect>
            ))}
          </svg>
        ) : null}

        {episodes.length ? (
          <ul className="si-claims">
            {episodes.map((e) => (
              <li key={e.id} className={e.status === "nothing" ? "ep-nothing" : undefined}>
                <label className="lf-switch">
                  <input type="checkbox" checked={picked.includes(e.id)} onChange={() => pick(e.id)} aria-label="Pick to merge" />
                  <span className="si-text">
                    {e.name ? <b>{e.name}</b> : <span className="lf-dim">{e.proposedName}</span>}
                    <span className="si-meta">
                      {" "}
                      · {spanLabel(e)} · {e.days} days{e.darkDays ? `, ${e.darkDays} dark` : ""} · {KIND_LABEL[episodeKindOf(e)]}
                      {e.kind ? "" : " (looks like)"} · {e.status === "nothing" ? "nothing" : e.status === "named" ? "named" : "proposed"}
                    </span>
                  </span>
                </label>
                <span className="si-meta">{e.marks.map((m) => m.line).join("; ") || "no signal stood out"}</span>
                {draft?.id === e.id ? (
                  <span className="lf-row si-keys">
                    <input value={draft.name} placeholder="Name" onChange={(ev) => setDraft({ ...draft, name: ev.target.value })} onKeyDown={(ev) => ev.key === "Enter" && saveName()} />
                    <select value={draft.kind} onChange={(ev) => setDraft({ ...draft, kind: ev.target.value as EpisodeKind | "" })}>
                      <option value="">kind: as it looks</option>
                      {EPISODE_KINDS.map((k) => (
                        <option key={k} value={k}>
                          {KIND_LABEL[k]}
                        </option>
                      ))}
                    </select>
                    <button type="button" className="lf-key is-small" onClick={saveName}>
                      Save
                    </button>
                    <button type="button" className="lf-key is-small" onClick={() => setDraft(null)}>
                      Cancel
                    </button>
                  </span>
                ) : (
                  <span className="lf-row si-keys">
                    <button type="button" className="lf-key is-small" onClick={() => setDraft({ id: e.id, name: e.name ?? "", kind: e.kind ?? "" })}>
                      Name
                    </button>
                    <button type="button" className="lf-key is-small" disabled={e.status === "nothing" || e.status === "named"} onClick={() => nothingEpisode(e.id)}>
                      Nothing
                    </button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <div className="lf-empty">
            <b>{lastRunDay ? "No Episodes found." : "No pass yet."}</b>
            {enabled ? " The pass runs after 3 in the morning, or press Run now." : " Turn Episodes on to look for them each night."}
          </div>
        )}

        <div className="lf-row">
          <button type="button" className="lf-key is-small" disabled={picked.length < 2} onClick={merge}>
            Merge {picked.length >= 2 ? picked.length : ""}
          </button>
          <span className="lf-dim lf-small">
            Threshold {episodeThreshold().toFixed(2)} · taught by {words.length} {words.length === 1 ? "word" : "words"}
            {lastRunDay ? ` · last pass ${lastRunDay}` : ""}
          </span>
        </div>
        {note ? <p className="lf-dim lf-small">{note}</p> : null}
      </div>
    </Sheet>
  )
}
