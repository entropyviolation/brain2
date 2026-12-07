/**
 * components/Bim/timer-pin.tsx — A running timer stays in view in BIM chat
 *
 * While its card (`timer-card.tsx`) is on screen, the timer is that card. Once the card scrolls out of the log, the
 * timer is pinned to the top of the log as one slim row (name, face, Pause / Play, Stop) until it is stopped or
 * cancelled. Tapping the name scrolls back to the card. Asked for on 2026-12-06: "fine as a card while on screen, but
 * on scroll away it should be pinned to top until stopped, so you can always see it."
 *
 * Each card reports itself with `useTimerCardSeen` (an IntersectionObserver; an element clipped by the log's own
 * scroll counts as out of view). A timer is pinned when it has a card in the log, none of its cards is in view, and it
 * has not stopped. Paused timers stay pinned: they are not done.
 */
"use client"

import { useEffect, useState, useSyncExternalStore, type RefObject } from "react"
import { DvdTransportKey } from "@/components/dvd-transport-keys"
import { timerTitle, timerView } from "@/lib/timer-bimby/face"
import { useTimerStore } from "@/lib/timer-bimby/store"
import "./timer-card.css"

/** timer id → card key → in view. */
const seen = new Map<string, Map<string, boolean>>()
const listeners = new Set<() => void>()
let version = 0
const bump = () => {
  version++
  for (const l of listeners) l()
}
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}

/** Timer ids whose cards are all out of view (and at least one is mounted). */
export function hiddenTimerIds(): string[] {
  return [...seen].filter(([, cards]) => cards.size > 0 && [...cards.values()].every((v) => !v)).map(([id]) => id)
}

/** For tests: forget every card. */
export function resetTimerPins(): void {
  seen.clear()
  bump()
}

let cardSeq = 0

/** A timer card reports whether it is in view, while mounted. */
export function useTimerCardSeen(ref: RefObject<HTMLElement | null>, timerId: string): void {
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const key = `c${++cardSeq}`
    const cards = seen.get(timerId) ?? new Map<string, boolean>()
    seen.set(timerId, cards)
    cards.set(key, true)
    let io: IntersectionObserver | null = null
    if (typeof IntersectionObserver !== "undefined") {
      io = new IntersectionObserver(
        (entries) => {
          const e = entries[entries.length - 1]
          if (!e) return
          // Most of the face hidden is out of view: a sliver at the edge does not show the time.
          const inView = e.isIntersecting && e.intersectionRatio >= 0.35
          if (cards.get(key) !== inView) {
            cards.set(key, inView)
            bump()
          }
        },
        { threshold: [0, 0.35, 1] },
      )
      io.observe(el)
    }
    bump()
    return () => {
      io?.disconnect()
      cards.delete(key)
      if (!cards.size) seen.delete(timerId)
      bump()
    }
  }, [ref, timerId])
}

function PinRow({ id, onSend }: { id: string; onSend: (text: string) => void }) {
  const timer = useTimerStore((s) => s.timers.find((t) => t.id === id))
  const ticking = !!timer && !timer.stoppedAt && !timer.pausedAt
  const [nowMs, setNowMs] = useState(() => Date.now())
  useEffect(() => {
    if (!ticking) return
    setNowMs(Date.now())
    const t = window.setInterval(() => setNowMs(Date.now()), 1000)
    return () => window.clearInterval(t)
  }, [ticking])
  if (!timer || timer.stoppedAt) return null
  const view = timerView(timer, ticking ? nowMs : Date.now())
  const name = timerTitle(timer)
  const back = () => document.querySelector(`[data-timer-card="${CSS.escape(id)}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" })
  return (
    <div className="tc-pin" data-state={view.phase}>
      <button type="button" data-no95 className="tc-pin-name" title={`${name}: back to its card`} onClick={back}>
        {name}
      </button>
      <span className="tc-pin-face" role="timer" aria-live="off" aria-label={`${name} ${view.face}`}>
        {view.face}
      </span>
      <DvdTransportKey
        mark={timer.pausedAt ? "play" : "pause"}
        label={timer.pausedAt ? "Resume the timer" : "Pause the timer"}
        className="tc-key tc-pin-key"
        onClick={() => onSend(timer.pausedAt ? "resume the timer" : "pause the timer")}
      />
      <DvdTransportKey mark="stop" label="Stop the timer and log it" className="tc-key tc-pin-key" onClick={() => onSend("stop the timer")} />
    </div>
  )
}

/** The pinned rows, at the top of the chat log. Draws nothing while every live timer's card is in view. */
export function TimerPins({ onSend, phone }: { onSend: (text: string) => void; phone?: boolean }) {
  useSyncExternalStore(subscribe, () => version, () => 0)
  const live = useTimerStore((s) => s.timers.filter((t) => !t.stoppedAt).map((t) => t.id).join(" "))
  const ids = hiddenTimerIds().filter((id) => live.split(" ").includes(id))
  if (!ids.length) return null
  return (
    <div className={phone ? "tc-pins tc-pins-phone" : "tc-pins"} aria-label="Running timers">
      {ids.map((id) => (
        <PinRow key={id} id={id} onSend={onSend} />
      ))}
    </div>
  )
}
