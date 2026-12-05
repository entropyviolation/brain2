/**
 * lib/instagram-public-counts.mjs — Follower, following and post counts for any
 * public Instagram account, with no Instagram login and no API key.
 *
 * Instagram itself shows logged-out visitors a login wall, so this reads the
 * public stats page that Social Blade keeps for every account
 * (`socialblade.com/instagram/user/<name>`). The page is a Next.js page: the
 * exact counts sit in its `__NEXT_DATA__` JSON. If that shape changes, the
 * visible "followers N following M" text is the fallback.
 *
 * Plain `.mjs` so `scripts/ig-counts.mjs` runs it with bare node.
 * One request per lookup; keep lookups occasional, never a bulk crawl.
 * As of 2026-12-05 the site serves Node's built-in fetch a Cloudflare bot check
 * (403, `cf-mitigated: challenge`). The lookup reports that and stops; it never
 * tries to get past a bot check.
 */

export const PUBLIC_COUNTS_SOURCE = "socialblade"

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"

/** "@Ada.Lovelace " or a profile link → "ada.lovelace"; null when not a handle. */
export function normalizeInstagramHandle(input) {
  let s = String(input ?? "").trim()
  const link = s.match(/instagram\.com\/([^/?#]+)/i)
  if (link) s = link[1]
  s = s.replace(/^@/, "").toLowerCase()
  return /^[a-z0-9._]{1,30}$/.test(s) ? s : null
}

export function publicCountsUrl(handle) {
  return `https://socialblade.com/instagram/user/${encodeURIComponent(handle)}`
}

const toInt = (v) => {
  if (typeof v === "number" && Number.isFinite(v)) return Math.round(v)
  if (typeof v === "string" && /^\d[\d,]*$/.test(v.trim())) return Number(v.replace(/,/g, ""))
  return null
}

function findStats(node, handle, depth = 0) {
  if (!node || typeof node !== "object" || depth > 40) return null
  if (!Array.isArray(node) && "followers" in node && "following" in node && "mediaCount" in node) {
    if (typeof node.username === "string" && node.username.toLowerCase() === handle) {
      const followers = toInt(node.followers)
      const following = toInt(node.following)
      if (followers !== null && following !== null) {
        return { followers, following, posts: toInt(node.mediaCount), displayName: node.displayName ?? null }
      }
    }
  }
  for (const v of Object.values(node)) {
    const hit = findStats(v, handle, depth + 1)
    if (hit) return hit
  }
  return null
}

/**
 * Read counts out of a Social Blade Instagram page. Returns
 * `{ followers, following, posts, displayName }` or null when the page holds no
 * counts (unknown account, error page, or a changed layout).
 */
export function parsePublicCountsPage(html, handle) {
  const want = String(handle).toLowerCase()
  const data = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/)
  if (data) {
    try {
      const hit = findStats(JSON.parse(data[1]), want)
      if (hit) return hit
    } catch {
      /* fall through to the visible text */
    }
  }
  const text = html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ")
  const m = text.match(/followers ([\d,]+) following ([\d,]+)(?: media Count ([\d,]+))?/i)
  if (!m) return null
  return { followers: toInt(m[1]), following: toInt(m[2]), posts: m[3] ? toInt(m[3]) : null, displayName: null }
}

/**
 * Look up one account. Resolves to
 * `{ handle, followers, following, posts, displayName, source, url, fetchedAt }`.
 * Throws with a plain message when the handle is bad, the site refuses, or the
 * page has no counts.
 */
export async function fetchInstagramPublicCounts(input, { fetchImpl = fetch, timeoutMs = 20_000 } = {}) {
  const handle = normalizeInstagramHandle(input)
  if (!handle) throw new Error(`Not an Instagram username: ${JSON.stringify(input)}`)
  const url = publicCountsUrl(handle)
  const res = await fetchImpl(url, {
    headers: { "User-Agent": UA, Accept: "text/html" },
    signal: AbortSignal.timeout(timeoutMs),
  })
  if (res.headers?.get?.("cf-mitigated") === "challenge") {
    // A bot check. Stop here: never try to get past it.
    throw new Error(`Lookup for @${handle} refused: the site answered with a bot check`)
  }
  if (!res.ok) throw new Error(`Lookup for @${handle} failed: HTTP ${res.status}`)
  const html = await res.text()
  const counts = parsePublicCountsPage(html, handle)
  if (!counts) throw new Error(`No counts found for @${handle} (unknown account, or the page changed)`)
  return { handle, ...counts, source: PUBLIC_COUNTS_SOURCE, url, fetchedAt: new Date().toISOString() }
}
