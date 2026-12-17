/**
 * lib/mobile/location-relay.ts — Point the phone's native uploader at the Mac hub
 *
 * The first time the app is open and can see the hub, this saves the hub's
 * upload URL, the hub token, and the capture public key into the location
 * plugin. After that, a background wake posts the queue itself
 * (`LocationPlugin.swift`). The journal still paints when the app opens.
 * A hub with no capture key, or a phone with no hub token, leaves the journal
 * as the only record.
 */
import { configureLocationUpload, flushLocationQueue, getLocationStatus, isLocationPluginAvailable, type LocationUploadConfig } from "./location-bridge"

export function relayConfig(
  url: string,
  headers: Record<string, string>,
  body: unknown,
): LocationUploadConfig | null {
  const header = headers.Authorization || headers.authorization || ""
  const token = /^Bearer\s+(\S+)/i.exec(header)?.[1]?.trim() ?? ""
  if (!url || !token) return null
  if (!body || typeof body !== "object") return null
  const row = body as { ok?: unknown; publicKey?: unknown }
  if (row.ok !== true || typeof row.publicKey !== "string" || !row.publicKey.trim()) return null
  const base = url.replace(/\/+$/, "")
  return { uploadUrl: `${base}/api/location-upload`, token, publicKey: row.publicKey.trim() }
}

/** Save the hub as the relay when the plugin has none yet. False when it stays unset. */
export async function ensureLocationRelay(): Promise<boolean> {
  if (!isLocationPluginAvailable()) return false
  const status = await getLocationStatus()
  if (!status.available || status.configured) return status.configured
  const { phoneHubRoute } = await import("@/lib/phone-window")
  const route = await phoneHubRoute()
  if (!route.url) return false
  let body: unknown
  try {
    const res = await fetch(`${route.url.replace(/\/+$/, "")}/api/location-relay`, {
      headers: { Accept: "application/json", ...route.headers },
      cache: "no-store",
    })
    if (!res.ok) return false
    body = await res.json()
  } catch {
    return false
  }
  const config = relayConfig(route.url, route.headers, body)
  if (!config) return false
  await configureLocationUpload(config)
  await flushLocationQueue()
  return true
}
