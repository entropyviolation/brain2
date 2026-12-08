/**
 * scripts/swarm-lab-api.mjs — Swarm experiment datasets for the Swarm lab (`/lab/swarm`)
 *
 * One JSON file per dataset in `data/swarm-lab/` (the account's data folder), in the shape of
 * `lib/swarm-lab/types.ts` `SwarmDataset`. `GET /api/swarm-lab` lists them without samples; `?id=` returns one
 * whole; `POST` with `{ dataset }` writes one (the lab's own runs). `scripts/swarm-lab-run.mts` writes the same files.
 */
import fs from "node:fs"
import path from "node:path"

const SAFE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,100}$/
const heads = new Map() // file → { mtimeMs, size, head }

function headOf(ds) {
  const { samples = [], ...rest } = ds
  return { ...rest, n: samples.length, models: [...new Set(samples.map((s) => s.model))], points: [...new Set(samples.map((s) => s.point))] }
}

export async function handleSwarmLab(req, res, { dir, sendJson, readBody }) {
  const url = new URL(req.url ?? "/", "http://x")
  try {
    if (req.method === "POST") {
      const body = JSON.parse((await readBody(req)) || "{}")
      const ds = body.dataset
      if (!ds || !SAFE.test(String(ds.id ?? "")) || !Array.isArray(ds.samples)) return sendJson(res, 400, { ok: false, error: "Need a dataset with a safe id and samples" }), true
      fs.mkdirSync(dir, { recursive: true })
      fs.writeFileSync(path.join(dir, `${ds.id}.json`), JSON.stringify(ds))
      sendJson(res, 200, { ok: true, id: ds.id })
      return true
    }
    if (req.method !== "GET") return sendJson(res, 405, { ok: false, error: "Method not allowed" }), true
    const id = url.searchParams.get("id")
    if (id) {
      if (!SAFE.test(id)) return sendJson(res, 400, { ok: false, error: "Bad id" }), true
      const file = path.join(dir, `${id}.json`)
      if (!fs.existsSync(file)) return sendJson(res, 404, { ok: false, error: "No such dataset" }), true
      sendJson(res, 200, { ok: true, dataset: JSON.parse(fs.readFileSync(file, "utf8")) })
      return true
    }
    const list = []
    for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
      if (!f.endsWith(".json")) continue
      const file = path.join(dir, f)
      const st = fs.statSync(file)
      const hit = heads.get(file)
      if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) list.push(hit.head)
      else {
        try {
          const head = headOf(JSON.parse(fs.readFileSync(file, "utf8")))
          heads.set(file, { mtimeMs: st.mtimeMs, size: st.size, head })
          list.push(head)
        } catch {}
      }
    }
    list.sort((a, b) => String(b.at).localeCompare(String(a.at)))
    sendJson(res, 200, { ok: true, datasets: list })
  } catch (e) {
    sendJson(res, 500, { ok: false, error: String(e?.message ?? e) })
  }
  return true
}

/**
 * `/api/swarm-lab/ollama/api/chat` and `/api/tags`: a pass-through to any Ollama daemon on this Mac's loopback,
 * named by the `x-swarm-base` header. A rented GPU is an SSH tunnel to a local port, and the browser cannot call
 * it directly (the daemon refuses this page's origin). Loopback only: this is not an open proxy.
 */
const PREFIX = "/api/swarm-lab/ollama"
const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]"])

export async function handleSwarmOllama(req, res, { sendJson, readBody }) {
  try {
    const url = new URL(req.url ?? "/", "http://x")
    const base = new URL(String(req.headers["x-swarm-base"] ?? "http://127.0.0.1:11434"))
    if (base.protocol !== "http:" || !LOOPBACK.has(base.hostname)) return sendJson(res, 400, { ok: false, error: "Only a loopback Ollama (a local port or SSH tunnel)" }), true
    const sub = url.pathname.slice(PREFIX.length)
    if (sub !== "/api/chat" && sub !== "/api/tags") return sendJson(res, 404, { ok: false, error: "No such path" }), true
    const target = `${base.origin}${sub}`
    const up =
      sub === "/api/tags"
        ? await fetch(target, { signal: AbortSignal.timeout(5000) })
        : await fetch(target, { method: "POST", headers: { "Content-Type": "application/json" }, body: await readBody(req) })
    const text = await up.text()
    let parsed
    try {
      parsed = JSON.parse(text)
    } catch {
      parsed = { ok: false, error: text.slice(0, 200) }
    }
    sendJson(res, up.status, parsed)
  } catch (e) {
    sendJson(res, 502, { ok: false, error: `Ollama: ${String(e?.message ?? e).slice(0, 160)}` })
  }
  return true
}
