/**
 * lib/timer-bimby/chime.ts — The sound a countdown makes at zero
 *
 * Three soft sine tones made in Web Audio, no files. Played once, by the top bar's timer row, when it sees a running
 * countdown cross zero. Not tied to the console's key-sound mute: this is an alarm you asked for.
 */
"use client"

let ctx: AudioContext | null = null

export function timerChime(): void {
  try {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctor) return
    ctx ??= new Ctor()
    if (ctx.state === "suspended") void ctx.resume()
    const t0 = ctx.currentTime + 0.02
    ;[0, 0.32, 0.64].forEach((at, i) => {
      const osc = ctx!.createOscillator()
      const gain = ctx!.createGain()
      osc.type = "sine"
      osc.frequency.value = i === 2 ? 1046.5 : 880
      gain.gain.setValueAtTime(0, t0 + at)
      gain.gain.linearRampToValueAtTime(0.18, t0 + at + 0.015)
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + at + 0.28)
      osc.connect(gain).connect(ctx!.destination)
      osc.start(t0 + at)
      osc.stop(t0 + at + 0.3)
    })
  } catch {
    /* no sound is fine; the face still turns red */
  }
}
