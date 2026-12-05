/**
 * components/Lab/BimTests/TestContents.tsx — Test contents: every BIM chat test line, what it expects, what BIM last said
 *
 * Reads `/api/bim-test-runs?contents=1` (the labelled lines, every set, the drafts not yet labelled, the line checks,
 * the real conversations, and each line's newest scorecard row) and adds the committed fixtures. `testContents`
 * (`lib/bim-scorecard/contents.ts`) makes one row per line or conversation turn. Pick a row for everything about it:
 * the expected lane, chat lane, action, store change, fields, the reply saved with it, the last run's reply, writes,
 * diff and checks, and the row as stored. Under the row, the person's comments on the line: what they are about (the
 * line, what it expects, the reply, the row as stored) and what they say, kept by `/api/bim-test-comments`.
 */
"use client"

import { useEffect, useMemo, useState, type ReactNode } from "react"
import { contentTotals, filterContents, GROUP_WORD, isToday, testContents, unlabelled, type ContentFile, type ContentShow, type LastRun, type TestLine } from "@/lib/bim-scorecard/contents"
import { COMMENT_ON, commentCounts, commentsFor, newComment, type CommentOn, type TestComment } from "@/lib/bim-scorecard/comments"
import { FIXTURE_LINES } from "@/lib/bim-scorecard/fixture"
import { S1_FIXTURE_LINES } from "@/lib/bim-scorecard/fixture-s1"
import { FIXTURE_CONVOS } from "@/lib/bim-scorecard/fixture-convos"
import { Lamp, LabCols, Plate, RailStep, Sheet } from "../LabFrame"

const FIXTURES = {
  lines: [
    { file: "lib/bim-scorecard/fixture.ts", rows: FIXTURE_LINES },
    { file: "lib/bim-scorecard/fixture-s1.ts", rows: S1_FIXTURE_LINES },
  ],
  convos: [{ file: "lib/bim-scorecard/fixture-convos.ts", convos: FIXTURE_CONVOS }],
}
const PAGE = 300
const SHOWS: { id: ContentShow; label: string }[] = [
  { id: "all", label: "all" },
  { id: "today", label: "today" },
  { id: "unlabelled", label: "unlabelled" },
  { id: "missed", label: "missed last run" },
  { id: "never-run", label: "never run" },
]
const when = (iso?: string) => (iso ? new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "")
const lamp = (v?: boolean) => (v === undefined ? "dim" : v ? "on" : "off")

/** The comments route's answer. A page instead of JSON means the hub started before the route existed. */
async function commentsBody(res: Response): Promise<{ comments?: TestComment[] }> {
  const raw = await res.text()
  let b: { ok?: boolean; error?: string; comments?: TestComment[] }
  try {
    b = JSON.parse(raw)
  } catch {
    throw new Error("The hub has no comments route yet. Restart npm run dev.")
  }
  if (!res.ok || b.ok === false) throw new Error(b.error ?? `HTTP ${res.status}`)
  return b
}

