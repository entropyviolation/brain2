/**
 * scripts/bim-tests-replay-api.mjs — What the Test runs lab's resend finder and lane coverage board read
 *
 * Owner only: the transcripts and labelled lines are the person's own words. Both routes hand over raw inputs;
 * the counting is done in the page by `lib/verdict-replay/` and `lib/lane-coverage/`, which are unit tested.
 *
 * `GET /api/bim-test-replay`: the hub's synced BIM chats (`<userDataDir>/private/bim-chats.json`, Mac and iPhone,
 * cut to who, when, words, kind, status and your thumbs and comments), the older transcripts (`data/bim-log-export/*transcript*.txt` whole,
 * and the `bim-chat.jsonl` rows), the stored verdicts (archive kinds `suggestion-verdict` and `route-verdict`, plus
 * the `bimsuggest-verdicts-v1` rows of `bimby-chats.jsonl`), the ids already kept and the ids already confirmed.
 * `POST /api/bim-test-replay` `{ keep: KeptCase }` appends one case to `data/verdict-replay/kept.jsonl` (gitignored)
 * unless its id is there; `{ unkeep: id }` takes it out. `{ confirm: RegressionLine }` writes that test line to
 * `data/bim-test-sets/regressions.jsonl` (gitignored; one per `caseId`, a second confirm replaces the first), which
 * every scorecard run adds to its lines; `{ unconfirm: caseId }` takes it out.
 *
 * `GET /api/bim-lane-coverage?units=a,b`: every labelled real line (`real-lines.labelled.jsonl` and
 * `data/bim-test-sets/*.jsonl`, wording cut to 160), the test titles in each unit path asked for, and the newest
 * scorecard's per-kind lane counts and rows' `expectedChatLane`.
 */
import fs from "node:fs"
import path from "node:path"
import { bimChatsFile } from "./bim-chats-api.mjs"

const readLines = (file) =>
  fs.existsSync(file)
    ? fs
        .readFileSync(file, "utf8")
        .split("\n")
        .filter((l) => l.trim())
        .flatMap((l) => {
          try {
            return [JSON.parse(l)]
          } catch {
            return []
          }
        })
    : []
const listDir = (dir, test) => (fs.existsSync(dir) ? fs.readdirSync(dir).filter(test).sort() : [])

const writeLines = (file, rows) => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, rows.map((r) => JSON.stringify(r) + "\n").join(""))
}

/** The synced chats, cut to what the resend finder reads: no evidence, traces or ids beyond the chat's. */
function syncedChats(file) {
  if (!fs.existsSync(file)) return null
  const store = JSON.parse(fs.readFileSync(file, "utf8"))
  const convos = {}
  for (const [id, c] of Object.entries(store.convos ?? {})) {
    const lines = {}
    for (const [lid, l] of Object.entries(c.lines ?? {})) lines[lid] = { at: l.at, who: l.who, text: l.text, kind: l.kind, status: l.status, ...(l.feedback ? { feedback: l.feedback } : {}) }
    convos[id] = { id, title: c.title, lines }
  }
  return { convos }
}

