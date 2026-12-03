/**
 * components/Lab/BimTests/ResendFinder.tsx — Resend finder: the lines the person corrected, one click to keep
 *
 * Reads `/api/bim-test-replay` (the transcripts and stored verdicts, raw) and runs `lib/verdict-replay/` here:
 * resends within 30 minutes, "skip all", undo, rejected cards, corrected routes. Each is a case whose `expected`
 * is what the person did next. Keep puts one case in `data/verdict-replay/kept.jsonl`; "Store as a test run" sends
 * the whole `verdict-replay` run to the archive the Tests page reads. Renders only; the counting is in the lib.
 */
"use client"

import { useEffect, useMemo, useState } from "react"
import { recordTestRun } from "@/lib/test-runs/record"
import { findCorrections, type Correction, type CorrectionWhy, type RouteVerdictIn, type SuggestionVerdictIn } from "@/lib/verdict-replay/find"
import { KEPT_FILE, WHY_LABEL, keptRow, mergeTranscripts, toReplayRun } from "@/lib/verdict-replay/run"
import { fromChatRows, parseTranscriptText } from "@/lib/verdict-replay/transcript"
import { Lamp, LabCols, Plate, RailStep, Sheet } from "../LabFrame"

interface ReplayBody {
  transcripts: { file: string; text: string }[]
  chatRows: unknown[]
  suggestionVerdicts: SuggestionVerdictIn[]
  routeVerdicts: RouteVerdictIn[]
  kept: string[]
}

const WHYS: CorrectionWhy[] = ["resend", "skip", "undo", "reject", "route"]
const when = (ms: number) =>
  ms
    ? new Date(ms).toLocaleString(undefined, {
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      })
    : ""

/** Pure: the payload to corrections. The year of a header-less chat comes from the file name. */
export function correctionsOf(body: ReplayBody): Correction[] {
  const text = body.transcripts.flatMap((t) =>
    parseTranscriptText(t.text, {
      fallbackYear: Number(/(\d{4})-\d{2}-\d{2}/.exec(t.file)?.[1]) || undefined,
    }),
  )
  return findCorrections({
    msgs: mergeTranscripts(text, fromChatRows(body.chatRows)),
    suggestionVerdicts: body.suggestionVerdicts,
    routeVerdicts: body.routeVerdicts,
  })
}

export function ResendFinder() {
  const [body, setBody] = useState<ReplayBody | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [why, setWhy] = useState<CorrectionWhy | "">("")
  const [q, setQ] = useState("")
  const [keptOnly, setKeptOnly] = useState(false)
  const [kept, setKept] = useState<Set<string>>(new Set())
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
      })
      .catch((e: Error) => setErr(e.message))
  }, [])

  const all = useMemo(() => (body ? correctionsOf(body) : []), [body])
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
          A line sent again within 30 minutes marks the first reply wrong. Skip all, undo and a rejected card mark that card wrong.
        </p>
      </RailStep>
      <RailStep n={2} title="Filter" em={`${shown.length}/${all.length}`}>
        <input className="bt-input" placeholder="words in the line, reply or expected" value={q} onChange={(e) => setQ(e.target.value)} />
        <label className="lf-switch">
          <input type="checkbox" checked={keptOnly} onChange={(e) => setKeptOnly(e.target.checked)} /> kept only
        </label>
      </RailStep>
      <RailStep n={3} title="Kept" em={kept.size}>
        <p className="lf-small">
          Kept cases go to <code>{KEPT_FILE}</code>, not in git.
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
            <li>
              {body.suggestionVerdicts.length} card verdicts · {body.routeVerdicts.length} route verdicts
            </li>
          ) : null}
        </ul>
      </RailStep>
    </>
  )

  return (
    <LabCols rail={rail}>
      {!body ? (
        <p className="lf-empty">{err ? "Could not read the transcripts." : "Reading the transcripts…"}</p>
      ) : (
        <>
          <Plate
            lamp={all.length ? "split" : "on"}
            word={`${all.length} corrected`}
            sub={`verdict-replay · ${WHYS.map((w) => `${WHY_LABEL[w]} ${counts[w] ?? 0}`).join(" · ")}`}
            right={
              <span>
                kept <b>{kept.size}</b>
              </span>
            }
          />
          <Sheet k="Corrected lines" aside={`${shown.length} shown · newest first`}>
            {shown.length ? (
              <table className="lf-table bt-rows">
                <thead>
                  <tr>
                    <th />
                    <th>Line and what BIM did</th>
                    <th>Expected, from what came next</th>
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
        </>
      )}
      {sel ? <CorrectionDetail c={sel} onClose={() => setOpen(null)} /> : null}
    </LabCols>
  )
}

function CorrectionDetail({ c, onClose }: { c: Correction; onClose: () => void }) {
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
