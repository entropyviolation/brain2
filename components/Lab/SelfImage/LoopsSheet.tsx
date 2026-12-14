/**
 * components/Lab/SelfImage/LoopsSheet.tsx — Open loops by kind, your keys on each, and your forecasts scored
 *
 * Slice S3 of `docs/BRAIN_MODEL_PLAN.md`, in the Self-image lab. Groups: putting off, gone quiet, owed (promises
 * and asks), waiting on, wants, wondering, expectations, closed. Each loop shows how it was said, what would close
 * it, and the line that opened it. Keys write your word as a told self-claim (`lib/open-loops/keep.ts`): Done and
 * Not a loop on the rest, Right and Wrong on an expectation. Two switches (law 10): the Loop keeper and Cues.
 * Expectations show a calibration line: for each way you said how sure you were, how often it came true.
 */
"use client"

import { calibration, forgetting, puttingOff, type LoopDecision, type OpenLoop } from "@/lib/open-loops/loops"
import { decideLoop, useLoopReadersStore } from "@/lib/open-loops/keep"
import { forgetLoopCache } from "@/lib/open-loops/run"
import { loopLine } from "@/lib/self-ask/run"

type Group = { k: string; note: string; pick: (loops: OpenLoop[]) => OpenLoop[] }

const open = (l: OpenLoop) => l.status === "open"

const GROUPS: Group[] = [
  { k: "Putting off", note: "Said on two or more days, still open", pick: puttingOff },
  { k: "Gone quiet", note: "Said, never done, not said again", pick: forgetting },
  { k: "Owed", note: "Promised in a text, or asked of you", pick: (l) => l.filter((x) => open(x) && (x.kind === "promise" || x.kind === "asked")) },
  { k: "Open", note: "Said lately, nothing shows it done yet", pick: (l) => l.filter((x) => open(x) && x.kind === "intend" && x.days < 2 && x.quiet < 7 && !x.soon) },
  { k: "Waiting on", note: "Closes when they write", pick: (l) => l.filter((x) => open(x) && x.kind === "wait") },
  { k: "Wants", note: "Closes on a purchase with its words", pick: (l) => l.filter((x) => open(x) && x.kind === "want") },
  { k: "Wondering", note: "Closes when you say you found out", pick: (l) => l.filter((x) => open(x) && x.kind === "wonder") },
  { k: "Expecting", note: "Your forecasts, waiting for how they come out", pick: (l) => l.filter((x) => open(x) && x.kind === "expect") },
  { k: "Closed", note: "A later row, or your word", pick: (l) => l.filter((x) => x.status === "closed") },
]

function Keys({ loop, onDecide }: { loop: OpenLoop; onDecide: () => void }) {
  const say = (d: LoopDecision["decision"]) => {
    decideLoop(loop, d)
    forgetLoopCache()
    onDecide()
  }
  if (loop.status === "closed") return null
  return (
    <span className="lf-row si-keys">
      {loop.kind === "expect" ? (
        <>
          <button type="button" className="lf-key is-small" onClick={() => say("right")}>
            Right
          </button>
          <button type="button" className="lf-key is-small" onClick={() => say("wrong")}>
            Wrong
          </button>
        </>
      ) : (
        <button type="button" className="lf-key is-small" onClick={() => say("done")}>
          Done
        </button>
      )}
      <button type="button" className="lf-key is-small" onClick={() => say("not-a-loop")}>
        Not a loop
      </button>
    </span>
  )
}

function Switches() {
  const { keep, cues, setKeep, setCues } = useLoopReadersStore()
  return (
    <div className="lf-row si-readers">
      <label className="lf-switch">
        <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} />
        <span>
          <b>Loop keeper</b>
          <span className="lf-dim"> · loops said twice, promises, asks and forecasts are kept as proposed self-claims, once a day.</span>
        </span>
      </label>
      <label className="lf-switch">
        <input type="checkbox" checked={cues} onChange={(e) => setCues(e.target.checked)} />
        <span>
          <b>Cues</b>
          <span className="lf-dim"> · when a loop&apos;s person or thing comes up in BIM chat, BIM brings it back once that day.</span>
        </span>
      </label>
    </div>
  )
}

function Calibration({ loops }: { loops: OpenLoop[] }) {
  const cal = calibration(loops)
  if (!cal.scored && !cal.open) return null
  return (
    <p className="lf-small si-cal">
      <b>Forecasts</b>{" "}
      <span className="lf-dim">
        · {cal.right} of {cal.scored} right
        {cal.bands.map((b) => ` · “${b.label}” ${b.right}/${b.scored}`).join("")}
        {cal.brier != null ? ` · score ${cal.brier.toFixed(2)} (0 perfect, 0.25 a coin)` : ""} · {cal.open} open
      </span>
    </p>
  )
}

export function LoopsSheetBody({ loops, onDecide }: { loops: OpenLoop[]; onDecide: () => void }) {
  return (
    <>
      <Switches />
      <Calibration loops={loops} />
      {loops.length ? (
        <div className="si-loops">
          {GROUPS.map((g) => {
            const list = g.pick(loops).slice(0, 12)
            if (!list.length) return null
            return (
              <div key={g.k}>
                <p className="lf-small">
                  <b>{g.k}</b> <span className="lf-dim">· {g.note} · {list.length}</span>
                </p>
                <ul className="si-claims">
                  {list.map((l) => (
                    <li key={l.id} title={l.mentions.map((m) => m.said).join("\n")}>
                      <span className="si-text">{loopLine(l).replace(/^• /, "")}</span>
                      <span className="si-meta">
                        {l.kind} · {l.hedge}
                        {l.confidence != null ? ` · ${Math.round(l.confidence * 100)}% sure` : ""}
                        {l.due ? ` · by ${l.due}` : ""} · closes by {l.closeBy} · {l.mentions[0]!.address}
                        {l.closedBy ? ` · ${l.verdict ? `${l.verdict}, ` : ""}closed by ${l.closedBy.source}: ${l.closedBy.text}` : ""}
                      </span>
                      <Keys loop={l} onDecide={onDecide} />
                    </li>
                  ))}
                </ul>
              </div>
            )
          })}
        </div>
      ) : (
        <div className="lf-empty">
          <b>No open loops yet.</b>
          Every {"“I need to …”, “I bet …”, “waiting on …”, “I wonder …”"} you say in BIM chat, a text you send, or a request
          texted to you becomes one. A later row that shows it done closes it.
        </div>
      )}
    </>
  )
}
