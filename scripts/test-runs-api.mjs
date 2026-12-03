/**
 * scripts/test-runs-api.mjs — Every stored test run, in one shape, for the Tests page (`/lab/tests`)
 *
 * Read only, owner only. It reads what is already kept and maps it into the TestRun shape of
 * `lib/test-runs/types.ts`:
 *
 * - `data/bim-flow-runs/*.jsonl` (the disk archive, `lib/bim-flow/archive.ts`):
 *   kind `test-run` as written (Agent bench, Swarm vote and bench, Critic gold, Idea swarm, vitest files);
 *   kind `test-result` (BIM flow bench) as one run per result, a case per check and per input line;
 *   kind `trace` as one run per agent per day, a case per Trace, a neuron per event.
 * - `data/bim-scorecards/*.json` (`npm run bim:scorecard`): a case per row, the row's neurons kept.
 * - `data/bim-flow-runs/*.json` and `data/bim-log-export/*.json` (older model evals): a case per line where the file
 *   kept one.
 * - the archive's `flow-run` (a case per message), `model-call` (one run per model per day, the exact prompt and
 *   reply per case) and `critic-verdict` / `suggestion-verdict` / `route-verdict` (what the person did: the
 *   real-world test).
 * - `data/bim-log-export/flow-runs-summary.jsonl`: flow tests and runs the browser kept from 2026-10-30 on.
 *
 * Each file is parsed once and kept until its size or
 * time changes. `GET /api/test-runs` lists every run without its cases; `?id=` returns one run whole; `?q=` finds every
 * stored case whose wording, answer or expectation holds the words (`exact=1`: the wording itself), newest first.
 */
import fs from "node:fs"
import path from "node:path"

const DATA_CUT = 4000
const cut = (v) => {
  if (v === undefined || v === null || v === "") return undefined
  let s
  if (typeof v === "string") s = v
  else {
    try {
      s = JSON.stringify(v)
    } catch {
      s = String(v)
    }
  }
  return s.length > DATA_CUT ? `${s.slice(0, DATA_CUT)}…[+${s.length - DATA_CUT}]` : s
}
const slug = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "x"
const uniq = (xs) => [...new Set(xs.filter(Boolean))]

export function headOf(run) {
  const { cases, ...rest } = run
  let pass = 0
  let fail = 0
  let neurons = 0
  for (const c of cases) {
    if (c.status === "pass") pass++
    else if (c.status === "fail" || c.status === "error") fail++
    neurons += c.neurons?.length ?? 0
  }
  return { ...rest, n: cases.length, pass, fail, other: cases.length - pass - fail, neurons }
}

// ── Mappers for older records ────────────────────────────────────────────────

