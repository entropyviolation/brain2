#!/usr/bin/env node
/**
 * scripts/bim-loop.mjs — `npm run bim:loop`: the nightly loop that turns every user's BIM misses into test lines and fixes.
 *
 *   npm run bim:loop                              the night run: health, new lines, the loop set's scorecard, the report
 *   npm run bim:loop -- --since 2026-12-01        lines since that day (default: the first day no finished night
 *                                             covered, so a missed or failed night is pulled again the next night)
 *   npm run bim:loop -- --no-score                skip the scorecard
 *   npm run bim:loop -- --report                  rebuild the report only (after labels were proposed)
 *   npm run bim:loop -- --report --no-check       … without replaying the waiting proposals on today's code
 *   npm run bim:loop -- --confirm all             add every proposed label in the newest drafts file to the loop set
 *   npm run bim:loop -- --confirm 1,3 --drafts 2026-12-05   those numbers, from that day's drafts file
 *                                             (then it scores the loop set and rebuilds the report)
 *   npm run bim:loop -- --confirm-convos 1,2 --drafts 2026-12-05   add those conversation drafts to the conversation set
 *   npm run bim:loop -- --judge                   the night's scorecards also run the judge (a local model)
 *   npm run bim:loop -- --set "code-fix|keep" branch-ready --branch fix/bim-keep-2026-12-05 --result "6/6 right"
 *                                             set a suggestion's status (the fix task and the dashboard use this).
 *                                             branch-ready runs the G10 gate first, on the checked-out fix: the loop
 *                                             set is scored again and compared with the night's card, and again on
 *                                             the test account's vault when that file is here; more invented
 *                                             writes on either and it lands as needs-you (--no-gate skips it)
 *
 * The labels in between are proposed by the nightly Claude Code task (or by hand) into each draft's
 * `proposed`, never into `expectedLane`; only `--confirm` saves one. Everything it writes is under gitignored `data/`:
 * `data/bim-loop/` (state, health turns, reports, `latest.md`) and `data/bim-test-sets/loop.jsonl`.
 * Whole side BIMBY chats (item, operation, document, topic) arrive in the health file and become
 * `side|<bimby>` suggestions. A flag is a hint. They are not scored as BIM chat lanes.
 * See `lib/bim-scorecard/README.md` § The nightly loop.
 */
import { spawnSync } from "node:child_process"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { inventedGates } from "../lib/bim-scorecard/invented-gate.mjs"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
process.chdir(ROOT)
const LOOP = "data/bim-loop"
const STATE = path.join(LOOP, "state.json")
const DRAFTS = "data/bim-test-sets/drafts"
const SET = "data/bim-test-sets/loop.jsonl"
/** The test account (user 3). G10 scores the loop set on this vault as well as on the hub's. */
const TEST_VAULT = "data/users/3/shared-persist.json"

const args = process.argv.slice(2)
const opt = (name) => {
  const i = args.indexOf(name)
  return i === -1 ? "" : args[i + 1] || ""
}
const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
const readJson = (file, fallback) => {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"))
  } catch {
    return fallback
  }
}
const run = (cmd, argv, env = {}, capture = false) => {
  const r = spawnSync(cmd, argv, { stdio: capture ? ["ignore", "pipe", "inherit"] : "inherit", env: { ...process.env, ...env }, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 })
  if (r.status !== 0) console.error(`[bim-loop] ${cmd} ${argv.join(" ")} exited ${r.status}`)
  return r
}
const newestDrafts = () =>
  fs.existsSync(DRAFTS)
    ? fs
        .readdirSync(DRAFTS)
        .filter((f) => f.endsWith("-new-lines.jsonl"))
        .map((f) => path.join(DRAFTS, f))
        .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0] || ""
    : ""

const state = readJson(STATE, {})
const day = localDay()
const twoDaysAgo = localDay(new Date(Date.now() - 2 * 86400000))
const named = opt("--drafts")
const draftsFile = named ? (named.endsWith(".jsonl") ? named : path.join(DRAFTS, `${named}-new-lines.jsonl`)) : state.drafts || newestDrafts()
// Pull every line no finished night has seen. The window moves on only after a run that finished (`open` false);
// a failed night, or a second run the same day, starts from the same day again instead of from today.
const keepWindow = args.includes("--report") || args.includes("--confirm") || state.open || state.lastRunDay === day
const since = opt("--since") || (keepWindow ? state.since : state.lastRunDay) || twoDaysAgo
const health = path.join(LOOP, day, "health.jsonl")

