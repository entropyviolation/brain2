/**
 * components/Reviews/RitualSteps.tsx — one-question-at-a-time walk for rituals.
 *
 * A ritual hands in its steps (id, label, answered) and the current step's
 * body. This draws the pixel loading bar (one block cell per step), the step plate (`03 / 09`), a side index
 * that folds away behind a grey key cut like the dialog's × (open by default
 * on wide screens, the choice is remembered), and Back / Next as < and > keycaps (`.rk-cap`). Arrow keys with Alt move between steps.
 * Every rite uses it: Morning, Night / end, Start, and Star Lord.
 * The ritual owns saving; `onStep` fires before the index changes so it can
 * write progress. `useRitualStep` remembers the step per ritual and day.
 */
"use client"

import { useEffect, useState, type ReactNode } from "react"
import { ChevronLeft, ChevronRight, ListTree } from "lucide-react"
import "./ritual-steps.css"

/** `"partial"`: started but not finished (half-lit lamp; not counted in the tally). */
export type RitualStep = { id: string; label: string; answered: boolean | "partial" }

const NAV_PREF_KEY = "brain2-ritual-nav-open"
const NAV_WIDE_QUERY = "(min-width: 720px)"
/** Phone: the index is a sheet over the card, opened by its key, never remembered open. */
const NAV_PHONE_QUERY = "(max-width: 767px)"

function readPref(key: string): string | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage.getItem(key)
  } catch {
    return null
  }
}

function writePref(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    /* private mode: the step still works, it just is not remembered */
  }
}