/** A BIM flow bench result (`lib/bim-flow/tests.ts` `TestResult`). */
export function fromFlowResult(r) {
  const models = uniq([r.model, ...Object.values(r.models ?? {}).filter((x) => typeof x === "string")])
  const cases = []
  for (const [i, c] of (r.checks ?? []).entries()) {
    cases.push({ id: `check:${slug(c.label)}`, input: c.label, expected: "holds", got: c.ok ? "holds" : "does not hold", status: c.ok ? "pass" : "fail", tags: ["check"], neurons: [], note: i === 0 && r.output?.error ? r.output.error : undefined })
  }
  for (const [i, run] of (r.output?.runs ?? []).entries()) {
    let t = 0
    const neurons = (run.steps ?? []).map((s, j) => {
      const n = { id: `l${i}.s${j}`, kind: s.kind || "node", actor: s.label || s.nodeId, t0: t, t1: t + (s.ms || 0), status: s.error ? "error" : "ok", note: s.error || (s.port ? `→ ${s.port}` : undefined), data: cut({ prompt: s.prompt, output: s.output }) }
      t += s.ms || 0
      return n
    })
    const last = run.steps?.[run.steps.length - 1]
    cases.push({ id: `line:${slug(run.input)}`, input: run.input, got: cut(last?.output, 400), status: r.output?.runs?.length === 1 && !r.checks?.length ? r.status : "review", ms: t, models, tags: ["line"], neurons })
  }
  for (const [i, a] of (r.output?.answers ?? []).entries()) {
    cases.push({ id: `answer:${i}`, input: r.inputLabel, got: a.text, status: r.checks?.length ? "review" : r.status, note: `confidence ${a.confidence}`, tags: ["answer"], neurons: [{ id: `a${i}`, kind: "model-reply", actor: "answer", t0: 0, t1: r.ms, status: "ok", data: cut({ evidence: a.evidence, used: a.used, facts: a.facts, draft: a.draft }) }] })
  }
  if (!cases.length) cases.push({ id: "result", input: r.inputLabel, got: cut(r.output, 400), status: r.status, ms: r.ms, neurons: (r.output?.trace ?? []).map((line, j) => ({ id: `t${j}`, kind: "node", actor: String(line).slice(0, 40), t0: 0, t1: 0, status: "ok", data: cut(line) })) })
  return {
    v: 1,
    id: `flow-bench-${r.id}`,
    source: "flow-bench",
    set: `flow-bench:${r.testId}`,
    title: r.name,
    agent: r.flowId ? `bim-flow:${r.flowId}` : undefined,
    variant: r.label || r.model,
    at: r.at,
    ms: r.ms,
    models,
    tags: uniq([r.flowId, r.inputLabel, r.status]),
    origin: "lab",
    link: "/lab/bim-flow",
    summary: { status: r.status, blocks: r.output?.blocks?.length ?? 0, proposals: r.output?.proposals?.length ?? 0 },
    cases,
  }
}

function traceCase(tr) {
  const ms = Math.max(0, Date.parse(tr.run.end) - Date.parse(tr.run.start)) || 0
  return {
    id: tr.run.id,
    input: tr.run.input,
    got: tr.result?.text ?? (tr.result?.wrote?.length ? `wrote ${tr.result.wrote.join(", ")}` : undefined),
    status: tr.stop === "error" ? "error" : "review",
    ms,
    models: Object.keys(tr.cost?.models ?? {}),
    tags: uniq([tr.stop, ...(tr.result?.wrote ?? [])]),
    note: `${tr.stop} · ${tr.cost?.calls ?? 0} model calls · ${tr.run.start.slice(11, 19)}`,
    neurons: (tr.events ?? []).map((e) => ({ id: e.id, parent: e.parent, kind: e.kind, actor: e.actor, agent: e.agent, t0: e.t0, t1: e.t1, status: e.status, note: e.note, model: e.model, data: cut(e.data) })),
  }
}

/** Traces of one agent on one day as one run. */
export function fromTraces(blueprint, origin, day, traces) {
  const cases = traces.map(traceCase)
  return {
    v: 1,
    id: `trace-${blueprint}-${origin}-${day}`,
    source: "trace",
    set: `trace:${blueprint}:${origin}`,
    title: `${blueprint} Traces (${origin})`,
    agent: blueprint,
    variant: `${traces.length} runs`,
    at: traces[0]?.run.start ?? `${day}T00:00:00.000Z`,
    ms: cases.reduce((a, c) => a + (c.ms || 0), 0),
    models: uniq(cases.flatMap((c) => c.models)),
    tags: [origin],
    origin: origin === "app" ? "app" : "lab",
    cases,
  }
}