const SUGGESTIONS = path.join(LOOP, "suggestions.json")
const STATUSES = ["open", "queued", "working", "branch-ready", "needs-you", "resolved", "dismissed"]

const CARDS = "data/bim-scorecards"
const GATE_LOG = path.join(LOOP, "gate.jsonl")
/** The newest saved code-only card of the loop set, written at or after `sinceMs`. `account` keeps the test-account pass. */
function newestLoopCard(sinceMs = 0, account = false) {
  if (!fs.existsSync(CARDS)) return ""
  const want = path.basename(SET)
  for (const f of fs.readdirSync(CARDS).filter((f) => f.endsWith("-code.json")).sort().reverse()) {
    const file = path.join(CARDS, f)
    if (fs.statSync(file).mtimeMs < sinceMs) break
    const source = String(readJson(file, {}).source || "")
    if (!source.startsWith(want) || source.includes("test account") !== account) continue
    return file
  }
  return ""
}
/**
 * G10 (docs/GRAPH_INTEGRITY_PLAN.md): score the loop set on the checked-out fix and compare its invented writes with
 * the night's card (`state.baselineCard`, scored on the code before the fix). Logged to data/bim-loop/gate.jsonl.
 * Null when there is nothing to compare.
 */
/** Score the loop set on the test account's vault. Returns the saved card, or "" when there is no vault. */
function scoreTestAccount(acceptLoss = false) {
  if (!fs.existsSync(TEST_VAULT)) {
    console.log("[bim-loop] G10: no test-account vault; that comparison is skipped")
    return ""
  }
  const started = Date.now()
  console.log(`[bim-loop] G10: scoring ${SET} on the test account`)
  const flags = ["--file", SET, "--no-regressions", "--vault", TEST_VAULT, "--pin-vault"]
  if (acceptLoss) flags.push("--accept-loss")
  run("node", ["scripts/bim-scorecard.mjs", ...flags])
  return newestLoopCard(started, true)
}

function gateInvented() {
  const baseline = state.baselineCard
  if (!fs.existsSync(SET) || !baseline || !fs.existsSync(baseline)) {
    console.log("[bim-loop] G10 gate: no loop set or no night card to compare with; not gated")
    return null
  }
  const started = Date.now()
  console.log(`[bim-loop] G10 gate: scoring ${SET} on this checkout`)
  run("node", ["scripts/bim-scorecard.mjs", "--file", SET, "--no-regressions", "--accept-loss"])
  const after = newestLoopCard(started)
  if (!after) {
    console.error("[bim-loop] G10 gate: the scorecard saved no card; not gated")
    return null
  }
  const sides = [{ name: "loop set", before: readJson(baseline, {}), after: readJson(after, {}) }]
  const accountAfter = scoreTestAccount(true)
  if (state.testAccountCard && fs.existsSync(state.testAccountCard) && accountAfter) {
    sides.push({ name: "test account", before: readJson(state.testAccountCard, {}), after: readJson(accountAfter, {}) })
  } else if (accountAfter) console.log("[bim-loop] G10 gate: no earlier test-account card to compare with; that side waits for a night run")
  const gate = inventedGates(sides)
  fs.mkdirSync(LOOP, { recursive: true })
  fs.appendFileSync(GATE_LOG, JSON.stringify({ at: new Date().toISOString(), branch: opt("--branch") || undefined, baseline, after, testAccount: state.testAccountCard || undefined, testAccountAfter: accountAfter || undefined, ...gate }) + "\n")
  console.log(`[bim-loop] G10 gate: ${gate.line}`)
  for (const l of gate.newly.slice(0, 20)) console.log(`  newly invented: ${l}`)
  return gate
}

