/**
 * components/Docs/topic-ask.tsx — Ask the Topic BIMBY about what is in focus in the text network
 *
 * Sits in the Network face's side column. What it reads follows the pick: a
 * topic row, a gap, picked words, or (with nothing picked) the whole network.
 * Starter keys are the InfraNodus modes in plain words (summarize, what is
 * open, develop, what is left out, bridge). Each answer names the paragraphs
 * it used (`S3` opens that page), lists ideas (**Add** sends one to Quick
 * Add), and has **Save note**: the answer and its ideas go onto a `topic`
 * item, made if it is not saved yet. **Save topic** saves the topic alone.
 * **Trace** shows the model, time, thought and the cited paragraphs.
 * Logic: `lib/topic-ask-bimby/`.
 */
"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { openQuickAddWith } from "@/lib/doc-selection/doc-selection-bus"
import { openItemDetailPopup } from "@/lib/points-ledger-nav"
import { useTaskStore } from "@/lib/task-store"
import type { TextNetworkAnalysis } from "@/lib/text-network/analyze"
import type { TextNetwork } from "@/lib/text-network/build"
import { graphText, starterQuestions, topicFacts, type TopicAskLine, type TopicFocus } from "@/lib/topic-ask-bimby/ask"
import { askTopic, loadTopicThread, saveTopicThread, topicAskLineId } from "@/lib/topic-ask-bimby/run"
import { findTopicItem, saveTopic, saveTopicNote, type TopicToSave } from "@/lib/topic-ask-bimby/save"

/** What a save writes for this focus: the topic's words, or both sides of a gap, or the picked words. */
export function topicToSave(net: TextNetwork, analysis: TextNetworkAnalysis, focus: TopicFocus, scope: string): TopicToSave {
  const topics = focus.topicIds.map((id) => analysis.topics.find((t) => t.id === id)).filter((t) => !!t)
  const label = (id: string) => analysis.byId.get(id)?.label ?? id
  const words =
    focus.kind === "topic"
      ? topics[0]!.top
      : focus.kind === "gap"
        ? topics.flatMap((t) => t.top.slice(0, 2))
        : focus.kind === "words"
          ? focus.conceptIds.map(label)
          : topics.map((t) => t.top[0]!).filter(Boolean)
  const inFocus = new Set(focus.conceptIds)
  const sourceIds = [...new Set(net.statements.filter((s) => s.concepts.some((c) => inFocus.has(c))).map((s) => s.sourceId))]
  return {
    words,
    name: focus.kind === "all" ? `All topics · ${scope}` : focus.kind === "gap" ? focus.label : undefined,
    influence: focus.kind === "topic" ? topics[0]!.influence : undefined,
    scope,
    sourceIds,
  }
}

