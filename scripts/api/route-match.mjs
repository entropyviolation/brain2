/**
 * Route matching for the `/api` route tables (`scripts/api/router.mjs`,
 * `PERSIST_ROUTES` in `scripts/persist-api.mjs`). No imports, so any table can use it.
 *
 * A route is `{ name, paths, match, methods, auth, surfaces, handle }`:
 * - `paths`: the URL paths it owns. `match: "exact"` takes each path with or
 *   without a trailing slash. `match: "prefix"` also takes anything under `path/`.
 * - `methods`: what the handler answers besides OPTIONS. The handler still
 *   enforces it; the table says it so a reader does not have to open the file.
 * - `auth`: `public` (no login), `user` (any signed-in user), `owner` (user 1's
 *   devices only), `vault` (signed in, plus the LAN hub-token gate).
 * - `surfaces`: `window` (dev and prod window servers), `hub` (phone hub).
 * - `handle(req, res, pathname)`: returns true when it answered.
 */

/**
 * @typedef {object} ApiRoute
 * @property {string} name
 * @property {string[]} paths
 * @property {string} match
 * @property {string[]} methods
 * @property {string} auth
 * @property {string[]} surfaces
 * @property {(req: any, res: any, pathname: string) => unknown} handle
 */

function trimSlash(pathname) {
  return String(pathname || "").replace(/\/+$/, "") || "/"
}

/**
 * @param {ApiRoute} route
 * @param {string} pathname
 * @returns {boolean}
 */
export function routeMatches(route, pathname) {
  const p = trimSlash(pathname)
  for (const base of route.paths) {
    if (p === base) return true
    if (route.match === "prefix" && p.startsWith(`${base}/`)) return true
  }
  return false
}

/**
 * The first route that matches and answers wins.
 * @returns {Promise<object|null>} the route that answered, or null
 */
export async function dispatchRoutes(routes, req, res, pathname) {
  for (const route of routes) {
    if (!routeMatches(route, pathname)) continue
    if (await route.handle(req, res, pathname)) return route
  }
  return null
}

/**
 * Every route whose paths would take `pathname`. More than one means two tables overlap.
 * @param {readonly ApiRoute[]} routes
 * @param {string} pathname
 * @returns {ApiRoute[]}
 */
export function routesFor(routes, pathname) {
  return routes.filter((r) => routeMatches(r, pathname))
}
