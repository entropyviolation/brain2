/**
 * lib/key-foley.ts — The BIM console's key sound
 *
 * A lubed tactile switch, made in Web Audio with no files: on press a soft low "thock" (a sine falling
 * 170 → 85 Hz) under a short band-passed noise tick; on release a quieter, higher tick. Each press varies its
 * pitch a few percent so a run of keys does not sound like a loop. The slide switch plays a two-part clack.
 *
 * Off by the speaker key on the console (`brain2-key-foley` = "off" in `localStorage`, per device).
 * The console's settings key (gear, right of GRAPH) picks the voice and the level (`brain2-key-foley-voice`,
 * `brain2-key-foley-level`, per device). Every voice is made here; there are no sound files.
 * The context is made on the first press, inside the gesture, so the browser allows it. On the iPhone it starts on
 * the first `touchend` instead (`unlockFoley`), and the keycap deck's keys sound too while BIM chat is open
 * (`foleyHere`, `components/Mobile/keyboard/mobile-keyboard.tsx`).
 */
"use client"

import { useSyncExternalStore } from "react"

const KEY = "brain2-key-foley"
let ctx: AudioContext | null = null
let noise: AudioBuffer | null = null
const listeners = new Set<() => void>()
const playing = new Set<() => void>()

function readOn(): boolean {
  try {
    return localStorage.getItem(KEY) !== "off"
  } catch {
    return true
  }
}

let on = typeof window === "undefined" ? true : readOn()

/** The switch voices. `thock` is the first one, the lubed tactile. */
export const FOLEY_VOICES = [
  { id: "thock", name: "Thock", says: "Lubed tactile. A soft low knock." },
  { id: "click", name: "Click", says: "Clicky switch. A crisp click down and a click back up." },
  { id: "linear", name: "Linear", says: "Smooth linear. A muted pop, no bump." },
  { id: "typewriter", name: "Typewriter", says: "A type bar striking the platen." },
  { id: "pocket", name: "Pocket", says: "A pocket synth's key. A short bright blip." },
  { id: "dome", name: "Dome", says: "Rubber dome. A dull, soft press." },
] as const
export type FoleyVoice = (typeof FOLEY_VOICES)[number]["id"]

/** How loud. `1` is the level the console always had. */
export const FOLEY_LEVELS = [
  { id: "soft", name: "Soft", gain: 0.5 },
  { id: "normal", name: "Normal", gain: 1 },
  { id: "loud", name: "Loud", gain: 1.7 },
] as const
export type FoleyLevel = (typeof FOLEY_LEVELS)[number]["id"]

const VOICE_KEY = "brain2-key-foley-voice"
const LEVEL_KEY = "brain2-key-foley-level"

function readPick<T extends string>(key: string, ids: readonly { id: T }[], fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return ids.some((v) => v.id === raw) ? (raw as T) : fallback
  } catch {
    return fallback
  }
}

let voice: FoleyVoice = typeof window === "undefined" ? "thock" : readPick(VOICE_KEY, FOLEY_VOICES, "thock")
let level: FoleyLevel = typeof window === "undefined" ? "normal" : readPick(LEVEL_KEY, FOLEY_LEVELS, "normal")
let version = 0

function changed(): void {
  version++
  for (const fn of listeners) fn()
}

export function foleyVoice(): FoleyVoice {
  return voice
}

export function foleyLevel(): FoleyLevel {
  return level
}

/** Pick a voice; it plays once so you hear it. */
export function setFoleyVoice(next: FoleyVoice): void {
  voice = next
  try {
    if (next === "thock") localStorage.removeItem(VOICE_KEY)
    else localStorage.setItem(VOICE_KEY, next)
  } catch {}
  changed()
  keyDown()
  window.setTimeout(keyUp, 70)
}

export function setFoleyLevel(next: FoleyLevel): void {
  level = next
  try {
    if (next === "normal") localStorage.removeItem(LEVEL_KEY)
    else localStorage.setItem(LEVEL_KEY, next)
  } catch {}
  changed()
  keyDown()
  window.setTimeout(keyUp, 70)
}

/** React: the voice and level, kept current. */
export function useFoleySettings(): { on: boolean; voice: FoleyVoice; level: FoleyLevel } {
  useSyncExternalStore(
    (fn) => {
      listeners.add(fn)
      return () => void listeners.delete(fn)
    },
    () => version,
    () => 0,
  )
  return { on, voice, level }
}

function gainOf(): number {
  return FOLEY_LEVELS.find((l) => l.id === level)?.gain ?? 1
}

export function foleyOn(): boolean {
  return on
}

export function setFoley(next: boolean): void {
  on = next
  try {
    if (next) localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, "off")
  } catch {}
  changed()
  if (next) keyDown(1.1)
}

/** React: the current on/off. */
export function useFoley(): boolean {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn)
      return () => void listeners.delete(fn)
    },
    () => on,
    () => true,
  )
}

/** Hear each sound as it plays (the speaker grille glows). */
export function onFoleyPlay(fn: () => void): () => void {
  playing.add(fn)
  return () => void playing.delete(fn)
}

function audio(): AudioContext | null {
  if (typeof window === "undefined") return null
  try {
    if (!ctx) {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (!AC) return null
      ctx = new AC()
    }
    if (ctx.state === "suspended") void ctx.resume()
    if (!noise) {
      noise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.05), ctx.sampleRate)
      const data = noise.getChannelData(0)
      for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 2
    }
    return ctx
  } catch {
    return null
  }
}

/**
 * iOS lets Web Audio start only inside `touchend` or a click, never `pointerdown`, and the keycap deck cancels
 * the click. The BIM console and the deck call this on `touchend`: the context starts there, and a silent
 * sample wakes the output, so later presses (heard on `pointerdown`) sound. The ringer switch still mutes it.
 */