/** Step index remembered per ritual + day. `fallback` is used when nothing is stored. */
export function useRitualStep(storeKey: string, count: number, fallback: () => number) {
  const [index, setIndex] = useState(0)
  useEffect(() => {
    const raw = readPref(storeKey)
    const stored = raw === null ? NaN : Number(raw)
    const start = Number.isInteger(stored) ? stored : fallback()
    setIndex(Math.max(0, Math.min(count - 1, start)))
    // Seed once per key; the fallback reads store state that churns.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storeKey, count])
  const go = (next: number) => {
    const clamped = Math.max(0, Math.min(count - 1, next))
    setIndex(clamped)
    writePref(storeKey, String(clamped))
  }
  return [index, go] as const
}

export function RitualStepper({
  steps,
  index,
  onStep,
  children,
  finishLabel,
  finishLabelCompact,
  onFinish,
  tone,
}: {
  steps: RitualStep[]
  index: number
  onStep: (next: number) => void
  children: ReactNode
  finishLabel: string
  /** Shorter Finish legend for the phone transport, e.g. "Save review". */
  finishLabelCompact?: string
  onFinish: () => void
  /** Color of the rite: dawn (morning, start), dusk (night, end), north (Star Lord). */
  tone?: "dawn" | "dusk" | "north"
}) {
  const [navOpen, setNavOpen] = useState(false)
  const [phone, setPhone] = useState(false)
  // A saved choice wins. With none, the index opens where there is room for it.
  // On a phone the index covers the card, so it always starts shut.
  useEffect(() => {
    const isPhone = typeof window !== "undefined" && window.matchMedia?.(NAV_PHONE_QUERY).matches === true
    setPhone(isPhone)
    if (isPhone) return
    const pref = readPref(NAV_PREF_KEY)
    if (pref === "1" || pref === "0") setNavOpen(pref === "1")
    else setNavOpen(typeof window !== "undefined" && window.matchMedia?.(NAV_WIDE_QUERY).matches === true)
  }, [])
  const toggleNav = () =>
    setNavOpen((open) => {
      if (!phone) writePref(NAV_PREF_KEY, open ? "0" : "1")
      return !open
    })

  const step = steps[index]
  const answered = steps.filter((s) => s.answered === true).length
  const last = index === steps.length - 1
  const pad = (n: number) => String(n).padStart(2, "0")

  return (
    <div
      className="rst"
      data-tone={tone}
      data-nav-open={navOpen ? "true" : undefined}
      onKeyDown={(e) => {
        if (!e.altKey) return
        if (e.key === "ArrowRight" && !last) {
          e.preventDefault()
          onStep(index + 1)
        } else if (e.key === "ArrowLeft" && index > 0) {
          e.preventDefault()
          onStep(index - 1)
        }
      }}
    >
      <div className="rst-strip" aria-label="Ritual steps">
        {steps.map((s, i) => (
          <button
            key={s.id}
            type="button"
            aria-current={i === index ? "step" : undefined}
            aria-label={`Go to ${s.label}${s.answered === true ? " (answered)" : s.answered ? " (started)" : ""}`}
            title={s.label}
            className="rst-lamp rst-own"
            data-no95=""
            data-answered={s.answered === true ? "true" : s.answered ? "partial" : undefined}
            data-current={i === index ? "true" : undefined}
            onClick={() => onStep(i)}
          />
        ))}
        <span className="rst-tally" aria-live="polite">
          {answered}/{steps.length}
        </span>
      </div>

      <div className="rst-plate">
        <span className="rst-count" aria-hidden>
          {pad(index + 1)}
          <i>/</i>
          {pad(steps.length)}
        </span>
        <h3 className="rst-title">{step.label}</h3>
        <button
          type="button"
          className="rst-nav-key rst-own"
          data-no95=""
          aria-pressed={navOpen}
          aria-label={navOpen ? "Hide step index" : "Show step index"}
          title={navOpen ? "Hide step index" : "Show step index"}
          onClick={toggleNav}
        >
          <ListTree aria-hidden />
        </button>
      </div>

      <div className="rst-room">
        {navOpen ? (
          <nav className="rst-index" aria-label="Step index">
            {steps.map((s, i) => (
              <button
                key={s.id}
                type="button"
                className="rst-index-row rst-own"
                data-answered={s.answered === true ? "true" : s.answered ? "partial" : undefined}
                data-current={i === index ? "true" : undefined}
                aria-current={i === index ? "step" : undefined}
                onClick={() => {
                  if (phone) setNavOpen(false)
                  onStep(i)
                }}
              >
                <span className="rst-index-lamp" aria-hidden />
                <span className="rst-index-num" aria-hidden>
                  {pad(i + 1)}
                </span>
                <span className="rst-index-label">{s.label}</span>
              </button>
            ))}
          </nav>
        ) : null}
        <div className="rst-card" key={step.id} data-step={step.id}>
          {children}
        </div>
      </div>

      {/* Transport: engraved labels over boxy keys, a readout window between them. */}
      <div className="rst-walk" role="group" aria-label="Step transport">
        <div className="rst-walk-slot">
          <span className="rst-engrave" aria-hidden>
            Back
          </span>
          <button
            type="button"
            className="rst-walk-key rk-cap is-arrow rst-own"
            disabled={index === 0}
            aria-label="Back"
            title={index > 0 ? `Back: ${steps[index - 1].label}` : "Back"}
            onClick={() => onStep(index - 1)}
          >
            <ChevronLeft aria-hidden />
          </button>
        </div>
        <div className="rst-walk-lcd" aria-hidden>
          <span className="rst-engrave">{last ? "Last step" : "Next up"}</span>
          <span className="rst-walk-window">
            <b>{steps[index + 1] ? steps[index + 1].label : `${answered} of ${steps.length} answered`}</b>
          </span>
        </div>
        <div className="rst-walk-slot">
          <span className="rst-engrave" aria-hidden>
            {last ? "Done" : "Next"}
          </span>
          {last ? (
            <button type="button" className="rst-walk-key rk-cap is-go rst-own" data-plastic="ink" onClick={onFinish}>
              {phone && finishLabelCompact ? finishLabelCompact : finishLabel}
            </button>
          ) : (
            <button
              type="button"
              className="rst-walk-key rk-cap is-arrow is-go rst-own"
              data-plastic="ink"
              aria-label="Next"
              title={`Next: ${steps[index + 1].label}`}
              onClick={() => onStep(index + 1)}
            >
              <ChevronRight aria-hidden />
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