/** A BIM chat scorecard (`lib/bim-scorecard/card.ts` `SavedCard`). */
export function fromScorecard(card, file) {
  const set = card.file ? path.basename(card.file) : card.source
  return {
    v: 1,
    id: `bim-scorecard-${file}`,
    source: "bim-scorecard",
    set: `bim-scorecard:${card.variant}:${set}`,
    title: `BIM chat · ${set}`,
    agent: "bim-chat",
    variant: card.variant,
    at: card.at,
    ms: card.runMs,
    models: uniq((card.rows ?? []).flatMap((r) => (r.neurons ?? []).map((n) => n.model))),
    tags: uniq([card.llm ? "llm" : "code only"]),
    origin: "cli",
    link: "/lab/bim-tests",
    summary: { lane: card.totals?.lane, action: card.totals?.action, clean: card.totals?.clean, skipped: card.skipped },
    cases: (card.rows ?? []).map((r) => ({
      id: r.id,
      input: r.text,
      expected: r.expectedAction ? `${r.expected} · ${r.expectedAction}` : r.expected,
      got: `${r.observed}${r.route ? ` (${r.route})` : ""}${r.reply ? ` · ${r.reply}` : ""}`,
      status: r.laneRight ? "pass" : "fail",
      ms: r.ms,
      tags: uniq([r.expected, r.kind, r.actionRight ? undefined : "action wrong", r.invented?.length ? "invented write" : undefined]),
      note: [r.actionRight ? null : "action wrong", r.invented?.length ? `invented: ${r.invented.join(", ")}` : null].filter(Boolean).join(" · ") || undefined,
      neurons: r.neurons ?? [],
    })),
  }
}

/** Older model-eval files kept beside the archive. A case per line where the file kept one. */
export function fromEvalFile(name, d, at) {
  const out = []
  if (Array.isArray(d) && d.some((r) => r?.date && ("read" in r || "skipped" in r))) out.push(fromMoodBench(name, d, at))
  else if (Array.isArray(d?.detail) && d.score) {
    for (const variant of Object.keys(d.score)) {
      out.push({
        v: 1,
        id: `model-eval-${slug(name)}-${variant}`,
        source: "model-eval",
        set: `model-eval:${slug(name)}:${variant}`,
        title: `${name.replace(/\.json$/, "")} · ${variant}`,
        variant,
        at,
        models: uniq([d.model]),
        tags: ["texts"],
        origin: "cli",
        summary: { right: d.score[variant].right, unknown: d.score[variant].unknown, n: d.score[variant].n },
        cases: d.detail.map((row, i) => {
          const got = row.got?.[variant]
          return { id: `${i}:${slug(row.text)}`, input: row.text, expected: row.truth, got, status: got === "unknown" ? "decline" : got === row.truth ? "pass" : "fail", tags: [], neurons: Object.entries(row.got ?? {}).map(([k, v], j) => ({ id: `g${j}`, kind: "decision", actor: k, t0: 0, t1: 0, status: k === variant ? "ok" : "pass", data: cut(v) })) }
        }),
      })
    }
  } else if (d?.real && typeof d.real === "object") {
    const cases = []
    const summary = {}
    for (const [gate, g] of Object.entries(d.real)) {
      if (!g || typeof g !== "object") continue
      summary[gate] = `${g.right}/${g.of}`
      for (const [i, m] of (g.misses ?? []).entries()) {
        const mm = /^(.*?) → (.*?): (.*)$/.exec(m)
        cases.push({ id: `${gate}:${i}`, input: mm ? mm[3] : m, expected: mm?.[1], got: mm?.[2], status: "fail", tags: [gate], note: `gate ${gate} (the file kept misses only)`, neurons: [] })
      }
    }
    out.push({ v: 1, id: `model-eval-${slug(name)}`, source: "model-eval", set: `model-eval:${slug(name.replace(/-\d{4}-\d{2}-\d{2}.*$/, ""))}`, title: `${name.replace(/\.json$/, "")} (misses only)`, at: d.at ?? at, ms: d.ms, models: uniq([d.model, d.gates]), tags: ["gates"], origin: "cli", summary, cases })
  }
  return out
}


