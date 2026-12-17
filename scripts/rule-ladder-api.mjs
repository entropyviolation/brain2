/**
 * scripts/rule-ladder-api.mjs — The rule ladder's moves, for the lab page
 *
 * `GET /api/rule-ladder` reads `data/rule-ladder/view.json` (written by `npm run rules:ladder`).
 * `POST /api/rule-ladder` `{ id }` is a person accepting one Survived card (`judgeSurvived`). A model is never
 * accepted from here. Owner only: the file is this Mac's ladder, not another person's.
 */
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { guardBrowserOrigin } from "../lib/ingest/request-origin.mjs"
import { judgeSurvived } from "../lib/rule-ladder/judge.mjs"
import { refuseUnlessOwner, userDataDir } from "./user-scope.mjs"

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..")
const PREFIX = "/api/rule-ladder"

function dir() {
  return path.join(userDataDir(ROOT), "rule-ladder")
}

function sendJson(res, status, body) {
  const json = JSON.stringify(body)
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(json),
    "Cache-Control": "no-store",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type, Accept, X-Brain2-User, X-Brain2-Session",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  })
  res.end(json)
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"))
  } catch {
    return null
  }
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    req.on("data", (c) => chunks.push(c))
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8")
      if (!raw) return resolve({})
      try {
        resolve(JSON.parse(raw))
      } catch {
        reject(new Error("bad json"))
      }
    })
    req.on("error", reject)
  })
}

export async function handleRuleLadderApi(req, res, pathname) {
  const route = String(pathname || "").replace(/\/+$/, "") || "/"
  if (route !== PREFIX) return false
  if (guardBrowserOrigin(req, res)) return true
  if (refuseUnlessOwner(res)) return true
  if (req.method === "OPTIONS") {
    sendJson(res, 204, {})
    return true
  }
  const viewFile = path.join(dir(), "view.json")
  const stateFile = path.join(dir(), "state.json")
  if (req.method === "GET") {
    const view = readJson(viewFile)
    sendJson(res, 200, view ?? { ok: false, note: "No ladder yet. Run npm run rules:ladder." })
    return true
  }
  if (req.method !== "POST") return false
  let body
  try {
    body = await readBody(req)
  } catch {
    sendJson(res, 400, { ok: false, error: "Bad JSON." })
    return true
  }
  const id = typeof body.id === "string" ? body.id : ""
  const state = readJson(stateFile)
  if (!state || !id) {
    sendJson(res, 400, { ok: false, error: "No card to accept." })
    return true
  }
  const judged = judgeSurvived(state, [{ id, by: "person" }], new Date().toISOString())
  if (!judged.moves.length) {
    sendJson(res, 400, { ok: false, error: "That card is not waiting for a person." })
    return true
  }
  fs.mkdirSync(dir(), { recursive: true })
  fs.writeFileSync(stateFile, JSON.stringify(judged.state, null, 1))
  fs.appendFileSync(path.join(dir(), "moves.jsonl"), judged.moves.map((m) => JSON.stringify({ at: judged.state.at, ...m })).join("\n") + "\n")
  const view = readJson(viewFile) ?? { waiting: [], unproven: [], contradicted: [], moves: [], note: "" }
  view.at = judged.state.at
  view.waiting = (view.waiting ?? []).filter((w) => w.id !== id)
  view.moves = [...judged.moves.map((m) => ({ id: m.id, name: m.name, kind: m.kind, from: m.from, to: m.to, why: m.why, by: m.by })), ...(view.moves ?? [])]
  fs.writeFileSync(viewFile, JSON.stringify(view, null, 2))
  sendJson(res, 200, view)
  return true
}
