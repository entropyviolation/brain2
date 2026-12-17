/**
 * lib/bim-flow/intent-cache.ts — The second cache key, beside the exact prompt
 *
 * C3 of `docs/AGENT_COST_PLAN.md`. The exact cache in `ollama.ts` keys the whole
 * prompt, so a paraphrase misses. This key is a hash of the model, a schema name,
 * the gate features (`featuresOf`), and the ids the lane already resolved.
 * The raw line is not an argument and not part of the hash input as text.
 *
 * Off unless `BRAIN2_INTENT_CACHE=1`. The map itself lives next to the exact cache.
 *
 * The digest is computed here. The lab bench imports `ollama.ts`, which imports
 * this file, and the phone's static bundle cannot load `node:crypto`.
 */

import type { Feature } from "@/lib/bim-gate/features"

/** SHA-256 round constants. */
const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
])

function rotr(x: number, n: number): number {
  return (x >>> n) | (x << (32 - n))
}

/** SHA-256 of a UTF-8 string, as 64 hex characters. Same bytes as Node's `createHash("sha256")`. */
function sha256Hex(text: string): string {
  const data = new TextEncoder().encode(text)
  const bitLen = data.length * 8
  const padLen = (64 - ((data.length + 9) % 64)) % 64
  const buf = new Uint8Array(data.length + 1 + padLen + 8)
  buf.set(data)
  buf[data.length] = 0x80
  const view = new DataView(buf.buffer)
  const lenAt = buf.length - 8
  view.setUint32(lenAt, Math.floor(bitLen / 0x100000000))
  view.setUint32(lenAt + 4, bitLen >>> 0)

  let h0 = 0x6a09e667
  let h1 = 0xbb67ae85
  let h2 = 0x3c6ef372
  let h3 = 0xa54ff53a
  let h4 = 0x510e527f
  let h5 = 0x9b05688c
  let h6 = 0x1f83d9ab
  let h7 = 0x5be0cd19
  const w = new Uint32Array(64)

  for (let off = 0; off < buf.length; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(off + i * 4)
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3)
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10)
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0
    }
    let a = h0
    let b = h1
    let c = h2
    let d = h3
    let e = h4
    let f = h5
    let g = h6
    let h = h7
    for (let i = 0; i < 64; i++) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)
      const ch = (e & f) ^ (~e & g)
      const t1 = (h + s1 + ch + K[i] + w[i]) >>> 0
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)
      const maj = (a & b) ^ (a & c) ^ (b & c)
      const t2 = (s0 + maj) >>> 0
      h = g
      g = f
      f = e
      e = (d + t1) >>> 0
      d = c
      c = b
      b = a
      a = (t1 + t2) >>> 0
    }
    h0 = (h0 + a) >>> 0
    h1 = (h1 + b) >>> 0
    h2 = (h2 + c) >>> 0
    h3 = (h3 + d) >>> 0
    h4 = (h4 + e) >>> 0
    h5 = (h5 + f) >>> 0
    h6 = (h6 + g) >>> 0
    h7 = (h7 + h) >>> 0
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7].map((n) => n.toString(16).padStart(8, "0")).join("")
}

/** Ids a lane already found before it asks the model. Absent fields stay in the key as empty. */
export interface ResolvedIds {
  operation?: string
  day?: string
  item?: string
}

/** What a caller passes. `schema` is a name, not the JSON schema body. */
export interface IntentKey {
  schema: string
  features: readonly Feature[]
  ids?: ResolvedIds
}

/** The one switch. Default off, so a paraphrase is still a second call. */
export function intentCacheOn(): boolean {
  try {
    return typeof process !== "undefined" && process.env.BRAIN2_INTENT_CACHE === "1"
  } catch {
    return false
  }
}

/** A hash of the gate features. The feature names are the input; the line is not. */
export function featureHash(features: readonly Feature[]): string {
  let text = ""
  for (const [name, value] of features) text += `${name}\t${String(value)}\n`
  return sha256Hex(text)
}

/**
 * The intent-cache key. Hex only: model, schema name, feature hash, and the three ids.
 * Two lines that share those hit. A different operation, day, or item misses.
 */
export function intentCacheKey(model: string, intent: IntentKey): string {
  const ids = intent.ids ?? {}
  return sha256Hex(
    `${model}\n${intent.schema}\n${featureHash(intent.features)}\noperation:${ids.operation ?? ""}\nday:${ids.day ?? ""}\nitem:${ids.item ?? ""}\n`,
  )
}