/** A BIM flow run (kind `flow-run`, or `bimflow-runs-v1` in the export): a case per message, a neuron per node. */
export function fromFlowRun(r, id) {
  const run = r.run ?? r
  const msgs = run.messages ?? []
  const models = uniq([r.model ?? run.model])
  return {
    v: 1,
    id: `flow-run-${id}`,
    source: "flow-run",
    set: `flow-run:${r.flowId}`,
    title: `Flow run · ${r.flowName ?? r.flowId}`,
    agent: r.flowId ? `bim-flow:${r.flowId}` : undefined,
    variant: typeof r.input === "string" ? r.input : r.source ?? r.origin,
    at: run.startedAt ?? r.ts ?? r.at,
    ms: run.ms ?? r.ms,
    models,
    tags: uniq([r.origin, r.flowId]),
    origin: "lab",
    link: "/lab/bim-flow",
    cases: msgs.map((m, i) => {
      let t = 0
      const neurons = (m.steps ?? []).map((st, j) => {
        const n = { id: `m${i}.s${j}`, kind: st.kind || "node", actor: st.label || st.nodeId, t0: t, t1: t + (st.ms || 0), status: st.error ? "error" : "ok", note: st.error || (st.port ? `→ ${st.port}` : undefined), data: cut({ prompt: st.prompt, output: st.output }) }
        t += st.ms || 0
        return n
      })
      const last = m.steps?.[m.steps.length - 1]
      return { id: m.message?.id ?? String(i), input: m.message?.text ?? "", got: cut(last?.output, 400), status: "review", ms: t, models, tags: [], neurons }
    }),
  }
}

/** Every archived model call of one day and model as one run: a case per call, the exact prompt kept. */
export function fromModelCalls(day, model, calls) {
  const cases = calls.map((c, i) => ({
    id: `${day}:${i}`,
    input: c.user ?? "",
    got: cut(c.output, 1200),
    status: c.error ? "error" : "review",
    ms: c.ms,
    models: [model],
    tags: uniq([c.task ? String(c.task).slice(0, 40) : undefined]),
    note: (c.system ?? c.task ?? "").slice(0, 160),
    neurons: [
      { id: `c${i}.sys`, kind: "prompt", actor: "system", t0: 0, t1: 0, status: "ok", data: cut(c.system ?? c.task) },
      { id: `c${i}.user`, kind: "prompt", actor: "user", t0: 0, t1: 0, status: "ok", data: cut(c.user) },
      ...(c.loadMs ? [{ id: `c${i}.load`, kind: "wake", actor: "load", t0: 0, t1: c.loadMs, status: "ok", model }] : []),
      { id: `c${i}.out`, kind: "model-reply", actor: "reply", t0: 0, t1: c.ms ?? 0, status: c.error ? "error" : "ok", model, note: c.error, data: cut(c.output) },
    ],
  }))
  return { v: 1, id: `model-call-${day}-${slug(model)}`, source: "model-call", set: `model-call:${model}`, title: `Model calls · ${model}`, variant: `${calls.length} calls`, at: calls[0]?.at ?? `${day}T00:00:00.000Z`, ms: calls.reduce((a, c) => a + (c.ms || 0), 0), models: [model], tags: [], origin: "lab", cases }
}

const VERDICT_STATUS = { accepted: "pass", kept: "pass", right: "pass", yes: "pass", rejected: "fail", dismissed: "fail", wrong: "fail", no: "fail" }

