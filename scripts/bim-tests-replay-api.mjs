/**
 * scripts/bim-tests-replay-api.mjs — What the Test runs lab's resend finder and lane coverage board read
 *
 * Owner only: the transcripts and labelled lines are the person's own words. Both routes hand over raw inputs;
 * the counting is done in the page by `lib/verdict-replay/` and `lib/lane-coverage/`, which are unit tested.
 *
 * `GET /api/bim-test-replay`: the BIM chat transcripts (`data/bim-log-export/*transcript*.txt` whole, and the
 * `bim-chat.jsonl` rows), the stored verdicts (archive kinds `suggestion-verdict` and `route-verdict`, plus the
 * `bimsuggest-verdicts-v1` rows of `bimby-chats.jsonl`) and the ids already kept.
 * `POST /api/bim-test-replay` `{ keep: KeptCase }` appends one case to `data/verdict-replay/kept.jsonl` (gitignored)
 * unless its id is there; `{ unkeep: id }` takes it out.
 *
 * `GET /api/bim-lane-coverage?units=a,b`: every labelled real line (`real-lines.labelled.jsonl` and
 * `data/bim-test-sets/*.jsonl`, wording cut to 160), the test titles in each unit path asked for, and the newest
 * scorecard's per-kind lane counts and rows' `expectedChatLane`.
 */
import fs from "node:fs"
import path from "node:path"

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

export async function handleBimTestReplay(req, res, { root, archiveDir, sendJson, readBody }) {
  const exportDir = path.join(root, "data", "bim-log-export")
  const keptFile = path.join(root, "data", "verdict-replay", "kept.jsonl")
  try {
    if (req.method === "POST") {
      const body = JSON.parse((await readBody(req)) || "{}")
      const kept = readLines(keptFile)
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
        sendJson(res, 400, { ok: false, error: "keep or unkeep is required" })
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
    sendJson(res, 200, {
      ok: true,
      transcripts,
      chatRows,
      suggestionVerdicts,
      routeVerdicts,
      kept,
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
    sendJson(res, 200, { ok: true, labelled, unitTitles, card })
  } catch (err) {
    sendJson(res, 500, {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    })
  }
  return true
}
