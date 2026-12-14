/**
 * components/Mobile/ambient/MobileAmbientCard.tsx — Turn always-on listening on, and teach it your voice.
 *
 * Shows only in the iOS build, where the `BrainAmbient` plugin exists (`lib/mobile/ambient-bridge.ts`). Turn on
 * asks for the microphone and speech recognition, then listens all day, in the background too. Only words,
 * sounds and songs are kept, on the phone and then the Mac; no audio. Teach my voice listens 20 s while you
 * read aloud, so BIM can tell your lines from other voices. BIM chat answers "what did I talk about with Ada
 * last Saturday?" from it (`lib/ambient/ask.ts`).
 */
"use client"

import { useCallback, useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import {
  ambientChip,
  enrollAmbientVoice,
  forgetAmbientVoice,
  getAmbientStatus,
  isAmbientPluginAvailable,
  startAmbient,
  stopAmbient,
  type AmbientStatus,
} from "@/lib/mobile/ambient-bridge"

const POLL_MS = 15000
const ENROLL_SECONDS = 20
/** Read aloud while the voice print listens: any steady speech works. */
const READ_ALOUD =
  "The quick brown fox jumps over the lazy dog. I am teaching Brain2 my voice, so it can tell my words from everyone else's. One, two, three, four, five, six, seven, eight, nine, ten."

export function MobileAmbientCard() {
  const [status, setStatus] = useState<AmbientStatus | null>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState("")
  const [reading, setReading] = useState(false)

  const refresh = useCallback(async () => {
    const next = await getAmbientStatus()
    setStatus(next)
    return next
  }, [])

  useEffect(() => {
    if (!isAmbientPluginAvailable()) return
    void refresh()
    const id = window.setInterval(() => void refresh(), POLL_MS)
    return () => window.clearInterval(id)
  }, [refresh])

  if (!status?.available) return null

  const run = async (label: string, work: () => Promise<string | void>) => {
    setBusy(true)
    setNote(label)
    try {
      setNote((await work()) ?? "")
    } catch (err) {
      setNote(err instanceof Error ? err.message : String(err))
    } finally {
      setReading(false)
      await refresh()
      setBusy(false)
    }
  }

  const turnOn = () => run("Asking for the microphone…", async () => (await startAmbient(), "Listening. Only words, sounds and songs are kept."))
  const turnOff = () => run("Stopping…", async () => (await stopAmbient(), "Ambient is off."))
  const teach = () => {
    setReading(true)
    return run(`Read the lines below aloud for ${ENROLL_SECONDS} seconds…`, async () => {
      const frames = await enrollAmbientVoice(ENROLL_SECONDS)
      return `Voice kept (${frames} voiced frames). Your lines will read as you.`
    })
  }
  const forget = () => run("", async () => (await forgetAmbientVoice(), "Voice print removed."))

  const chip = ambientChip(status)
  const last = status.lastRowAt ? new Date(status.lastRowAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }) : null

  return (
    <div className="cogs-mobile-pullcard" data-ui-name="Ambient">
      <div className="cogs-mobile-pullcard-row">
        <strong>Ambient</strong>
        <span className={chip.tone === "warn" ? "warn" : chip.tone === "ok" ? "ok" : undefined}>{chip.label}</span>
        {last ? <span>Last heard {last}</span> : null}
        {status.songs ? <span>{status.songs} songs named</span> : null}
        {status.lastError ? <span className="warn">{status.lastError}</span> : null}
        {status.songError ? <span className="warn">{status.songError}</span> : null}
        {status.speechError ? <span className="warn">{status.speechError}</span> : null}
        {note ? <span>{note}</span> : null}
      </div>

      {reading ? (
        <div className="cogs-mobile-pullcard-row">
          <span>{READ_ALOUD}</span>
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {status.on ? (
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={turnOff}>
            Turn off
          </Button>
        ) : (
          <Button type="button" size="sm" disabled={busy} onClick={turnOn}>
            Turn on
          </Button>
        )}
        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={teach}>
          {status.voiceKnown ? "Teach my voice again" : "Teach my voice"}
        </Button>
        {status.voiceKnown ? (
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={forget}>
            Forget my voice
          </Button>
        ) : null}
      </div>
    </div>
  )
}
