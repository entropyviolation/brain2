/**
 * components/Lab/BimTests/ResendFinder.tsx — Feedback: your thumbs and comments on BIM chat replies, one click to keep
 *
 * Reads `/api/bim-test-replay` (the chats and stored verdicts, raw) and runs `lib/verdict-replay/` here. A reply you
 * marked thumbs down is a case, with your comments as its note; a corrected route is one too. Sending again, skip,
 * undo and a rejected card are not verdicts and make no case (2026-12-05). Every thumb and comment, thumbs up
 * included, is listed under the cases. Keep puts one case in `data/verdict-replay/kept.jsonl`; "Store as a test run"
 * sends the whole `verdict-replay` run to the archive the Tests page reads. A case's sheet turns it into a test line:
 * the person says what BIM should have done, and it goes to `data/bim-test-sets/regressions.jsonl`, which every
 * scorecard run adds (`lib/bim-scorecard/regressions.ts`). Renders only; the counting is in the lib. The file keeps
 * its old name.
 */
"use client"

import { useEffect, useMemo, useState } from "react"
import { CHAT_LANES } from "@/lib/ingest/bim-lanes"
import { LABEL_LANES, REGRESSIONS_FILE, draftLabel, labelProblems, regressionLine, type RegressionLabel } from "@/lib/bim-scorecard/regressions"
import { recordTestRun } from "@/lib/test-runs/record"
import { FOUND_WHYS, feedbackRows, findCorrections, type Correction, type CorrectionWhy, type FeedbackRow, type RouteVerdictIn, type SuggestionVerdictIn } from "@/lib/verdict-replay/find"
import { KEPT_FILE, WHY_LABEL, keptRow, mergeTranscripts, toReplayRun } from "@/lib/verdict-replay/run"
import { fromChatRows, fromSyncedChats, mergeSources, parseTranscriptText } from "@/lib/verdict-replay/transcript"
import { Lamp, LabCols, Plate, RailStep, Sheet } from "../LabFrame"

interface ReplayBody {
  /** The hub's synced chats (Mac and iPhone), or null when this hub has none. */
  synced?: unknown
  transcripts: { file: string; text: string }[]
  chatRows: unknown[]
  suggestionVerdicts: SuggestionVerdictIn[]
  routeVerdicts: RouteVerdictIn[]
  kept: string[]
  /** Case ids already in the regressions set. */
  confirmed?: string[]
}

const WHYS: CorrectionWhy[] = FOUND_WHYS
const when = (ms: number) =>
  ms
    ? new Date(ms).toLocaleString(undefined, {
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      })
    : ""

/**
 * Pure: the payload to corrections. The synced chats come first; the older exports add what they alone hold.
 * The year of a header-less chat comes from the file name.
 */
export function correctionsOf(body: ReplayBody): Correction[] {
  return findCorrections({ msgs: messagesOf(body), routeVerdicts: body.routeVerdicts })
}

function messagesOf(body: ReplayBody) {
  const text = body.transcripts.flatMap((t) =>
    parseTranscriptText(t.text, {
      fallbackYear: Number(/(\d{4})-\d{2}-\d{2}/.exec(t.file)?.[1]) || undefined,
    }),
  )
  return mergeSources(fromSyncedChats(body.synced ?? null), mergeTranscripts(text, fromChatRows(body.chatRows)))
}

/** Pure: every reply with a thumb or a comment, thumbs up included. */
export function feedbackOf(body: ReplayBody): FeedbackRow[] {
  return feedbackRows(messagesOf(body))
}

