/**
 * Contract for the one `/api` route table (`scripts/api/router.mjs`):
 * the rows are well formed and do not overlap, the dev and prod shells both
 * mount the table and nothing else, the owner gate matches the rows, and every
 * `/api/` path the client calls has a row.
 */
import fs from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { API_ROUTES, createWindowApi, routesOn } from "./router.mjs"
import { PERSIST_ROUTES } from "../persist-api.mjs"
import { routeMatches, routesFor } from "./route-match.mjs"
import { OWNER_ONLY_API, PUBLIC_API } from "../user-scope.mjs"

const ROOT = path.resolve(__dirname, "..", "..")
const AUTHS = new Set(["public", "user", "owner", "vault"])
const SURFACES = new Set(["window", "hub"])

/** `/api/` paths the client uses that are not ours: the phone hub's own door, and Ollama's upstream API under `/api/ollama`. */
const NOT_WINDOW = new Set(["/api/scan", "/api/nfc/tags", "/api/chat", "/api/embed", "/api/tags", "/api/flight"])

function read(rel: string) {
  return fs.readFileSync(path.join(ROOT, rel), "utf8")
}

function walk(dir: string, out: string[] = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name.startsWith(".")) continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walk(full, out)
    else if (/\.(ts|tsx|mjs|js)$/.test(entry.name) && !/\.test\./.test(entry.name)) out.push(full)
  }
  return out
}

function clientApiPaths() {
  const found = new Map<string, string>()
  for (const dir of ["app", "components", "lib", "hooks"]) {
    const abs = path.join(ROOT, dir)
    if (!fs.existsSync(abs)) continue
    for (const file of walk(abs)) {
      for (const m of fs.readFileSync(file, "utf8").matchAll(/["'`](\/api\/[A-Za-z0-9_/-]+)/g)) {
        const p = m[1].replace(/\/+$/, "")
        if (!found.has(p)) found.set(p, path.relative(ROOT, file))
      }
    }
  }
  return found
}

describe("API_ROUTES", () => {
  it("rows are well formed", () => {
    const names = new Set<string>()
    for (const r of API_ROUTES) {
      expect(names.has(r.name), `duplicate name ${r.name}`).toBe(false)
      names.add(r.name)
      expect(r.paths.length).toBeGreaterThan(0)
      for (const p of r.paths) expect(p, r.name).toMatch(/^\/api\/[a-z0-9/-]+[a-z0-9]$/)
      expect(["exact", "prefix"]).toContain(r.match)
      expect(r.methods.length, r.name).toBeGreaterThan(0)
      expect(AUTHS.has(r.auth), `${r.name} auth ${r.auth}`).toBe(true)
      for (const s of r.surfaces) expect(SURFACES.has(s), `${r.name} surface ${s}`).toBe(true)
      expect(typeof r.handle).toBe("function")
    }
  })

  it("no two rows claim the same path", () => {
    for (const r of API_ROUTES) {
      for (const p of r.paths) expect(routesFor(API_ROUTES, p).map((x) => x.name), p).toEqual([r.name])
    }
  })

  it("holds every persist row, mounted on the window and the hub", () => {
    for (const r of PERSIST_ROUTES) {
      expect(API_ROUTES).toContain(r)
      expect(r.surfaces).toEqual(["window", "hub"])
    }
  })

  it("the owner gate in withRequestUser matches the owner rows outside persist", () => {
    const gated = API_ROUTES.filter((r) => r.auth === "owner" && !PERSIST_ROUTES.includes(r))
    for (const r of gated) {
      for (const p of r.paths) expect(OWNER_ONLY_API.some((pre) => p.startsWith(pre)), `${r.name} ${p} is not in OWNER_ONLY_API`).toBe(true)
    }
    for (const pre of OWNER_ONLY_API) {
      const rows = routesOn("window").filter((r) => r.paths.some((p) => p.startsWith(pre)))
      expect(rows.length, `${pre} has no row`).toBeGreaterThan(0)
      for (const r of rows) expect(r.auth, `${r.name} sits under owner-only ${pre}`).toBe("owner")
    }
  })

  it("the public pass in withRequestUser matches the public rows", () => {
    const pub = API_ROUTES.filter((r) => r.auth === "public" && r.name !== "auth")
    for (const r of pub) {
      for (const p of r.paths) expect(PUBLIC_API, `${r.name} ${p} is not in PUBLIC_API`).toContain(p)
    }
    for (const p of PUBLIC_API) {
      const rows = API_ROUTES.filter((r) => r.paths.includes(p))
      expect(rows.length, `${p} has no row`).toBe(1)
      expect(rows[0].auth, `${p} is in PUBLIC_API`).toBe("public")
    }
  })

  it("every /api path the client calls has a row (or is a base of one)", () => {
    const window = routesOn("window")
    const missing: string[] = []
    for (const [p, file] of clientApiPaths()) {
      if (NOT_WINDOW.has(p)) continue
      if (window.some((r) => routeMatches(r, p))) continue
      if (window.some((r) => r.paths.some((rp) => rp.startsWith(`${p}/`)))) continue
      missing.push(`${p}  (${file})`)
    }
    expect(missing).toEqual([])
  })
})

describe("model proxy", () => {
  it("passes every Ollama call the client makes through the hub (chat, embed, tags, status)", () => {
    for (const p of ["/api/ollama/api/chat", "/api/ollama/api/embed", "/api/ollama/api/tags", "/api/ollama/status"]) {
      expect(routesFor(API_ROUTES, p).map((r) => r.name), p).toEqual(["ollama"])
    }
  })
})

describe("window shells", () => {
  for (const shell of ["scripts/cogs-dev-server.mjs", "scripts/cogs-prod-server.mjs"]) {
    it(`${shell} mounts the table and no handler of its own`, () => {
      const src = read(shell)
      expect(src).toContain('from "./api/router.mjs"')
      expect(src).toContain("createWindowApi()")
      expect(src).not.toMatch(/\bhandle[A-Z]\w*Api\s*\(/)
      expect(src).not.toMatch(/pathname === "\/api\//)
    })
  }

  it("the phone hub mounts the persist rows through handlePersistApi", () => {
    expect(read("scripts/phone-hub.ts")).toMatch(/handlePersistApi\(req, res, pathname\)/)
  })

  it("the phone hub serves BIM chats on the same route as the window", () => {
    expect(read("scripts/phone-hub.ts")).toMatch(/handleBimChatsApi\(req, res, pathname\)/)
  })

  it("answers /api/health and leaves other paths to the shell", async () => {
    const handleApi = createWindowApi()
    const res = fakeRes()
    expect(await handleApi({ method: "GET", headers: {} }, res, "/api/health")).toBe(true)
    expect(res.statusCode).toBe(200)
    expect(res.body).toBe("ok")
    expect(await handleApi({ method: "GET", headers: {} }, fakeRes(), "/today")).toBe(false)
    expect(await handleApi({ method: "GET", headers: {} }, fakeRes(), "/api/no-such-row")).toBe(false)
  })
})

function fakeRes() {
  const res = {
    statusCode: 0,
    body: "",
    headers: {} as Record<string, string>,
    setHeader(k: string, v: string) {
      res.headers[k] = v
    },
    end(b?: string) {
      res.body = b ?? ""
    },
  }
  return res
}