export async function handleBimTestReplay(req, res, { root, archiveDir, sendJson, readBody }) {
  const exportDir = path.join(root, "data", "bim-log-export")
  const keptFile = path.join(root, "data", "verdict-replay", "kept.jsonl")
  const regressionsFile = path.join(root, "data", "bim-test-sets", "regressions.jsonl")
  const confirmedIds = () =>
    readLines(regressionsFile)
      .map((r) => r.caseId)
      .filter(Boolean)
  try {
    if (req.method === "POST") {
      const body = JSON.parse((await readBody(req)) || "{}")
      const kept = readLines(keptFile)
      if (body.confirm?.caseId && typeof body.confirm.text === "string" && typeof body.confirm.expectedLane === "string") {
        writeLines(regressionsFile, [...readLines(regressionsFile).filter((r) => r.caseId !== body.confirm.caseId), body.confirm])
        sendJson(res, 200, { ok: true, confirmed: confirmedIds() })
        return true
      }
      if (typeof body.unconfirm === "string") {
        writeLines(
          regressionsFile,
          readLines(regressionsFile).filter((r) => r.caseId !== body.unconfirm),
        )
        sendJson(res, 200, { ok: true, confirmed: confirmedIds() })
        return true
      }
      if (body.keep?.case?.id) {
        if (!kept.some((k) => k.case?.id === body.keep.case.id)) {
          fs.mkdirSync(path.dirname(keptFile), { recursive: true })
          fs.appendFileSync(keptFile, JSON.stringify(body.keep) + "\n")
        }
      } else if (typeof body.unkeep === "string") {
        fs.writeFileSync(
          keptFile,
          kept
            .filter((k) => k.case?.id !== body.unkeep)
            .map((k) => JSON.stringify(k) + "\n")
            .join(""),
        )
      } else {
        sendJson(res, 400, { ok: false, error: "keep, unkeep, confirm or unconfirm is required" })
        return true
      }
      sendJson(res, 200, {
        ok: true,
        kept: readLines(keptFile)
          .map((k) => k.case?.id)
          .filter(Boolean),
      })
      return true
    }
    if (req.method !== "GET") {
      sendJson(res, 405, { ok: false, error: "Method not allowed" })
      return true
    }
    const transcripts = listDir(exportDir, (f) => /transcript.*\.txt$/.test(f)).map((file) => ({
      file,
      text: fs.readFileSync(path.join(exportDir, file), "utf8"),
    }))
    const chatRows = readLines(path.join(exportDir, "bim-chat.jsonl")).map((r) => ({
      ts: r.ts,
      role: r.role,
      text: r.text,
      kind: r.kind,
      status: r.status,
    }))
    const suggestionVerdicts = []
    const routeVerdicts = []
    for (const file of listDir(archiveDir, (f) => f.endsWith(".jsonl"))) {
      for (const line of fs.readFileSync(path.join(archiveDir, file), "utf8").split("\n")) {
        if (!line.includes('"suggestion-verdict"') && !line.includes('"route-verdict"')) continue
        try {
          const row = JSON.parse(line)
          if (row.kind === "suggestion-verdict" && row.record) suggestionVerdicts.push(row.record)
          if (row.kind === "route-verdict" && row.record) routeVerdicts.push(row.record)
        } catch {}
      }
    }
    const chats = path.join(exportDir, "bimby-chats.jsonl")
    if (fs.existsSync(chats)) {
      for (const line of fs.readFileSync(chats, "utf8").split("\n")) {
        if (!line.includes('"bimsuggest-verdicts-v1"')) continue
        try {
          const { store, path: _p, ts: _t, ...v } = JSON.parse(line)
          if (store === "bimsuggest-verdicts-v1" && v.suggestionId) suggestionVerdicts.push(v)
        } catch {}
      }
    }
    const kept = readLines(keptFile)
      .map((k) => k.case?.id)
      .filter(Boolean)
    let synced = null
    try {
      synced = syncedChats(bimChatsFile())
    } catch {}
    sendJson(res, 200, {
      ok: true,
      synced,
      transcripts,
      chatRows,
      suggestionVerdicts,
      routeVerdicts,
      kept,
      confirmed: confirmedIds(),
    })
  } catch (err) {
    sendJson(res, 500, {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    })
  }
  return true
}