/** What the person did with a critic warning, a suggestion or a route chip: the real-world test. One run per kind per day. */
export function fromVerdicts(kind, day, rows) {
  const label = { "critic-verdict": "Critic warnings", "suggestion-verdict": "Suggestions", "route-verdict": "Route chips" }[kind] ?? kind
  const cases = rows.map((r, i) => {
    const verdict = r.outcome ?? r.verdict ?? r.right ?? "?"
    const input = r.line ?? r.text ?? r.suggestion?.title ?? r.input ?? ""
    const got = r.critique ? (r.critique.findings?.length ? r.critique.findings.map((f) => `${f.kind} at ${f.where}`).join("; ") : `no findings (${r.critique.verdict})`) : r.suggestion ? `${r.suggestion.kind}: ${r.suggestion.title}${r.suggestion.detail ? ` · ${r.suggestion.detail}` : ""}` : r.route ?? r.lane ?? r.got
    return {
      id: r.id ?? r.suggestionId ?? `${day}:${i}`,
      input: String(input),
      expected: "the person keeps it",
      got: got === undefined ? undefined : String(got),
      status: VERDICT_STATUS[String(verdict)] ?? "review",
      tags: uniq([String(verdict), r.host, r.suggestion?.kind, r.suggestion?.source]),
      note: [String(verdict), r.reason].filter(Boolean).join(" · "),
      neurons: [
        ...(r.critique?.hops ?? []).map((h, j) => ({ id: `v${i}.h${j}`, kind: "model-reply", actor: "critic", t0: 0, t1: h.ms, status: h.why ? "pass" : "ok", model: h.model, note: h.why })),
        ...(r.suggestion?.evidence ?? []).map((e, j) => ({ id: `v${i}.e${j}`, kind: "memory-read", actor: "evidence", t0: 0, t1: 0, status: "ok", data: cut(e) })),
        ...(r.suggestion?.why ? [{ id: `v${i}.why`, kind: "decision", actor: "why", t0: 0, t1: 0, status: "ok", data: cut(r.suggestion.why) }] : []),
        ...(r.edits ?? []).map((e, j) => ({ id: `v${i}.x${j}`, kind: "person-verdict", actor: "edit", t0: 0, t1: 0, status: "ok", data: cut(e) })),
        { id: `v${i}.verdict`, kind: "person-verdict", actor: "person", t0: 0, t1: 0, status: "ok", note: String(verdict), data: cut(r.reason) },
      ],
    }
  })
  return { v: 1, id: `verdict-${kind}-${day}`, source: "verdict", set: `verdict:${kind}`, title: `Person verdicts · ${label}`, variant: `${rows.length} verdicts`, at: rows[0]?.at ?? `${day}T00:00:00.000Z`, models: uniq(rows.flatMap((r) => (r.critique?.hops ?? []).map((h) => h.model))), tags: [kind], origin: "app", cases }
}

/** `texts-mood-bench.json`: the model's read of a day's texts beside the mood the person logged. */
export function fromMoodBench(name, rows, at) {
  return {
    v: 1,
    id: `model-eval-${slug(name)}`,
    source: "model-eval",
    set: `model-eval:${slug(name)}`,
    title: name.replace(/\.json$/, ""),
    at,
    models: [],
    tags: ["texts", "mood"],
    origin: "cli",
    cases: rows.map((r) => ({ id: r.date, input: `${r.date} · ${r.sent ?? 0} texts sent`, expected: (r.logged ?? []).join(" / "), got: r.read ?? r.skipped, status: r.skipped ? "skip" : "review", tags: uniq([r.sure]), note: r.sure ? `sure: ${r.sure}` : r.skipped, neurons: [] })),
  }
}

/**
 * vitest runs: one run per `vitest run` and source. Opens the packed tuples the reporter writes
 * (`tests/test-run-reporter.ts`) and folds the per-file runs it wrote before 2026-12-01 15:00 into one.
 */
const suiteSet = (files) => (files.length >= 50 ? "vitest:suite" : `vitest:${files.join(",").slice(0, 240)}`)
const suiteTitle = (files, source) =>
  files.length >= 50 ? (source === "live-test" ? "Live model tests" : "Code tests, whole suite") : files.length === 1 ? files[0] : `${files[0]} +${files.length - 1}`