export function ResendFinder() {
  const [body, setBody] = useState<ReplayBody | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [why, setWhy] = useState<CorrectionWhy | "">("")
  const [q, setQ] = useState("")
  const [keptOnly, setKeptOnly] = useState(false)
  const [kept, setKept] = useState<Set<string>>(new Set())
  const [confirmed, setConfirmed] = useState<Set<string>>(new Set())
  const [open, setOpen] = useState<string | null>(null)
  const [stored, setStored] = useState<string | null>(null)

  useEffect(() => {
    fetch("/api/bim-test-replay")
      .then(async (res) => {
        const b = (await res.json()) as ReplayBody & {
          ok?: boolean
          error?: string
        }
        if (!res.ok || b.ok === false) throw new Error(b.error ?? `HTTP ${res.status}`)
        setBody(b)
        setKept(new Set(b.kept))
        setConfirmed(new Set(b.confirmed ?? []))
      })
      .catch((e: Error) => setErr(e.message))
  }, [])

  const all = useMemo(() => (body ? correctionsOf(body) : []), [body])
  const marks = useMemo(() => (body ? feedbackOf(body) : []), [body])
  const counts = useMemo(() => {
    const c: Record<string, number> = {}
    for (const x of all) c[x.why] = (c[x.why] ?? 0) + 1
    return c
  }, [all])
  const shown = useMemo(() => {
    const words = q.trim().toLowerCase()
    return all.filter(
      (c) => (!why || c.why === why) && (!keptOnly || kept.has(c.id)) && (!words || `${c.line} ${c.got} ${c.expected}`.toLowerCase().includes(words)),
    )
  }, [all, why, q, keptOnly, kept])
  const sel = all.find((c) => c.id === open) ?? null

  async function toggleKeep(c: Correction) {
    const on = kept.has(c.id)
    try {
      const res = await fetch("/api/bim-test-replay", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(on ? { unkeep: c.id } : { keep: keptRow(c, new Date().toISOString()) }),
      })
      const b = (await res.json()) as {
        ok?: boolean
        kept?: string[]
        error?: string
      }
      if (!res.ok || b.ok === false) throw new Error(b.error ?? `HTTP ${res.status}`)
      setKept(new Set(b.kept ?? []))
    } catch (e) {
      setErr((e as Error).message)
    }
  }

  /** Writes (or, with no label, takes out) the case's line in the regressions set. */
  async function saveTest(c: Correction, label: RegressionLabel | null): Promise<string | null> {
    try {
      const res = await fetch("/api/bim-test-replay", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(label ? { confirm: regressionLine(c, label, new Date().toISOString()) } : { unconfirm: c.id }),
      })
      const b = (await res.json()) as { ok?: boolean; confirmed?: string[]; error?: string }
      if (!res.ok || b.ok === false) throw new Error(b.error ?? `HTTP ${res.status}`)
      setConfirmed(new Set(b.confirmed ?? []))
      if (label && !kept.has(c.id)) await toggleKeep(c)
      return null
    } catch (e) {
      return (e as Error).message
    }
  }

  function storeRun() {
    const at = new Date().toISOString()
    recordTestRun(
      toReplayRun(all, {
        at,
        sources: (body?.transcripts ?? []).map((t) => t.file),
      }),
    )
    setStored(at)
  }

  const rail = (
    <>
      <RailStep n={1} title="What the person did" em={all.length}>
        {err ? <p className="lf-error">{err}</p> : null}
        <ul className="lf-list">
          <li>
            <button type="button" className={`lf-pick${why === "" ? " is-on" : ""}`} onClick={() => setWhy("")}>
              <span className="bt-run-name">every act</span>
              <small>{all.length}</small>
            </button>
          </li>
          {WHYS.map((w) => (
            <li key={w}>
              <button type="button" className={`lf-pick${why === w ? " is-on" : ""}`} onClick={() => setWhy(why === w ? "" : w)}>
                <span className="bt-run-name">{WHY_LABEL[w]}</span>
                <small>{counts[w] ?? 0}</small>
              </button>
            </li>
          ))}
        </ul>
        <p className="lf-dim lf-small">
          A thumbs down on a reply in BIM chat makes it a case, with your comments as the note. Sending again, skipping, undoing and rejecting a card are not verdicts: a resend is usually the Wi-Fi.
        </p>
      </RailStep>
      <RailStep n={2} title="Filter" em={`${shown.length}/${all.length}`}>
        <input className="bt-input" placeholder="words in the line, reply or expected" value={q} onChange={(e) => setQ(e.target.value)} />
        <label className="lf-switch">
          <input type="checkbox" checked={keptOnly} onChange={(e) => setKeptOnly(e.target.checked)} /> kept only
        </label>
      </RailStep>
      <RailStep n={3} title="Kept" em={`${kept.size} · ${confirmed.size} tests`}>
        <p className="lf-small">
          Kept cases go to <code>{KEPT_FILE}</code>, not in git. Open a case and say what BIM should have done to make it a
          test line in <code>{REGRESSIONS_FILE}</code>. Every scorecard run adds those lines.
        </p>
        <div className="lf-row" style={{ marginTop: 8 }}>
          <button type="button" className="lf-key is-small" disabled={!all.length} onClick={storeRun}>
            Store as a test run
          </button>
        </div>
        {stored ? <p className="lf-dim lf-small">Stored {when(Date.parse(stored))}. It reads as Verdict replay on /lab/tests.</p> : null}
      </RailStep>
      <RailStep n={4} title="Read from" em={body ? body.transcripts.length + (body.chatRows.length ? 1 : 0) : "…"}>
        <ul className="lf-list lf-small">
          {(body?.transcripts ?? []).map((t) => (
            <li key={t.file}>
              <code>{t.file}</code>
            </li>
          ))}
          {body?.chatRows.length ? (
            <li>
              <code>bim-chat.jsonl</code> ({body.chatRows.length} rows)
            </li>
          ) : null}
          {body ? (
            <li>{body.routeVerdicts.length} route verdicts</li>
          ) : null}
        </ul>
      </RailStep>
    </>
  )

  return (
    <LabCols rail={rail}>
      {!body ? (
        <p className="lf-empty">{err ? "Could not read the chats." : "Reading the chats…"}</p>
      ) : (
        <>
          <Plate
            lamp={all.length ? "split" : "on"}
            word={`${all.length} marked bad`}
            sub={`verdict-replay · ${WHYS.map((w) => `${WHY_LABEL[w]} ${counts[w] ?? 0}`).join(" · ")}`}
            right={
              <span>
                kept <b>{kept.size}</b>
              </span>
            }
          />
          <Sheet k="Marked bad" aside={`${shown.length} shown · newest first`}>
            {shown.length ? (
              <table className="lf-table bt-rows">
                <thead>
                  <tr>
                    <th />
                    <th>Line and what BIM did</th>
                    <th>What you said</th>
                    <th>When</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {shown.map((c) => (
                    <tr key={c.id} className={open === c.id ? "is-on" : ""} onClick={() => setOpen(open === c.id ? null : c.id)}>
                      <td className="bt-lamps">
                        <span className="lf-chip">{WHY_LABEL[c.why]}</span>
                        {c.sends ? <span className="lf-small lf-num"> ×{c.sends.length}</span> : null}
                        {confirmed.has(c.id) ? <span className="lf-chip is-sea">test</span> : null}
                      </td>
                      <td className="lf-wrap bt-clip">
                        {c.line}
                        <small>
                          {c.gotKind ? `${c.gotKind} · ` : ""}
                          {c.got.slice(0, 160)}
                        </small>
                      </td>
                      <td className="lf-small lf-wrap">{c.expected}</td>
                      <td className="lf-small lf-num">{when(c.at)}</td>
                      <td>
                        <button
                          type="button"
                          data-no95
                          className={`lf-key is-small${kept.has(c.id) ? " is-go" : ""}`}
                          onClick={(e) => {
                            e.stopPropagation()
                            void toggleKeep(c)
                          }}
                        >
                          {kept.has(c.id) ? "Kept" : "Keep"}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="lf-dim">Nothing here.</p>
            )}
          </Sheet>
          <Sheet k="Every thumb and comment" aside={`${marks.length} replies · newest first`}>
            {marks.length ? (
              <table className="lf-table bt-rows">
                <thead>
                  <tr>
                    <th />
                    <th>Your line and BIM&apos;s reply</th>
                    <th>Comments</th>
                    <th>When</th>
                  </tr>
                </thead>
                <tbody>
                  {marks.map((m) => (
                    <tr key={m.id}>
                      <td className="bt-lamps">{m.mark ? <span className="lf-chip">{m.mark === "up" ? "thumbs up" : "thumbs down"}</span> : null}</td>
                      <td className="lf-wrap bt-clip">
                        {m.line}
                        <small>{m.reply.slice(0, 160)}</small>
                      </td>
                      <td className="lf-small lf-wrap">{m.comments.join(" · ")}</td>
                      <td className="lf-small lf-num">{when(m.at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="lf-dim">No thumbs or comments yet. Hover a reply in BIM chat for the three icons.</p>
            )}
          </Sheet>
        </>
      )}
      {sel ? <CorrectionDetail key={sel.id} c={sel} isTest={confirmed.has(sel.id)} onSave={(label) => saveTest(sel, label)} onClose={() => setOpen(null)} /> : null}
    </LabCols>
  )
}

function CorrectionDetail({
  c,
  isTest,
  onSave,
  onClose,
}: {
  c: Correction
  isTest: boolean
  onSave: (label: RegressionLabel | null) => Promise<string | null>
  onClose: () => void
}) {
  return (
    <div className="bt-detail" role="dialog" aria-label="Correction detail">
      <Sheet
        k={WHY_LABEL[c.why]}
        aside={
          <button type="button" className="bt-link" onClick={onClose}>
            close
          </button>
        }
      >
        <p className="lf-wrap bt-said">{c.line}</p>
        <p className="lf-small">
          {c.chat ? `${c.chat} · ` : ""}
          {when(c.at)} · <code>{c.id}</code>
        </p>
      </Sheet>
      <Sheet k="Expected">
        <p className="lf-wrap">{c.expected}</p>
        {c.note ? <p className="lf-small lf-dim">{c.note}</p> : null}
      </Sheet>
      <TestLineForm c={c} isTest={isTest} onSave={onSave} />
      {c.sends ? (
        <Sheet k="Sends" aside="each send but the last was sent again">
          <div className="bt-timeline">
            {c.sends.map((s, k) => (
              <div key={k} className={`bt-neuron is-${k < c.sends!.length - 1 ? "error" : "ok"}`}>
                <div className="bt-send">
                  <Lamp state={k < c.sends!.length - 1 ? "split" : "on"} />
                  <span className="lf-num lf-small">{when(s.at)}</span>
                  <span className="lf-chip">{s.status ? `{${s.status}}` : (s.kind ?? "reply")}</span>
                  <span className="lf-small lf-wrap">{s.reply.slice(0, 220)}</span>
                </div>
              </div>
            ))}
          </div>
        </Sheet>
      ) : (
        <Sheet k="What BIM did">
          <pre className="bt-pre">{c.got}</pre>
        </Sheet>
      )}
    </div>
  )
}

/** What BIM should have done, said by the person: saved, it is a line of the regressions set. */
function TestLineForm({ c, isTest, onSave }: { c: Correction; isTest: boolean; onSave: (label: RegressionLabel | null) => Promise<string | null> }) {
  const [label, setLabel] = useState<RegressionLabel>(() => draftLabel(c))
  const [writes, setWrites] = useState("")
  const [msg, setMsg] = useState<string | null>(null)
  const full: RegressionLabel = {
    ...label,
    expectWrites: writes
      .split(/[;\n]/)
      .map((w) => w.trim())
      .filter(Boolean),
  }
  const problems = labelProblems(full)
  async function save() {
    const err = await onSave(full)
    setMsg(err ?? "Saved. The next scorecard run includes this line.")
  }
  return (
    <Sheet k="Make it a test line" aside={isTest ? <span className="lf-chip is-sea">in the regressions set</span> : "what BIM should have done"}>
      <div className="bt-form">
        <label className="lf-small">
          Lane
          <select className="bt-select" value={label.expectedLane} onChange={(e) => setLabel({ ...label, expectedLane: e.target.value })}>
            <option value="">pick one</option>
            {LABEL_LANES.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <label className="lf-small">
          Chat lane (optional)
          <select className="bt-select" value={label.expectedChatLane ?? ""} onChange={(e) => setLabel({ ...label, expectedChatLane: e.target.value || undefined })}>
            <option value="">any</option>
            {CHAT_LANES.map((l) => (
              <option key={l.id} value={l.id}>
                {l.id}
              </option>
            ))}
          </select>
        </label>
        <label className="lf-small">
          What it should have done
          <input className="bt-input" placeholder="To Do: text Ada back" value={label.expectedAction} onChange={(e) => setLabel({ ...label, expectedAction: e.target.value })} />
        </label>
        <label className="lf-small">
          Store change (optional, ; between)
          <input className="bt-input" placeholder="todo +1 'ada' ; none" value={writes} onChange={(e) => setWrites(e.target.value)} />
        </label>
      </div>
      {label.expectedLane && problems.length ? <p className="lf-small lf-error">{problems.join(" ")}</p> : null}
      <div className="lf-row" style={{ marginTop: 8 }}>
        <button type="button" data-no95 className={`lf-key is-small${problems.length ? "" : " is-go"}`} disabled={problems.length > 0} onClick={() => void save()}>
          {isTest ? "Save again" : "Save as a test line"}
        </button>
        {isTest ? (
          <button
            type="button"
            className="lf-key is-small"
            onClick={() =>
              void onSave(null).then((err) => setMsg(err ?? "Taken out of the regressions set."))
            }
          >
            Take out
          </button>
        ) : null}
      </div>
      {msg ? <p className="lf-small lf-dim">{msg}</p> : null}
    </Sheet>
  )
}