if (args.includes("--set")) {
  const i = args.indexOf("--set")
  const [id, status] = [args[i + 1], args[i + 2]]
  if (!id || !STATUSES.includes(status)) {
    console.error(`--set <id> <${STATUSES.join("|")}> [--branch name] [--result text]`)
    process.exit(2)
  }
  const list = readJson(SUGGESTIONS, [])
  const s = list.find((x) => x.id === id)
  if (!s) {
    console.error(`no suggestion ${id}`)
    process.exit(1)
  }
  let landed = status
  let result = opt("--result")
  if (status === "branch-ready" && !args.includes("--no-gate")) {
    const gate = gateInvented()
    if (gate && !gate.ok) {
      landed = "needs-you"
      result = `G10 gate: ${gate.line}${result ? ` · ${result}` : ""}`
    }
  }
  Object.assign(s, { status: landed, updatedAt: new Date().toISOString() }, opt("--branch") ? { branch: opt("--branch") } : {}, result ? { result } : {})
  fs.writeFileSync(`${SUGGESTIONS}.tmp`, JSON.stringify(list, null, 1))
  fs.renameSync(`${SUGGESTIONS}.tmp`, SUGGESTIONS)
  console.log(`${id} → ${landed}`)
  process.exit(landed === status ? 0 : 1)
}

const fileStep = (mode, drafts, extra = {}) =>
  run("npx", ["vitest", "run", "lib/bim-scorecard/loop.live.test.ts", "--silent=false", "--dir", "lib/bim-scorecard"], {
    BIM_LOOP: mode,
    BIM_LOOP_DAY: day,
    BIM_LOOP_SINCE: since,
    BIM_LOOP_DRAFTS: drafts,
    BIM_LOOP_HEALTH: fs.existsSync(health) ? health : state.health || "",
    ...extra,
  })

if (args.includes("--confirm")) {
  const pick = opt("--confirm")
  if (!pick) {
    console.error("say which: --confirm all, or --confirm 1,3,4")
    process.exit(2)
  }
  const lines = () => (fs.existsSync(SET) ? fs.readFileSync(SET, "utf8").split("\n").filter((l) => l.trim()).length : 0)
  const had = lines()
  const c = fileStep("confirm", draftsFile, { BIM_LOOP_PICK: pick })
  if (c.status !== 0) process.exit(c.status ?? 1)
  if (lines() > had) {
    console.log(`[bim-loop] scorecard on ${SET} (${lines()} lines)`)
    run("node", ["scripts/bim-scorecard.mjs", "--file", SET, "--no-regressions"])
    process.exit(fileStep("report", draftsFile).status ?? 1)
  }
  process.exit(0)
}
if (args.includes("--confirm-convos")) {
  const pick = opt("--confirm-convos")
  if (!pick) {
    console.error("say which: --confirm-convos all, or --confirm-convos 1,3")
    process.exit(2)
  }
  const c = fileStep("confirm-convos", draftsFile, { BIM_LOOP_PICK: pick })
  if (c.status !== 0) process.exit(c.status ?? 1)
  run("node", ["scripts/bim-scorecard.mjs", "--convos"])
  process.exit(fileStep("report", draftsFile).status ?? 1)
}
/**
 * The waiting proposals (proposed, not a skip, not confirmed) as a line set, replayed on today's code
 * (code only) before the report. A line from days ago may already be fixed: the report's "now" column says which
 * still miss, so a fix branch is named only for those. The set and its card stay under `data/`.
 * A line does not need a flag. A miss is often unmarked.
 */
