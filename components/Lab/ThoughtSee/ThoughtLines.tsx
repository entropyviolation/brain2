/**
 * components/Lab/ThoughtSee/ThoughtLines.tsx — The lines behind a click
 *
 * A cluster, a point, a day, or a tag. The text is the line as written. Topics are
 * the words that set this set apart. Proposed tags stay as the night left them.
 * The keys under an open line are the person's labels.
 */
"use client"

import { useEffect } from "react"
import type { TopicWord } from "@/lib/thought-see/topics"
import { THOUGHT_TAGS, type ThoughtTag } from "@/lib/thought-see/types"
import { CLUSTER_INK } from "./ThoughtMap"

export type SeenLine = {
  id: string
  at: string
  day: string
  cluster: number | null
  text: string
  proposed: ThoughtTag[]
  labels: ThoughtTag[]
  centre: boolean
  /** The chats are still being read. The words are not missing yet. */
  pending?: boolean
}

function when(line: SeenLine): string {
  const d = new Date(line.at)
  if (Number.isNaN(d.getTime())) return line.day || line.id
  return d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })
}

export function ThoughtLines({
  title,
  aside,
  topics,
  lines,
  openId,
  onOpen,
  onLabel,
  onClose,
  nameOf,
}: {
  title: string
  aside: string
  topics: TopicWord[]
  lines: SeenLine[]
  openId: string | null
  onOpen: (id: string) => void
  onLabel: (id: string, tag: ThoughtTag) => void
  onClose: () => void
  nameOf: (cluster: number) => string
}) {
  useEffect(() => {
    if (!openId) return
    document.getElementById(`thought-line-${openId}`)?.scrollIntoView({ block: "nearest" })
  }, [openId])

  return (
    <section className="lf-sheet" aria-label={title}>
      <div className="lf-sheet-head">
        <h3 className="lf-k">{title}</h3>
        <span className="lf-sheet-aside">{aside}</span>
        <button type="button" className="lf-key is-small" data-no95 onClick={onClose}>
          Close
        </button>
      </div>
      {topics.length ? (
        <div className="ts-topics">
          <span className="lf-k">Topics</span>
          {topics.map((t) => (
            <span key={t.word} className="lf-chip is-corn" title={`${t.lines} ${t.lines === 1 ? "line" : "lines"}`}>
              {t.word}
            </span>
          ))}
        </div>
      ) : null}
      {lines.length ? (
        <div className="ts-lines">
          {lines.map((line) => {
            const open = line.id === openId
            const ink = line.cluster == null ? "#8b9096" : CLUSTER_INK[line.cluster % CLUSTER_INK.length]
            return (
              <article key={line.id} id={`thought-line-${line.id}`} className={`ts-line${open ? " is-on" : ""}`} style={{ borderLeftColor: ink }}>
                <button type="button" className="ts-line-open" data-no95 aria-expanded={open} onClick={() => onOpen(line.id)}>
                  <span className="ts-line-meta">
                    <time dateTime={line.at || undefined}>{when(line)}</time>
                    {line.cluster != null ? <span>{nameOf(line.cluster)}</span> : <span>no vector</span>}
                    {line.centre ? <span>centre</span> : null}
                  </span>
                  <p>{line.pending ? "Reading the chats." : line.text || "No text kept for this line."}</p>
                  {line.proposed.length || line.labels.length ? (
                    <span className="ts-pills">
                      {line.proposed.map((t) => (
                        <span key={`p-${t}`} className="lf-chip" title="Proposed">
                          {t}
                        </span>
                      ))}
                      {line.labels.map((t) => (
                        <span key={`y-${t}`} className="lf-chip is-sea is-strong" title="Your label">
                          {t}
                        </span>
                      ))}
                    </span>
                  ) : null}
                </button>
                {open ? (
                  <div className="ts-label">
                    <span className="lf-k">Proposed</span>
                    <span className="ts-pills">
                      {line.proposed.length ? line.proposed.map((t) => (
                        <span key={t} className="lf-chip">
                          {t}
                        </span>
                      )) : <span className="lf-dim lf-small">None</span>}
                    </span>
                    <span className="lf-k">Yours</span>
                    <span className="ts-pills">
                      {THOUGHT_TAGS.map((tag) => {
                        const on = line.labels.includes(tag)
                        return (
                          <button key={tag} type="button" className={`lf-key is-small${on ? " is-go" : ""}`} data-no95 aria-pressed={on} onClick={() => onLabel(line.id, tag)}>
                            {tag}
                          </button>
                        )
                      })}
                    </span>
                  </div>
                ) : null}
              </article>
            )
          })}
        </div>
      ) : (
        <p className="lf-dim">No line in this set.</p>
      )}
    </section>
  )
}