export function foldVitest(runs) {
  const groups = new Map()
  for (const r of runs) {
    const batch = /^batch (\w+)/.exec(r.variant ?? "")?.[1] ?? r.id
    const k = `${batch}|${r.source}`
    groups.set(k, [...(groups.get(k) ?? []), r])
  }
  const out = []
  for (const [k, rs] of groups) {
    const [batch, source] = k.split("|")
    const files = new Set()
    const cases = []
    for (const r of rs) {
      if (Array.isArray(r.packed)) {
        for (const c of r.cases) {
          cases.push(c)
          for (const t of c.tags ?? []) files.add(t)
        }
        for (const [file, name, st, ms] of r.packed) {
          files.add(file)
          cases.push({ id: `${file} > ${name}`, input: name, expected: "passes", got: st === "p" ? "passed" : "skipped", status: st === "p" ? "pass" : "skip", ms, tags: [file], neurons: [] })
        }
      } else {
        files.add(r.title)
        for (const c of r.cases) cases.push({ ...c, id: `${r.title} > ${c.id}`, tags: [r.title] })
      }
    }
    const names = [...files].sort()
    out.push({
      v: 1,
      id: `vitest-${batch}${source === "live-test" ? "-live" : ""}`,
      source,
      set: suiteSet(names),
      title: suiteTitle(names, source),
      variant: `batch ${batch} · ${names.length} file${names.length === 1 ? "" : "s"}`,
      at: rs[0].at,
      ms: rs.reduce((a, r) => a + (r.ms || 0), 0),
      models: [],
      tags: [source === "live-test" ? "live" : "unit"],
      origin: "vitest",
      cases,
    })
  }
  return out
}

// ── Reading and caching ──────────────────────────────────────────────────────

const cache = new Map()

function cached(file, read) {
  let st
  try {
    st = fs.statSync(file)
  } catch {
    return []
  }
  const key = `${st.size}:${st.mtimeMs}`
  const hit = cache.get(file)
  if (hit && hit.key === key) return hit.runs
  let runs = []
  try {
    runs = read(st)
  } catch {
    runs = []
  }
  cache.set(file, { key, runs })
  return runs
}

const WANTED = /"kind":"(test-run|test-result|trace|flow-run|model-call|critic-verdict|suggestion-verdict|route-verdict)"/

function readArchiveDay(file) {
  const runs = []
  const vitest = []
  const traces = new Map()
  const calls = new Map()
  const verdicts = new Map()
  const day = path.basename(file, ".jsonl")
  const text = fs.readFileSync(file, "utf8")
  for (const line of text.split("\n")) {
    if (!line || !WANTED.test(line.slice(0, 80))) continue
    let row
    try {
      row = JSON.parse(line)
    } catch {
      continue
    }
    const r = row.record
    if (!r) continue
    try {
      if (row.kind === "test-run" && r.v === 1 && Array.isArray(r.cases)) (r.origin === "vitest" ? vitest : runs).push(r)
      else if (row.kind === "test-result") runs.push(fromFlowResult(r))
      else if (row.kind === "flow-run") runs.push(fromFlowRun(r, `${day}-${slug(row.archivedAt)}`))
      else if (row.kind === "model-call") {
        const m = r.model ?? "unknown"
        calls.set(m, [...(calls.get(m) ?? []), { ...r, at: r.at ?? row.archivedAt }])
      } else if (row.kind.endsWith("-verdict")) verdicts.set(row.kind, [...(verdicts.get(row.kind) ?? []), { ...r, at: r.at ?? row.archivedAt }])
      else if (row.kind === "trace" && r.run) {
        const k = `${r.run.blueprint?.id ?? "agent"}|${r.run.origin ?? "app"}`
        traces.set(k, [...(traces.get(k) ?? []), r])
      }
    } catch {}
  }
  runs.push(...foldVitest(vitest))
  for (const [m, cs] of calls) runs.push(fromModelCalls(day, m, cs))
  for (const [k, vs] of verdicts) runs.push(fromVerdicts(k, day, vs))
  for (const [k, ts] of traces) {
    const [bp, origin] = k.split("|")
    runs.push(fromTraces(bp, origin, day, ts))
  }
  return runs
}