export function unlockFoley(): void {
  if (!on) return
  const ac = audio()
  if (!ac || unlocked) return
  try {
    const blank = ac.createBuffer(1, 1, ac.sampleRate)
    const src = ac.createBufferSource()
    src.buffer = blank
    src.connect(ac.destination)
    src.start(0)
    if (ac.state === "running") unlocked = true
    else void ac.resume().then(() => (unlocked = ac.state === "running")).catch(() => {})
  } catch {}
}

let unlocked = false

/** True while BIM chat is open and the key sound is on: the iPhone keycap deck sounds only then. */
export function foleyHere(): boolean {
  if (!on || typeof document === "undefined") return false
  return document.querySelector(".bim-crt[data-state='open']") != null
}

const jitter = (n: number) => n * (0.96 + Math.random() * 0.08)

function tick(ac: AudioContext, at: number, freq: number, q: number, gain: number, len: number): void {
  const src = ac.createBufferSource()
  src.buffer = noise
  const band = ac.createBiquadFilter()
  band.type = "bandpass"
  band.frequency.value = jitter(freq)
  band.Q.value = q
  const g = ac.createGain()
  g.gain.setValueAtTime(gain * gainOf(), at)
  g.gain.exponentialRampToValueAtTime(0.0001, at + len)
  src.connect(band).connect(g).connect(ac.destination)
  src.start(at)
  src.stop(at + len + 0.01)
}

function thock(ac: AudioContext, at: number, from: number, to: number, gain: number, len: number, wave: OscillatorType = "sine", cutoff = 900): void {
  gain *= gainOf()
  const osc = ac.createOscillator()
  osc.type = wave
  osc.frequency.setValueAtTime(jitter(from), at)
  osc.frequency.exponentialRampToValueAtTime(to, at + len)
  const g = ac.createGain()
  g.gain.setValueAtTime(0.0001, at)
  g.gain.exponentialRampToValueAtTime(gain, at + 0.004)
  g.gain.exponentialRampToValueAtTime(0.0001, at + len)
  // A low-pass keeps the body round: no click from the sine's start.
  const lp = ac.createBiquadFilter()
  lp.type = "lowpass"
  lp.frequency.value = cutoff
  osc.connect(lp).connect(g).connect(ac.destination)
  osc.start(at)
  osc.stop(at + len + 0.01)
}

function told(): void {
  for (const fn of playing)
    try {
      fn()
    } catch {}
}

/** Key pressed, in the chosen voice. `weight` above 1 is a heavier key (SEND, the slide switch). */
export function keyDown(weight = 1): void {
  if (!on) return
  const ac = audio()
  if (!ac) return
  const t = ac.currentTime + 0.002
  switch (voice) {
    case "click":
      // The click jacket snaps first, then the stem bottoms out.
      tick(ac, t, 4200, 3, 0.11 * weight, 0.008)
      tick(ac, t + 0.004, 2200, 2.5, 0.06, 0.01)
      thock(ac, t + 0.012, 260 / weight, 140 / weight, 0.06 * weight, 0.03)
      break
    case "linear":
      thock(ac, t, 130 / weight, 75 / weight, 0.12 * weight, 0.045, "sine", 600)
      tick(ac, t, 1400, 1, 0.025, 0.01)
      break
    case "typewriter":
      // The type bar hits the platen: a hard broadband strike over a woody body, then the carriage rattle.
      tick(ac, t, 1800, 0.7, 0.16 * weight, 0.02)
      thock(ac, t, 320 / weight, 180 / weight, 0.1 * weight, 0.05, "triangle", 1500)
      tick(ac, t + 0.028, 5200, 4, 0.03, 0.012)
      break
    case "pocket":
      // A short square blip, pitched per key a little, like a pocket synth's keys.
      thock(ac, t, 1320 * weight, 1180 * weight, 0.045, 0.035, "square", 3200)
      tick(ac, t, 6000, 3, 0.02, 0.006)
      break
    case "dome":
      thock(ac, t, 110 / weight, 60 / weight, 0.13 * weight, 0.07, "sine", 420)
      tick(ac, t + 0.006, 900, 0.8, 0.03, 0.02)
      break
    default:
      thock(ac, t, 170 / weight, 85 / weight, 0.16 * weight, 0.055)
      tick(ac, t, 2600, 1.4, 0.05, 0.012)
  }
  told()
}

/** Key let go: a lighter, higher tick (a real click on the clicky voice, nothing on the dome). */
export function keyUp(): void {
  if (!on) return
  const ac = audio()
  if (!ac) return
  const t = ac.currentTime + 0.002
  switch (voice) {
    case "click":
      tick(ac, t, 3600, 3, 0.07, 0.008)
      break
    case "linear":
      tick(ac, t, 2400, 1.5, 0.012, 0.008)
      break
    case "typewriter":
      tick(ac, t, 2600, 1.2, 0.025, 0.012)
      break
    case "pocket":
      break
    case "dome":
      thock(ac, t, 90, 70, 0.03, 0.03, "sine", 400)
      break
    default:
      tick(ac, t, 3800, 2, 0.022, 0.01)
  }
}

/** The slide switch: a clack, then the knob landing. */
export function switchClack(): void {
  if (!on) return
  const ac = audio()
  if (!ac) return
  const t = ac.currentTime + 0.002
  tick(ac, t, 3200, 1.2, 0.06, 0.012)
  thock(ac, t + 0.03, 210, 95, 0.18, 0.06)
  tick(ac, t + 0.03, 1900, 1.4, 0.04, 0.014)
  told()
}