const checkFile = (drafts) => path.join(LOOP, day, "proposed-check.jsonl")
function checkProposals(drafts) {
  if (args.includes("--no-check") || !drafts || !fs.existsSync(drafts)) return ""
  const rows = []
  for (const l of fs.readFileSync(drafts, "utf8").split("\n")) {
    if (!l.trim()) continue
    let d
    try {
      d = JSON.parse(l)
    } catch {
      continue
    }
    const p = d.proposed
    if (d.bimby || d.confirmedAt || !p || p.skip || !p.expectedLane || !p.expectedAction) continue
    const writes = Array.isArray(p.expectWrites) ? p.expectWrites : typeof p.expectWrites === "string" && p.expectWrites.trim() ? [p.expectWrites] : []
    rows.push({ text: d.text, ts: d.ts, source: d.source, expectedLane: p.expectedLane, expectedAction: p.expectedAction, ...(p.expectedChatLane ? { expectedChatLane: p.expectedChatLane } : {}), ...(writes.length ? { expectWrites: writes } : {}), labelConfidence: 0.5, user: d.user, missedAs: (d.flags ?? []).join(",") || "new" })
  }
  if (!rows.length) return ""
  const file = checkFile(drafts)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, rows.map((r) => JSON.stringify(r)).join("\n") + "\n")
  console.log(`[bim-loop] replaying ${rows.length} waiting proposals on today's code → ${file}`)
  // A draft set changes every night (new lines, changed labels), so it holds no floor: --accept-loss keeps this
  // file's own floor from failing the run. The real sets keep theirs.
  run("node", ["scripts/bim-scorecard.mjs", "--file", file, "--no-regressions", "--accept-loss"])
  return file
}
if (args.includes("--report")) process.exit(fileStep("report", draftsFile, { BIM_LOOP_CHECK: checkProposals(draftsFile) }).status ?? 1)

// The night run.
fs.mkdirSync(path.dirname(health), { recursive: true })
console.log(`[bim-loop] ${day} · lines since ${since}`)
const h = run("node", ["scripts/bim-health.mjs", "--json"], {}, true)
fs.writeFileSync(health, h.stdout || "")
console.log(`[bim-loop] health: ${(h.stdout || "").split("\n").filter(Boolean).length} flagged turns → ${health}`)

const before = newestDrafts()
const beforeAt = before ? fs.statSync(before).mtimeMs : 0
run("node", ["scripts/bim-new-lines.mjs", "--since", since])
const drafts = newestDrafts()
if (!drafts || (drafts === before && fs.statSync(drafts).mtimeMs === beforeAt)) {
  console.error("[bim-loop] new-lines wrote no drafts file")
  process.exit(1)
}

const setSize = fs.existsSync(SET) ? fs.readFileSync(SET, "utf8").split("\n").filter((l) => l.trim()).length : 0
if (setSize && !args.includes("--no-score")) {
  console.log(`[bim-loop] scorecard on ${SET} (${setSize} lines)`)
  const scoredAt = Date.now()
  run("node", ["scripts/bim-scorecard.mjs", "--file", SET, "--no-regressions", ...(args.includes("--judge") ? ["--judge"] : [])])
  // G10: tonight's card on the code before any fix is what a fix branch is gated against.
  state.baselineCard = newestLoopCard(scoredAt) || state.baselineCard
  const accountCard = scoreTestAccount()
  if (accountCard) state.testAccountCard = accountCard
}
// Conversations, turn by turn (`data/bim-test-sets/convos/`, else the committed fixture).
if (!args.includes("--no-score")) {
  console.log("[bim-loop] conversation scorecard")
  run("node", ["scripts/bim-scorecard.mjs", "--convos", ...(args.includes("--judge") ? ["--judge"] : [])])
}

// The lane shadow check (R1) on the loop set itself, so the rule ladder below has a claim chain for every scored line
// (shadowed: fix the order; unclaimed: fix the lane's reading). A failure here does not fail the night.
if (setSize && !args.includes("--no-score")) {
  console.log(`[bim-loop] lane shadow check on ${SET}`)
  run("node", ["scripts/bim-shadow.mjs"], { BIM_SHADOW_FILE: SET })
}

const r = fileStep("report", drafts, { BIM_LOOP_CHECK: checkProposals(drafts) })
// The rule ladder's door (R2, docs/RULE_LADDER_PLAN.md): rules climb or fall on tonight's evidence. A failure here
// does not fail the night.
console.log("[bim-loop] rule ladder")
run("node", ["scripts/rule-ladder.mjs"])
fs.writeFileSync(STATE, JSON.stringify({ lastRunDay: day, lastRunAt: new Date().toISOString(), since, open: r.status !== 0, drafts, health, ...(state.baselineCard ? { baselineCard: state.baselineCard } : {}), ...(state.testAccountCard ? { testAccountCard: state.testAccountCard } : {}) }, null, 1))
console.log(`[bim-loop] done · drafts ${drafts} · report ${path.join(LOOP, "latest.md")}`)
process.exit(r.status ?? 1)
