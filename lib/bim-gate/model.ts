/**
 * lib/bim-gate/model.ts — The gate's classifier: multinomial logistic regression over hashed features
 *
 * Pure: no stores, no models, no clock. Trains in milliseconds on a few thousand lines. Deterministic: the same
 * rows and options give the same weights (a seeded shuffle). `explain` names the features that pushed a lane up,
 * which is the reason the Trace will show (`docs/BIM_LEARNED_GATE_PLAN.md` §9).
 */

import type { Feature } from "./features"

export interface Example {
  features: Feature[]
  label: string
  /** How much this example counts. 1 for a confirmed label. */
  weight: number
}

export interface TrainOptions {
  /** Hash buckets, a power of two. */
  dim?: number
  epochs?: number
  /** Starting step size; it shrinks each epoch. */
  rate?: number
  /** L2 pull toward zero on every touched weight. */
  l2?: number
  /** A lane needs this many examples to be learned at all; fewer and its examples are left out. */
  minSeen?: number
  seed?: number
}

export interface GateModel {
  dim: number
  lanes: string[]
  /** `lanes.length` rows of `dim` weights, flat. */
  weights: Float32Array
  /** Examples per lane the model was trained on. */
  seen: Record<string, number>
}

export interface Scored {
  lane: string
  p: number
}

export const GATE_DEFAULTS: Required<TrainOptions> = { dim: 1 << 15, epochs: 30, rate: 0.4, l2: 1e-4, minSeen: 3, seed: 7 }

/** FNV-1a, 32 bit. */
export function hashName(name: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < name.length; i++) {
    h ^= name.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

interface Hashed {
  idx: Int32Array
  val: Float32Array
}

function hashed(features: Feature[], dim: number): Hashed {
  const idx = new Int32Array(features.length)
  const val = new Float32Array(features.length)
  const mask = dim - 1
  features.forEach(([name, v], i) => {
    idx[i] = hashName(name) & mask
    val[i] = v
  })
  return { idx, val }
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function softmaxInto(z: Float64Array): void {
  let max = -Infinity
  for (const v of z) if (v > max) max = v
  let sum = 0
  for (let k = 0; k < z.length; k++) {
    z[k] = Math.exp(z[k] - max)
    sum += z[k]
  }
  for (let k = 0; k < z.length; k++) z[k] /= sum
}

function logits(m: GateModel, x: Hashed, out: Float64Array): void {
  for (let k = 0; k < m.lanes.length; k++) {
    const row = k * m.dim
    let s = 0
    for (let j = 0; j < x.idx.length; j++) s += m.weights[row + x.idx[j]] * x.val[j]
    out[k] = s
  }
}

/** Train a gate. Lanes with fewer than `minSeen` examples are left out, so the gate never picks them. */
export function train(examples: Example[], options: TrainOptions = {}): GateModel {
  const o = { ...GATE_DEFAULTS, ...options }
  if ((o.dim & (o.dim - 1)) !== 0) throw new Error("dim must be a power of two")
  const counts: Record<string, number> = {}
  for (const e of examples) counts[e.label] = (counts[e.label] ?? 0) + 1
  const lanes = Object.keys(counts)
    .filter((l) => counts[l] >= o.minSeen)
    .sort()
  const laneIx = new Map(lanes.map((l, i) => [l, i]))
  const rows = examples.filter((e) => laneIx.has(e.label) && e.weight > 0).map((e) => ({ x: hashed(e.features, o.dim), y: laneIx.get(e.label)!, w: e.weight }))
  const m: GateModel = { dim: o.dim, lanes, weights: new Float32Array(lanes.length * o.dim), seen: Object.fromEntries(lanes.map((l) => [l, counts[l]])) }
  if (!lanes.length) return m

  const rand = mulberry32(o.seed)
  const order = rows.map((_, i) => i)
  const z = new Float64Array(lanes.length)
  for (let epoch = 0; epoch < o.epochs; epoch++) {
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1))
      ;[order[i], order[j]] = [order[j], order[i]]
    }
    const rate = o.rate / (1 + epoch * 0.15)
    for (const r of order) {
      const { x, y, w } = rows[r]
      logits(m, x, z)
      softmaxInto(z)
      for (let k = 0; k < lanes.length; k++) {
        const g = (z[k] - (k === y ? 1 : 0)) * w
        const row = k * o.dim
        for (let j = 0; j < x.idx.length; j++) {
          const at = row + x.idx[j]
          m.weights[at] -= rate * (g * x.val[j] + o.l2 * m.weights[at])
        }
      }
    }
  }
  return m
}

/** Every lane the gate knows, best first, with its probability. */
export function predict(m: GateModel, features: Feature[]): Scored[] {
  if (!m.lanes.length) return []
  const z = new Float64Array(m.lanes.length)
  logits(m, hashed(features, m.dim), z)
  softmaxInto(z)
  return m.lanes.map((lane, k) => ({ lane, p: z[k] })).sort((a, b) => b.p - a.p)
}

/** The features that pushed `lane` up the most for this line, strongest first. */
export function explain(m: GateModel, features: Feature[], lane: string, top = 4): { name: string; push: number }[] {
  const k = m.lanes.indexOf(lane)
  if (k < 0) return []
  const row = k * m.dim
  const mask = m.dim - 1
  return features
    .filter(([name]) => name !== "bias")
    .map(([name, v]) => ({ name, push: m.weights[row + (hashName(name) & mask)] * v }))
    .filter((f) => f.push > 0)
    .sort((a, b) => b.push - a.push)
    .slice(0, top)
}
