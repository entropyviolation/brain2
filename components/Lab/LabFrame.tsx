/**
 * components/Lab/LabFrame.tsx — The shared frame for every Agent lab page
 *
 * One opaque cool-paper board over the app backdrop, in the family of `/lab/swarm-vote`. A header strip holds the
 * back key (with its `esc` cap), the pixel title, a one-line note, the shared room strip (`LabRooms`) and an
 * optional tab set. Under it, pages either
 * put their own body or use `LabCols` (numbered setup rail left, results right). `Plate` is the dark verdict plate;
 * `Lamp` is the small indicator light. Esc leaves for `back` once no field holds focus (a focused field lets go
 * first, an open dialog keeps it). Pages with their own full design call `useLabEscape` and `LabBack` instead.
 */
"use client"

import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime"
import { useCallback, useContext, useEffect, useState, type ReactNode } from "react"
import { LAB_ROOM_GROUPS, LAB_ROOMS } from "./lab-rooms"
import "./lab-frame.css"

export const LAB_HOME = "/lab/agents"

/** Go to `href`: the app router when one is mounted, a plain page load otherwise (tests, a bare render). */
export function useLabLeave() {
  const router = useContext(AppRouterContext)
  return useCallback((href: string) => (router ? router.push(href) : window.location.assign(href)), [router])
}

/** Esc lets go of a focused field first, then leaves for `href`. A handled Esc (defaultPrevented) or an open dialog wins. */
export function useLabEscape(href: string = LAB_HOME) {
  const leave = useLabLeave()
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return
      // Read the page as it was when the key went down; a dialog that closes on this Esc keeps it.
      const el = document.activeElement as HTMLElement | null
      const inField = !!el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable)
      const inDialog = !!document.querySelector('[role="dialog"], [aria-modal="true"], dialog[open], details[open]:focus-within')
      // Decide after every other handler has run, so a page's own Esc (clear a selection) wins by preventDefault.
      window.setTimeout(() => {
        if (e.defaultPrevented || inDialog) return
        if (inField) {
          el?.blur()
          return
        }
        leave(href)
      }, 0)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [href, leave])
}

/** This page's path, after mount, so the room strip can mark where you are without a router context. */
export function useLabHere(): string {
  const [here, setHere] = useState("")
  useEffect(() => setHere(window.location.pathname), [])
  return here
}

/** The same room doors on the Agents desk and on every framed lab page. The current room is the dark key. */
export function LabRooms({ here = "" }: { here?: string }) {
  return (
    <nav className="lf-rooms" aria-label="Lab rooms">
      {LAB_ROOM_GROUPS.map((group) => (
        <div key={group} className="lf-room-group">
          <span className="lf-k">{group}</span>
          {LAB_ROOMS.filter((r) => r.group === group).map((r) => {
            const on = here === r.href || here.startsWith(`${r.href}/`)
            return (
              <a
                key={r.href}
                className={`lf-key is-small${on ? " is-go" : ""}`}
                href={r.href}
                aria-current={on ? "page" : undefined}
                data-testid={r.testId}
              >
                {r.name}
              </a>
            )
          })}
        </div>
      ))}
    </nav>
  )
}

export function LabBack({ href = LAB_HOME, label = "Agent lab", floating = false }: { href?: string; label?: string; floating?: boolean }) {
  const leave = useLabLeave()
  return (
    <a
      className={`lf-back${floating ? " is-floating" : ""}`}
      href={href}
      onClick={(e) => {
        e.preventDefault()
        leave(href)
      }}
    >
      <span aria-hidden>←</span> {label} <kbd>esc</kbd>
    </a>
  )
}

export function LabFrame({
  title,
  note,
  back = LAB_HOME,
  backLabel = "Agent lab",
  right,
  width = "wide",
  rooms = true,
  children,
  ...data
}: {
  title: string
  note?: ReactNode
  back?: string
  backLabel?: string
  right?: ReactNode
  width?: "wide" | "narrow"
  /** When false, this page keeps its own doors and does not repeat the room strip. */
  rooms?: boolean
  children: ReactNode
  "data-ui-name"?: string
  "data-ui-docs"?: string
}) {
  useLabEscape(back)
  const here = useLabHere()
  return (
    <div className="lf-page">
      <div className={`lf-board${width === "narrow" ? " is-narrow" : ""}`} {...data}>
        <header className="lf-top">
          <LabBack href={back} label={backLabel} />
          <div className="lf-title">
            <h1>{title}</h1>
            {note ? <p>{note}</p> : null}
          </div>
          {right ? <div className="lf-right">{right}</div> : <span />}
        </header>
        {rooms ? <LabRooms here={here} /> : null}
        {children}
      </div>
    </div>
  )
}

/** Setup rail left, results right. */
export function LabCols({ rail, children }: { rail: ReactNode; children: ReactNode }) {
  return (
    <div className="lf-cols">
      <aside className="lf-side">{rail}</aside>
      <main className="lf-main">{children}</main>
    </div>
  )
}

/** One numbered block of the setup rail: 01, 02… */
export function RailStep({ n, title, em, children }: { n: number; title: string; em?: ReactNode; children: ReactNode }) {
  return (
    <section>
      <h2>
        <span>{String(n).padStart(2, "0")}</span>
        {title}
        {em !== undefined && em !== null ? <em>{em}</em> : null}
      </h2>
      {children}
    </section>
  )
}

export type LampState = "off" | "on" | "split" | "wait" | "dim"

export function Lamp({ state = "off", title }: { state?: LampState; title?: string }) {
  return <span className={`lf-lamp is-${state}`} title={title} aria-hidden={title ? undefined : true} />
}

/** The dark verdict plate: a lamp, one pixel word, a sub line, and an optional right block. */
export function Plate({ lamp = "on", word, sub, right }: { lamp?: LampState; word: ReactNode; sub?: ReactNode; right?: ReactNode }) {
  return (
    <div className="lf-plate">
      <Lamp state={lamp} />
      <div className="lf-plate-main">
        <span className="lf-verdict">{word}</span>
        {sub ? <span className="lf-plate-sub">{sub}</span> : null}
      </div>
      {right ? <div className="lf-plate-right">{right}</div> : null}
    </div>
  )
}

/** A sheet on the main side: a small caps head, then the body. */
export function Sheet({ k, aside, children, className }: { k?: ReactNode; aside?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`lf-sheet${className ? ` ${className}` : ""}`}>
      {k || aside ? (
        <div className="lf-sheet-head">
          {k ? <h3 className="lf-k">{k}</h3> : null}
          {aside ? <span className="lf-sheet-aside">{aside}</span> : null}
        </div>
      ) : null}
      {children}
    </section>
  )
}
