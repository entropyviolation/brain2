/**
 * scripts/lan-address.mjs — This Mac's addresses other devices can reach, best first
 *
 * One picker for the dev server's printout (`scripts/cogs-dev-server.mjs`) and
 * the iPhone app's baked hub (`scripts/mobile-hub-hint.mjs`). Why: a Mac often
 * has more than one address (Wi-Fi, Ethernet, a VPN tunnel). Taking the first
 * one the OS lists could bake a tunnel address into the phone app, and then
 * the phone never reaches the hub, signs in nowhere, and never shows on the
 * admin ledger.
 *
 * Order: a home-network address (192.168/16, 10/8, 172.16/12) on a Wi-Fi or
 * Ethernet port (`en*`, `eth*`, `wl*`) first, then any other home-network
 * address, then anything else (such as a 100.64/10 VPN address). Link-local
 * (169.254/16) is left out: nothing else on the network can use it.
 */
import os from "node:os"

function isHomeNetwork(ip) {
  if (ip.startsWith("192.168.") || ip.startsWith("10.")) return true
  const [a, b] = ip.split(".").map(Number)
  return a === 172 && b >= 16 && b <= 31
}

function isWire(name) {
  return /^(en|eth|wl)/.test(name)
}

/** Rank one address: lower is better. Exported for tests. */
export function rankAddress(name, ip) {
  if (isHomeNetwork(ip)) return isWire(name) ? 0 : 1
  return 2
}

/**
 * @typedef {Record<string, Array<{ family: string | number, address: string, internal: boolean }> | undefined>} Nets
 */

/**
 * IPv4 addresses other devices can reach, best first.
 * @param {Nets} [nets]
 */
export function lanAddresses(nets = os.networkInterfaces()) {
  const found = []
  for (const [name, entries] of Object.entries(nets || {})) {
    for (const entry of entries || []) {
      if (entry.family !== "IPv4" && entry.family !== 4) continue
      if (entry.internal || entry.address.startsWith("169.254.")) continue
      found.push({ name, ip: entry.address, rank: rankAddress(name, entry.address) })
    }
  }
  found.sort((x, y) => x.rank - y.rank)
  return [...new Set(found.map((f) => f.ip))]
}

/**
 * The one address to give the iPhone app, or null when there is none.
 * @param {Nets} [nets]
 */
export function bestLanAddress(nets) {
  return lanAddresses(nets)[0] || null
}
