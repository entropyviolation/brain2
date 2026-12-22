/**
 * The one `/api` route table. Every server shell takes its routes from here:
 * - `scripts/cogs-dev-server.mjs` (Next dev, `npm run dev`, `electron:dev`)
 * - `scripts/cogs-prod-server.mjs` (static `out/`, `electron:local`)
 * - `scripts/phone-hub.ts` mounts the `hub` rows through `handlePersistApi`, and `/api/bim-chats` beside them.
 *
 * A new endpoint is one row here (or in `PERSIST_ROUTES`), not an edit per server.
 * Row shape and matching: `scripts/api/route-match.mjs`.
 * `scripts/api/router.test.ts` checks the table against the client's calls and the auth gate.
 */
import { handleSyncApi } from "../sync-api.mjs"
import { PERSIST_ROUTES } from "../persist-api.mjs"
import { handleIngestApi } from "../ingest-api.mjs"
import { handleNotesApi } from "../notes-api.mjs"
import { handleGoogleDriveApi } from "../google-drive-api.mjs"
import { handleDocsImportApi } from "../docs-import-api.mjs"
import { handleScreenTimeApi } from "../screentime-api.mjs"
import { handleChromeHistoryApi } from "../chrome-history-api.mjs"
import { handleShoppingCartApi } from "../shopping-cart-api.mjs"
import { handleInstagramApi } from "../instagram-api.mjs"
import { handlePhoneSyncApi } from "../phone-sync-api.mjs"
import { handleCodeDocsApi } from "../code-docs-api.mjs"
import { handleSpeedReadApi } from "../speed-read-api.mjs"
import { handleBimChatsApi } from "../bim-chats-api.mjs"
import { handleAppHealthApi } from "../app-health-api.mjs"
import { handleItemExpertApi } from "../item-expert-api.mjs"
import { handleBimbyThreadsApi } from "../bimby-threads-api.mjs"
import { handleLinkPeekApi } from "../link-peek-api.mjs"
import { handleRuleLadderApi } from "../rule-ladder-api.mjs"
import { handleAuthApi } from "../auth-api.mjs"
import { handleReleasesApi } from "../releases-api.mjs"
import { dispatchRoutes } from "./route-match.mjs"

const WINDOW = ["window"]

function healthOk(_req, res) {
  res.statusCode = 200
  res.setHeader("content-type", "text/plain")
  res.end("ok")
  return true
}

/**
 * `auth` for the `owner` rows below is enforced before dispatch by `withRequestUser`
 * (`OWNER_ONLY_API` in `scripts/user-scope.mjs`); the test keeps the two in step.
 * Each handler also checks loopback where its file says so.
 * @type {import("./route-match.mjs").ApiRoute[]}
 */
export const API_ROUTES = [
  { name: "health", paths: ["/api/health"], match: "exact", methods: ["GET"], auth: "public", surfaces: WINDOW, handle: healthOk },
  // Runs inside `withRequestUser` before any other row; listed so the table is whole.
  { name: "auth", paths: ["/api/auth"], match: "prefix", methods: ["GET", "POST"], auth: "public", surfaces: WINDOW, handle: handleAuthApi },
  ...PERSIST_ROUTES,
  { name: "sync", paths: ["/api/sync"], match: "prefix", methods: ["GET", "POST"], auth: "user", surfaces: WINDOW, handle: handleSyncApi },
  { name: "ingest", paths: ["/api/ingest"], match: "prefix", methods: ["GET", "POST"], auth: "user", surfaces: WINDOW, handle: handleIngestApi },
  { name: "notes", paths: ["/api/notes", "/api/notes/health"], match: "exact", methods: ["GET", "POST"], auth: "owner", surfaces: WINDOW, handle: handleNotesApi },
  { name: "google-drive", paths: ["/api/google-drive/list"], match: "exact", methods: ["POST"], auth: "user", surfaces: WINDOW, handle: handleGoogleDriveApi },
  { name: "docs-import", paths: ["/api/docs-import"], match: "prefix", methods: ["GET", "POST"], auth: "user", surfaces: WINDOW, handle: handleDocsImportApi },
  { name: "screentime", paths: ["/api/screentime", "/api/screentime/health"], match: "exact", methods: ["GET", "POST"], auth: "owner", surfaces: WINDOW, handle: handleScreenTimeApi },
  { name: "chrome-history", paths: ["/api/chrome-history", "/api/chrome-history/ack"], match: "exact", methods: ["GET", "POST"], auth: "owner", surfaces: WINDOW, handle: handleChromeHistoryApi },
  { name: "shopping-cart", paths: ["/api/shopping-cart", "/api/shopping-cart/ack"], match: "exact", methods: ["GET", "POST"], auth: "owner", surfaces: WINDOW, handle: handleShoppingCartApi },
  { name: "instagram", paths: ["/api/instagram"], match: "prefix", methods: ["GET", "HEAD", "POST"], auth: "owner", surfaces: WINDOW, handle: handleInstagramApi },
  { name: "phone-sync", paths: ["/api/phone-sync/status", "/api/phone-sync/enabled"], match: "exact", methods: ["GET", "POST"], auth: "owner", surfaces: WINDOW, handle: handlePhoneSyncApi },
  { name: "code-docs", paths: ["/api/code-docs"], match: "prefix", methods: ["GET"], auth: "owner", surfaces: WINDOW, handle: handleCodeDocsApi },
  { name: "speed-read", paths: ["/api/speed-read"], match: "prefix", methods: ["GET", "POST", "PATCH", "DELETE"], auth: "user", surfaces: WINDOW, handle: handleSpeedReadApi },
  { name: "bim-chats", paths: ["/api/bim-chats"], match: "exact", methods: ["GET", "POST"], auth: "user", surfaces: WINDOW, handle: handleBimChatsApi },
  { name: "app-health", paths: ["/api/app-health"], match: "exact", methods: ["POST"], auth: "user", surfaces: WINDOW, handle: handleAppHealthApi },
  { name: "item-expert", paths: ["/api/item-expert"], match: "exact", methods: ["GET", "POST"], auth: "user", surfaces: WINDOW, handle: handleItemExpertApi },
  { name: "bimby-threads", paths: ["/api/bimby-threads"], match: "exact", methods: ["POST"], auth: "user", surfaces: WINDOW, handle: handleBimbyThreadsApi },
  // The download page's builds (`scripts/release.mjs`). Public: no vault, read only. In `PUBLIC_API`.
  { name: "releases", paths: ["/api/releases"], match: "prefix", methods: ["GET", "HEAD"], auth: "public", surfaces: WINDOW, handle: handleReleasesApi },
  { name: "link-peek", paths: ["/api/link-peek"], match: "exact", methods: ["GET"], auth: "user", surfaces: WINDOW, handle: handleLinkPeekApi },
  { name: "rule-ladder", paths: ["/api/rule-ladder"], match: "exact", methods: ["GET", "POST"], auth: "owner", surfaces: WINDOW, handle: handleRuleLadderApi },
]

/**
 * The rows a surface mounts.
 * @param {string} surface
 * @returns {import("./route-match.mjs").ApiRoute[]}
 */
export function routesOn(surface) {
  return API_ROUTES.filter((r) => r.surfaces.includes(surface))
}

/**
 * The `/api` handler for the dev and prod window servers. Call it inside
 * `withRequestUser`. Returns true when a row answered; the shell does the rest
 * (Next in dev, static `out/` or 404 in prod).
 */
export function createWindowApi() {
  const routes = routesOn("window")
  return async (req, res, pathname) => (await dispatchRoutes(routes, req, res, pathname)) !== null
}