export function TopicAsk({
  net,
  analysis,
  focus,
  scope,
  secretIds,
  onOpen,
}: {
  net: TextNetwork
  analysis: TextNetworkAnalysis
  focus: TopicFocus
  /** "Shown docs", "All docs", or the page title. */
  scope: string
  /** Pages whose paragraphs the model must not read. */
  secretIds: ReadonlySet<string>
  onOpen: (docId: string) => void
}) {
  const [lines, setLines] = useState<TopicAskLine[]>([])
  const [draft, setDraft] = useState("")
  const [busy, setBusy] = useState(false)
  const [traceOpen, setTraceOpen] = useState<number | null>(null)
  const screenRef = useRef<HTMLDivElement>(null)
  const graph = useMemo(() => graphText(net, analysis, focus), [net, analysis, focus])
  const starters = useMemo(() => starterQuestions(focus), [focus])
  const target = useMemo(() => topicToSave(net, analysis, focus, scope), [net, analysis, focus, scope])
  const saved = useTaskStore((s) => findTopicItem(s.tasks, target.words))
  const factCount = useMemo(() => topicFacts(net, analysis, focus, { secretIds }).length, [net, analysis, focus, secretIds])

  useEffect(() => {
    setLines(loadTopicThread(focus.key))
    setTraceOpen(null)
    setDraft("")
  }, [focus.key])

  useEffect(() => {
    const el = screenRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [lines.length, busy])

  const send = async (text: string) => {
    const said = text.trim()
    if (!said || busy) return
    const you: TopicAskLine = { id: topicAskLineId(), who: "you", text: said, at: new Date().toISOString() }
    const withYou = [...lines, you]
    setLines(withYou)
    setDraft("")
    setBusy(true)
    const facts = topicFacts(net, analysis, focus, { question: said, secretIds })
    const reply = await askTopic({ scope, focus, graph, facts, thread: lines, said })
    const next = [...withYou, reply]
    setLines(next)
    saveTopicThread(focus.key, next)
    setBusy(false)
  }

  const questionFor = (i: number) => {
    for (let j = i - 1; j >= 0; j--) if (lines[j]!.who === "you") return lines[j]!.text
    return ""
  }

  const saveNote = (i: number) => {
    const line = lines[i]!
    const item = saveTopicNote({ ...target, name: target.name ?? saved?.description }, questionFor(i), line)
    const next = lines.map((l, k) => (k === i ? { ...l, savedTo: item.id } : l))
    setLines(next)
    saveTopicThread(focus.key, next)
  }

  const lastName = [...lines].reverse().find((l) => l.name)?.name

  return (
    <section className="tn-sec tn-ask" aria-label={`Ask about ${focus.label}`}>
      <div className="tn-ask-head">
        <h3 className="tn-h">Ask</h3>
        <span className="tn-ask-focus" title={graph}>
          {focus.label}
        </span>
      </div>
      <div className="tn-chips">
        {focus.kind !== "words" ? (
          <button
            type="button"
            className="tn-chip"
            data-no95
            title={saved ? "Update the saved topic item" : "Save this as a Topic item, linked to the pages it came from"}
            onClick={() => saveTopic({ ...target, name: target.name ?? lastName })}
          >
            {saved ? "Update topic" : "Save topic"}
          </button>
        ) : null}
        {saved ? (
          <button type="button" className="tn-chip is-on" data-no95 title="Open the saved topic item" onClick={() => openItemDetailPopup(saved.id)}>
            Open {saved.description}
          </button>
        ) : null}
        {lines.length ? (
          <button
            type="button"
            className="tn-chip is-off"
            data-no95
            onClick={() => {
              setLines([])
              saveTopicThread(focus.key, [])
            }}
          >
            Clear
          </button>
        ) : null}
      </div>

      <div className="tn-ask-screen" ref={screenRef} aria-live="polite">
        {!lines.length ? (
          <div className="tn-ask-starters">
            <p className="tn-p tn-quiet">
              Reads the {factCount} paragraph{factCount === 1 ? "" : "s"} that carry this most.
            </p>
            {starters.map((q) => (
              <button key={q} type="button" className="tn-statement" data-no95 onClick={() => void send(q)}>
                {q}
              </button>
            ))}
          </div>
        ) : null}
        {lines.map((line, i) =>
          line.who === "you" ? (
            <p key={line.id ?? i} className="tn-ask-line is-you">
              {line.text}
            </p>
          ) : (
            <div key={line.id ?? i} className="tn-ask-line is-bimby">
              {line.name ? <p className="tn-ask-name">{line.name}</p> : null}
              <p className="tn-ask-text">{line.text}</p>
              {line.ideas?.length ? (
                <ul className="tn-ask-ideas" aria-label="Ideas">
                  {line.ideas.map((idea) => (
                    <li key={idea} className="tn-q">
                      {idea}
                      <button type="button" className="tn-mini" data-no95 title="Put this idea in Quick Add" onClick={() => openQuickAddWith(idea)}>
                        Add
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
              <div className="tn-chips">
                {(line.citeFacts ?? []).map((f) => (
                  <button key={f.id} type="button" className="tn-mini" data-no95 title={`${f.sourceTitle}: ${f.text}`} onClick={() => onOpen(f.sourceId)}>
                    {f.id}
                  </button>
                ))}
                <button
                  type="button"
                  className="tn-mini"
                  data-no95
                  disabled={!!line.savedTo}
                  title="Add this answer and its ideas to the topic item's notes"
                  onClick={() => saveNote(i)}
                >
                  {line.savedTo ? "Saved" : "Save note"}
                </button>
                <button type="button" className="tn-mini" data-no95 aria-expanded={traceOpen === i} onClick={() => setTraceOpen(traceOpen === i ? null : i)}>
                  {line.by === "model" ? (line.model ?? "model") : "code"}
                  {typeof line.ms === "number" ? ` · ${(line.ms / 1000).toFixed(1)}s` : ""} · Trace
                </button>
              </div>
              {traceOpen === i ? (
                <div className="tn-ask-trace">
                  <p>{line.thought || "No thought kept."}</p>
                  {(line.citeFacts ?? []).map((f) => (
                    <p key={f.id}>
                      [{f.id}] {f.sourceTitle} · {f.text}
                    </p>
                  ))}
                </div>
              ) : null}
            </div>
          ),
        )}
        {busy ? <p className="tn-ask-line is-wait">Reading {factCount} paragraphs…</p> : null}
      </div>

      <form
        className="tn-ask-form"
        onSubmit={(event) => {
          event.preventDefault()
          void send(draft)
        }}
      >
        <textarea
          className="tn-input tn-ask-input"
          rows={2}
          value={draft}
          placeholder={`Ask about ${focus.label}…`}
          aria-label={`Ask about ${focus.label}`}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault()
              void send(draft)
            }
          }}
        />
        <button type="submit" className="tn-key" data-no95 disabled={busy || !draft.trim()}>
          Ask
        </button>
      </form>
    </section>
  )
}