const TITLE = /^\s*(?:it|test)(?:\.(?:each\([^)]*\)|skip|only|todo|concurrent))?\(\s*(["'`])((?:\\.|(?!\1).)*)\1/gm
const SAFE_UNIT = /^(lib|components|app|scripts|tests)\/[\w./-]+$/

function testFiles(abs) {
  if (!fs.existsSync(abs)) return []
  if (fs.statSync(abs).isFile()) return /\.test\.tsx?$/.test(abs) ? [abs] : []
  return fs.readdirSync(abs, { withFileTypes: true }).flatMap((d) => (d.name === "node_modules" ? [] : testFiles(path.join(abs, d.name))))
}

export function handleBimLaneCoverage(req, res, { root, scorecardDir, testSetsDir, sendJson }) {
  if (req.method !== "GET") {
    sendJson(res, 405, { ok: false, error: "Method not allowed" })
    return true
  }
  try {
    const url = new URL(req.url ?? "/", "http://x")
    const units = (url.searchParams.get("units") ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter((s) => SAFE_UNIT.test(s) && !s.includes(".."))
    const unitTitles = {}
    for (const u of units) {
      for (const abs of testFiles(path.join(root, u))) {
        const rel = path.relative(root, abs)
        if (unitTitles[rel]) continue
        unitTitles[rel] = [...fs.readFileSync(abs, "utf8").matchAll(TITLE)].map((m) => m[2])
      }
    }
    const pick = (r, set) => ({
      text: String(r.text ?? "").slice(0, 160),
      expectedLane: r.expectedLane,
      ...(r.expectedChatLane ? { expectedChatLane: r.expectedChatLane } : {}),
      set,
    })
    const labelled = [
      ...readLines(path.join(root, "data", "bim-log-export", "real-lines.labelled.jsonl")).map((r) => pick(r, "real-lines.labelled.jsonl")),
      ...listDir(testSetsDir, (f) => f.endsWith(".jsonl")).flatMap((f) => readLines(path.join(testSetsDir, f)).map((r) => pick(r, f))),
    ].filter((r) => typeof r.expectedLane === "string")
    const newest = listDir(scorecardDir, (f) => f.endsWith(".json")).reverse()[0]
    let card = null
    if (newest) {
      const c = JSON.parse(fs.readFileSync(path.join(scorecardDir, newest), "utf8"))
      card = {
        file: newest,
        at: c.at,
        variant: c.variant,
        llm: c.llm,
        n: c.n,
        byLane: c.byLane ?? {},
        rows: (c.rows ?? []).map((r) => ({
          ...(r.expectedChatLane ? { expectedChatLane: r.expectedChatLane } : {}),
          laneRight: !!r.laneRight,
        })),
      }
    }
    // The area map the nightly loop writes (`lib/bim-scorecard/coverage.ts`): tests against use, per area and user.
    let areas = null
    const areasFile = path.join(root, "data", "bim-loop", "coverage.json")
    try {
      if (fs.existsSync(areasFile)) areas = JSON.parse(fs.readFileSync(areasFile, "utf8"))
    } catch {}
    sendJson(res, 200, { ok: true, labelled, unitTitles, card, areas })
  } catch (err) {
    sendJson(res, 500, {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    })
  }
  return true
}

const COMMENT_ON = new Set(["line", "expected", "reply", "stored", "general"])

/**
 * `GET /api/bim-test-comments`: every comment left on a test line, from `data/bim-test-comments/comments.jsonl`
 * (gitignored). `POST { comment }` appends one (`lib/bim-scorecard/comments.ts` makes it); `POST { uncomment: id }`
 * takes one out. Each answer is the whole list. Owner only: comments sit beside the person's own lines.
 */
export async function handleBimTestComments(req, res, { root, sendJson, readBody }) {
  const file = path.join(root, "data", "bim-test-comments", "comments.jsonl")
  try {
    if (req.method === "POST") {
      const body = JSON.parse((await readBody(req)) || "{}")
      const c = body.comment
      if (c && typeof c.id === "string" && typeof c.line === "string" && c.line && typeof c.body === "string" && c.body.trim() && COMMENT_ON.has(c.on) && typeof c.at === "string") {
        const row = { id: c.id, line: c.line, file: String(c.file ?? ""), on: c.on, body: c.body.trim().slice(0, 4000), at: c.at }
        writeLines(file, [...readLines(file).filter((r) => r.id !== row.id), row])
      } else if (typeof body.uncomment === "string") {
        writeLines(
          file,
          readLines(file).filter((r) => r.id !== body.uncomment),
        )
      } else {
        sendJson(res, 400, { ok: false, error: "a comment or uncomment is required" })
        return true
      }
    } else if (req.method !== "GET") {
      sendJson(res, 405, { ok: false, error: "Method not allowed" })
      return true
    }
    sendJson(res, 200, { ok: true, comments: readLines(file) })
  } catch (err) {
    sendJson(res, 500, { ok: false, error: err instanceof Error ? err.message : String(err) })
  }
  return true
}