export function TestContents() {
  const [body, setBody] = useState<{ files: ContentFile[]; last: Record<string, LastRun> } | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [file, setFile] = useState("")
  const [lane, setLane] = useState("")
  const [chatLane, setChatLane] = useState("")
  const [show, setShow] = useState<ContentShow>("all")
  const [q, setQ] = useState("")
  const [limit, setLimit] = useState(PAGE)
  const [open, setOpen] = useState<string | null>(null)
  const [comments, setComments] = useState<TestComment[]>([])
  const [commentErr, setCommentErr] = useState<string | null>(null)

  useEffect(() => {
    fetch("/api/bim-test-runs?contents=1")
      .then(async (res) => {
        const b = (await res.json()) as { ok?: boolean; error?: string; files: ContentFile[]; last: Record<string, LastRun> }
        if (!res.ok || b.ok === false) throw new Error(b.error ?? `HTTP ${res.status}`)
        setBody(b)
      })
      .catch((e: Error) => setErr(e.message))
    fetch("/api/bim-test-comments")
      .then(async (res) => {
        const b = await commentsBody(res)
        setComments(b.comments ?? [])
      })
      .catch((e: Error) => setCommentErr(e.message))
  }, [])

  /** Adds a comment, or with an id takes one out. The hub answers with the whole list. */
  async function postComment(body: { comment: TestComment } | { uncomment: string }): Promise<boolean> {
    try {
      const res = await fetch("/api/bim-test-comments", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
      const b = await commentsBody(res)
      setComments(b.comments ?? [])
      setCommentErr(null)
      return true
    } catch (e) {
      setCommentErr((e as Error).message)
      return false
    }
  }

  const lines = useMemo(() => (body ? testContents(body.files, body.last, FIXTURES) : []), [body])
  const shown = useMemo(() => filterContents(lines, { q, file, lane, chatLane, show }), [lines, q, file, lane, chatLane, show])
  const totals = useMemo(() => contentTotals(lines), [lines])
  const files = useMemo(() => {
    const by = new Map<string, { group: TestLine["group"]; n: number; today: number }>()
    for (const l of lines) {
      const f = by.get(l.file) ?? { group: l.group, n: 0, today: 0 }
      f.n++
      if (isToday(l)) f.today++
      by.set(l.file, f)
    }
    return [...by.entries()]
  }, [lines])
  const lanes = useMemo(() => [...new Set(lines.map((l) => l.expectedLane).filter(Boolean) as string[])].sort(), [lines])
  const chatLanes = useMemo(() => [...new Set(lines.map((l) => l.expectedChatLane).filter(Boolean) as string[])].sort(), [lines])
  useEffect(() => setLimit(PAGE), [q, file, lane, chatLane, show])
  const line = lines.find((l) => l.key === open) ?? null
  const counts = useMemo(() => commentCounts(comments), [comments])
  const at = line ? shown.findIndex((l) => l.key === line.key) : -1
  /** Steps the open sheet to the line before or after it in the shown list, and keeps the page showing it. */
  const step = (by: -1 | 1) => {
    const next = shown[at + by]
    if (!next) return
    if (at + by >= limit) setLimit(limit + PAGE)
    setOpen(next.key)
  }
  useEffect(() => {
    if (!line) return
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return
      if (e.key === "ArrowLeft") step(-1)
      else if (e.key === "ArrowRight") step(1)
      else if (e.key === "Escape") setOpen(null)
      else return
      e.preventDefault()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  })

  if (!body) return <p className="lf-empty">{err ? <span className="lf-error">{err}</span> : "Reading every test line…"}</p>

  const rail = (
    <>
      <RailStep n={1} title="Sources" em={files.length}>
        <ul className="lf-list bt-runs">
          <li>
            <button type="button" className={`lf-pick${!file ? " is-on" : ""}`} onClick={() => setFile("")}>
              <span className="bt-run-name">every source</span>
              <small>{lines.length}</small>
            </button>
          </li>
          {files.map(([f, s]) => (
            <li key={f}>
              <button type="button" className={`lf-pick${file === f ? " is-on" : ""}`} onClick={() => setFile(file === f ? "" : f)} title={f}>
                <span className="bt-run-name">
                  {f.split("/").pop()}
                  <small>
                    {GROUP_WORD[s.group]}
                    {s.today ? ` · ${s.today} today` : ""}
                  </small>
                </span>
                <small>{s.n}</small>
              </button>
            </li>
          ))}
        </ul>
      </RailStep>
      <RailStep n={2} title="Filter" em={`${shown.length}/${lines.length}`}>
        <input className="bt-input" placeholder="words in the line, action, notes, reply" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="bt-select" aria-label="expected lane" value={lane} onChange={(e) => setLane(e.target.value)}>
          <option value="">every expected lane</option>
          {lanes.map((l) => (
            <option key={l} value={l}>
              {l}
            </option>
          ))}
        </select>
        <select className="bt-select" aria-label="expected chat lane" value={chatLane} onChange={(e) => setChatLane(e.target.value)}>
          <option value="">every chat lane</option>
          {chatLanes.map((l) => (
            <option key={l} value={l}>
              {l}
            </option>
          ))}
        </select>
        <div className="bt-seg">
          {SHOWS.map((s) => (
            <button key={s.id} type="button" className={`lf-key${show === s.id ? " is-on" : ""}`} onClick={() => setShow(s.id)}>
              {s.label}
            </button>
          ))}
        </div>
        <p className="lf-dim lf-small">Today: a file dated today, or a line said today. Label drafts, then move them into a set.</p>
      </RailStep>
    </>
  )

  return (
    <LabCols rail={rail}>
      <Plate
        lamp={totals.labelled === totals.lines ? "on" : "split"}
        word={`${totals.lines} test lines`}
        sub={`${totals.labelled} labelled · ${totals.lines - totals.labelled} waiting for a label · ${totals.today} new today · ${totals.ran} ran in a scorecard`}
        right={
          <>
            <span>
              chat lane <b>{totals.chatLane}</b>
            </span>
            <span>
              store change <b>{totals.writes}</b>
            </span>
            <span>
              fields <b>{totals.fields}</b>
            </span>
          </>
        }
      />
      <Sheet k="Lines" aside={`${shown.length} shown · lamps are the last run: lane, action, chat lane, store change`}>
        <table className="lf-table bt-rows bt-contents">
          <thead>
            <tr>
              <th />
              <th>Line</th>
              <th>Expected</th>
              <th>Store change · fields</th>
              <th>Last reply</th>
            </tr>
          </thead>
          <tbody>
            {shown.slice(0, limit).map((l) => (
              <tr key={l.key} className={open === l.key ? "is-on" : ""} onClick={() => setOpen(open === l.key ? null : l.key)}>
                <td className="bt-lamps">
                  <Lamp state={lamp(l.last?.laneRight)} title="lane" />
                  <Lamp state={lamp(l.last?.actionRight)} title="action" />
                  <Lamp state={lamp(l.last?.chatLaneRight)} title="chat lane" />
                  <Lamp state={lamp(l.last?.writeRight)} title="store change" />
                </td>
                <td className="lf-wrap bt-clip">
                  {l.text}
                  <small>
                    {GROUP_WORD[l.group]}
                    {l.convo ? ` · ${l.convo.title} ${l.convo.turn}/${l.convo.of}` : ""}
                    {l.ts ? ` · ${when(l.ts)}` : ""}
                    {l.flags?.length ? ` · ${l.flags.join(", ")}` : ""}
                    {isToday(l) ? " · today" : ""}
                    {counts.get(l.text) ? ` · ${counts.get(l.text)} comment${counts.get(l.text) === 1 ? "" : "s"}` : ""}
                  </small>
                </td>
                <td className="lf-small">
                  {l.expectedLane ? <span className="lf-chip">{l.expectedLane}</span> : null} {l.expectedChatLane ? <span className="lf-chip is-sea">{l.expectedChatLane}</span> : null}
                  {unlabelled(l) ? <span className="lf-dim">no label yet</span> : null}
                  <div className="lf-wrap">{l.expectedAction}</div>
                </td>
                <td className="lf-small lf-num">
                  {(l.expectWrites ?? []).join(" ; ")}
                  {l.expectFields?.length ? <div>{l.expectFields.join(", ")}</div> : null}
                </td>
                <td className="lf-small lf-wrap bt-clip">
                  {l.last ? (
                    <>
                      <span className={`lf-chip${l.last.laneRight ? " is-sea" : " is-corn"}`}>{l.last.observed}</span> {(l.last.reply ?? "").slice(0, 140)}
                      <small>
                        {l.last.right}/{l.last.runs} runs right
                      </small>
                    </>
                  ) : l.reply ? (
                    <span className="lf-dim">{l.reply.slice(0, 140)}</span>
                  ) : (
                    <span className="lf-dim">never run</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {shown.length > limit ? (
          <p className="lf-small">
            <button type="button" className="bt-link" onClick={() => setLimit(limit + PAGE)}>
              show {Math.min(PAGE, shown.length - limit)} more of {shown.length - limit}
            </button>
          </p>
        ) : null}
      </Sheet>
      {line ? (
        <ContentDetail
          l={line}
          onClose={() => setOpen(null)}
          nav={{ at, of: shown.length, prev: at > 0 ? () => step(-1) : undefined, next: at >= 0 && at < shown.length - 1 ? () => step(1) : undefined }}
          comments={commentsFor(comments, line.text)}
          commentErr={commentErr}
          onComment={(on, text) => {
            const c = newComment(line, on, text, new Date().toISOString())
            return c ? postComment({ comment: c }) : Promise.resolve(false)
          }}
          onUncomment={(id) => void postComment({ uncomment: id })}
        />
      ) : null}
    </LabCols>
  )
}

function Kv({ rows }: { rows: [string, ReactNode][] }) {
  const kept = rows.filter(([, v]) => v !== undefined && v !== null && v !== "" && !(Array.isArray(v) && !v.length))
  if (!kept.length) return null
  return (
    <table className="lf-table bt-kv">
      <tbody>
        {kept.map(([k, v]) => (
          <tr key={k}>
            <th>{k}</th>
            <td className="lf-wrap">{v}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

const list = (v?: string[]) => (v?.length ? v.join(" ; ") : undefined)
const json = (v: unknown) => (v === undefined ? undefined : <pre className="bt-pre">{JSON.stringify(v, null, 2)}</pre>)

interface CommentProps {
  comments: TestComment[]
  commentErr: string | null
  onComment: (on: CommentOn, text: string) => Promise<boolean>
  onUncomment: (id: string) => void
}

interface SheetNav {
  /** Where the line sits in the shown list (-1 when the filter hides it), and the list's length. */
  at: number
  of: number
  prev?: () => void
  next?: () => void
}

function ContentDetail({ l, onClose, nav, ...c }: { l: TestLine; onClose: () => void; nav: SheetNav } & CommentProps) {
  const r = l.last
  return (
    <div className="bt-detail" role="dialog" aria-label="Test line">
      <Sheet
        k="Line"
        aside={
          <span className="bt-nav">
            <button type="button" className="lf-key is-small" aria-label="previous line" title="previous line (left arrow)" disabled={!nav.prev} onClick={nav.prev}>
              &lsaquo;
            </button>
            <span className="lf-small lf-num">{nav.at >= 0 ? `${nav.at + 1} / ${nav.of}` : `– / ${nav.of}`}</span>
            <button type="button" className="lf-key is-small" aria-label="next line" title="next line (right arrow)" disabled={!nav.next} onClick={nav.next}>
              &rsaquo;
            </button>
            <button type="button" className="bt-link" onClick={onClose}>
              close
            </button>
          </span>
        }
      >
        <p className="lf-wrap bt-said">{l.text}</p>
        <Kv
          rows={[
            ["source", `${GROUP_WORD[l.group]} · ${l.file}`],
            ["said", l.ts ? when(l.ts) : undefined],
            ["user", l.user],
            ["chat", l.chat],
            ["conversation", l.convo ? `${l.convo.title} (${l.convo.id}) · turn ${l.convo.turn} of ${l.convo.of}` : undefined],
            ["flags", list(l.flags)],
            ["priority", l.priority ? "yes" : undefined],
          ]}
        />
      </Sheet>
      <Sheet k="Expected" aside={unlabelled(l) ? "no label yet" : undefined}>
        <Kv
          rows={[
            ["lane", l.expectedLane],
            ["chat lane", l.expectedChatLane],
            ["action", l.expectedAction],
            ["store change", list(l.expectWrites)],
            ["fields", list(l.expectFields)],
            ["route", l.expect?.route],
            ["reply has", list(l.expect?.replyHas)],
            ["reply not", list(l.expect?.replyNot)],
            ["status", l.expect?.status],
            ["parts", l.parts?.length ? l.parts.map((p) => `${p.lane ?? "?"} → ${p.room ?? "?"}: ${(p.words ?? []).join(", ")}`).join(" ; ") : undefined],
            ["missed as", l.missedAs],
            ["outcome then", l.outcome],
            ["confidence", l.confidence],
            ["notes", l.notes],
            ["proposed label", l.proposed ? JSON.stringify(l.proposed) : undefined],
          ]}
        />
      </Sheet>
      {l.reply ? (
        <Sheet k="Reply saved with the line" aside={l.replyKind}>
          <pre className="bt-pre">{l.reply}</pre>
        </Sheet>
      ) : null}
      <Sheet k="Last run" aside={r ? `${r.run} · ${r.llm ? "LLM on" : "code only"} · ${r.right}/${r.runs} runs right` : "never run in a scorecard"}>
        {r ? (
          <>
            <p className="lf-small bt-lamps">
              <Lamp state={lamp(r.laneRight)} title="lane" /> lane <Lamp state={lamp(r.actionRight)} title="action" /> action <Lamp state={lamp(r.chatLaneRight)} title="chat lane" /> chat lane{" "}
              <Lamp state={lamp(r.writeRight)} title="store change" /> store change {r.silentDrop ? <span className="lf-error"> · silent drop</span> : null}
            </p>
            <Kv
              rows={[
                ["when", when(r.at)],
                ["observed lane", r.observed],
                ["chat lane", r.chatLane],
                ["route", r.route ? <code>{r.route}</code> : undefined],
                ["status", [r.status, r.kind].filter(Boolean).join(" · ")],
                ["store diff", list(r.diff)],
                ["store checks", r.writeChecks?.length ? r.writeChecks.map((w) => `${w.ok ? "ok" : "miss"} ${w.expect} (got ${w.got})`).join(" ; ") : undefined],
                ["writes", r.writes?.length ? r.writes.map((w) => `${w.kind}: ${w.summary ?? w.raw ?? ""}`).join(" ; ") : undefined],
                ["cards", list(r.cards)],
                ["proposed", r.plan?.length ? r.plan.map((p) => `${p.kind}: ${p.title}`).join(" ; ") : undefined],
                ["invented", list(r.invented)],
                ["fields caught", list(r.fieldsCaught)],
                ["checks", r.checks?.length ? r.checks.map((c) => `${c.ok ? "ok" : "miss"} ${c.name}: want ${c.want}, got ${c.got}`).join(" ; ") : undefined],
                ["judge", r.judge ? `${r.judge.verdict}: ${r.judge.why}${r.judge.missing.length ? ` · missing ${r.judge.missing.join(", ")}` : ""}${r.judge.wrong.length ? ` · wrong ${r.judge.wrong.join(", ")}` : ""}` : undefined],
              ]}
            />
            {r.reply ? <pre className="bt-pre">{r.reply}</pre> : null}
          </>
        ) : (
          <p className="lf-dim lf-small">
            {l.file.startsWith("lib/") ? "Committed: it runs in CI (gate.test.ts, convos.test.ts)." : unlabelled(l) ? "Label it first, then move it into a set." : `Run it: npm run bim:scorecard -- --file data/${l.file}`}
          </p>
        )}
      </Sheet>
      <Sheet k="As stored">{json(l.raw)}</Sheet>
      <Comments key={l.key} {...c} />
    </div>
  )
}

const ON_WORD = Object.fromEntries(COMMENT_ON.map((o) => [o.id, o.label])) as Record<CommentOn, string>

/** The line's comments, oldest first, and a box to add one: pick what it is about, write, add. */
function Comments({ comments, commentErr, onComment, onUncomment }: CommentProps) {
  const [on, setOn] = useState<CommentOn>("general")
  const [text, setText] = useState("")
  const [busy, setBusy] = useState(false)
  async function add() {
    if (!text.trim() || busy) return
    setBusy(true)
    if (await onComment(on, text)) setText("")
    setBusy(false)
  }
  return (
    <Sheet k="Comments" aside={comments.length ? `${comments.length}` : "none yet"}>
      {comments.length ? (
        <ul className="bt-comments">
          {comments.map((c) => (
            <li key={c.id}>
              <p className="lf-small bt-comment-head">
                <span className="lf-chip">{ON_WORD[c.on] ?? c.on}</span> <span className="lf-dim">{when(c.at)}</span>{" "}
                <button type="button" className="bt-link" onClick={() => onUncomment(c.id)}>
                  delete
                </button>
              </p>
              <p className="lf-wrap bt-comment-body">{c.body}</p>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="bt-seg" role="group" aria-label="comment on">
        {COMMENT_ON.map((o) => (
          <button key={o.id} type="button" className={`lf-key is-small${on === o.id ? " is-on" : ""}`} onClick={() => setOn(o.id)}>
            {o.label}
          </button>
        ))}
      </div>
      <textarea
        className="bt-input bt-comment-box"
        aria-label="comment"
        placeholder={`a comment on ${on === "general" ? "this test line" : ON_WORD[on]}`}
        rows={3}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault()
            void add()
          }
        }}
      />
      <div className="lf-row">
        <button type="button" className="lf-key is-small" disabled={!text.trim() || busy} onClick={() => void add()}>
          Add comment
        </button>
        <span className="lf-dim lf-small">cmd+enter adds it · kept in a gitignored file on the hub</span>
      </div>
      {commentErr ? <p className="lf-error lf-small">{commentErr}</p> : null}
    </Sheet>
  )
}