/** `data/bim-log-export/flow-runs-summary.jsonl`: flow tests and runs the browser kept before the archive caught them. */
function readExportSummary(file) {
  const runs = []
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    if (!line || !/"kind":"bimflow-(tests|runs|button-runs)-v1"/.test(line.slice(0, 60))) continue
    try {
      const r = JSON.parse(line)
      if (r.kind === "bimflow-tests-v1") runs.push(fromFlowResult({ ...r, output: r.output ?? { answers: [], blocks: [], proposals: [], trace: [] } }))
      else runs.push(fromFlowRun(r, r.id ?? slug(r.ts)))
    } catch {}
  }
  return runs
}

export function loadAllRuns({ archiveDir, scorecardDir, exportDir }) {
  const all = []
  const list = (dir) => {
    try {
      return fs.readdirSync(dir)
    } catch {
      return []
    }
  }
  for (const f of list(archiveDir)) {
    const p = path.join(archiveDir, f)
    if (f.endsWith(".jsonl")) all.push(...cached(p, () => readArchiveDay(p)))
    else if (f.endsWith(".json")) all.push(...cached(p, (st) => fromEvalFile(f, JSON.parse(fs.readFileSync(p, "utf8")), new Date(st.mtimeMs).toISOString())))
  }
  if (exportDir) {
    const p = path.join(exportDir, "flow-runs-summary.jsonl")
    all.unshift(...cached(p, () => readExportSummary(p)))
    for (const f of list(exportDir)) {
      if (!f.endsWith(".json")) continue
      const q = path.join(exportDir, f)
      // Same names as the copies beside the archive: those win, being read later.
      if (!fs.existsSync(path.join(archiveDir, f))) all.push(...cached(q, (st) => fromEvalFile(f, JSON.parse(fs.readFileSync(q, "utf8")), new Date(st.mtimeMs).toISOString())))
    }
  }
  for (const f of list(scorecardDir)) {
    if (!f.endsWith(".json")) continue
    const p = path.join(scorecardDir, f)
    all.push(...cached(p, () => [fromScorecard(JSON.parse(fs.readFileSync(p, "utf8")), f)]))
  }
  // A run kept twice under one id: the later one wins (a swarm line's keys land after its first save).
  const byId = new Map()
  for (const r of all) byId.set(r.id, r)
  return [...byId.values()].sort((a, b) => String(b.at).localeCompare(String(a.at)))
}

export async function handleTestRuns(req, res, { archiveDir, scorecardDir, exportDir, sendJson }) {
  if (req.method !== "GET") {
    sendJson(res, 405, { ok: false, error: "Method not allowed" })
    return true
  }
  const url = new URL(req.url ?? "/", "http://x")
  try {
    const runs = loadAllRuns({ archiveDir, scorecardDir, exportDir })
    const id = url.searchParams.get("id")
    if (id) {
      const run = runs.find((r) => r.id === id)
      if (!run) sendJson(res, 404, { ok: false, error: "No such run" })
      else sendJson(res, 200, { ok: true, run })
      return true
    }
    const q = url.searchParams.get("q")?.trim().toLowerCase()
    if (q) {
      // Every case ever stored whose wording, answer or expectation holds the words: one line's history.
      const exact = url.searchParams.get("exact") === "1"
      const hits = []
      for (const r of runs) {
        for (const c of r.cases) {
          const hay = exact ? c.input.toLowerCase() : `${c.input}\n${c.got ?? ""}\n${c.expected ?? ""}\n${c.note ?? ""}`.toLowerCase()
          if (exact ? hay === q : hay.includes(q)) {
            const { neurons, ...rest } = c
            hits.push({ runId: r.id, source: r.source, set: r.set, title: r.title, variant: r.variant, at: r.at, models: r.models, case: { ...rest, neurons: neurons?.length ?? 0 } })
          }
        }
        if (hits.length >= 400) break
      }
      sendJson(res, 200, { ok: true, hits, capped: hits.length >= 400 })
      return true
    }
    sendJson(res, 200, { ok: true, heads: runs.map(headOf) })
  } catch (err) {
    sendJson(res, 500, { ok: false, error: err instanceof Error ? err.message : "Could not read the runs" })
  }
  return true
}
