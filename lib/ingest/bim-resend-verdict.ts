/**
 * lib/ingest/bim-resend-verdict.ts — A near-same line sent again marks the first reply wrong
 *
 * At send time (not the offline finder), within `RESEND_AT_SEND_MS`. Wired to `route-verdicts.ts`
 * when the second reply shows what lane the line belonged in.
 */
import { type RouteVerdict, type TaughtIntent, recordRouteVerdict } from "@/lib/bim-flow/route-verdicts"
import { normLine } from "@/lib/verdict-replay/find"

export const RESEND_AT_SEND_MS = 3 * 60 * 60_000

const CONTROL = /^(skip( all)?|skip:.*|undo|yes|no|y|n|ok|okay|go|stop|done|cancel|next|more|back|\d+)$/i

export interface RecentBimSend {
  said: string
  norm: string
  was: string
  at: number
}

const recent: RecentBimSend[] = []
const CAP = 40

function taughtFromRoute(route?: string): TaughtIntent | null {
  if (/^correct\b/i.test(route ?? "")) return null
  if (!route) return "log"
  const head = route.split(" · ")[0]!.toUpperCase()
  if (/^(ASK|WEB|CLOCK|TEXTS|FACT|TELL|SELF|RECAP|TODAY|LOCATION)/.test(head) || /\bchat\b/i.test(route)) return "ask"
  return "log"
}

export const tookRouteAs = (route?: string) => (route?.split(" · ")[0] ?? "ladder").toLowerCase()

/** The prior send this line repeats, when it is a resend and not a control word. */
export function matchResend(text: string, now: Date, rows = recent): RecentBimSend | null {
  const n = normLine(text)
  if (n.length < 2 || CONTROL.test(n)) return null
  const at = now.getTime()
  for (let i = rows.length - 1; i >= 0; i--) {
    const r = rows[i]!
    if (at - r.at > RESEND_AT_SEND_MS) break
    if (r.norm === n) return r
    if (n.startsWith(r.norm) && r.norm.length >= 8) return r
  }
  return null
}

/** Remember one finished turn for resend detection. */
export function noteRecentSend(said: string, route: string | undefined, at: Date, rows = recent): void {
  const row: RecentBimSend = { said, norm: normLine(said), was: tookRouteAs(route), at: at.getTime() }
  rows.push(row)
  if (rows.length > CAP) rows.splice(0, rows.length - CAP)
}

/** After the second reply, record what the first reply should have been. */
export function recordResendVerdict(prior: RecentBimSend, secondRoute: string | undefined, at: Date): RouteVerdict | null {
  const shouldBe = taughtFromRoute(secondRoute)
  if (!shouldBe) return null
  const v: RouteVerdict = { text: prior.said, was: prior.was, shouldBe, at: at.toISOString() }
  recordRouteVerdict(v)
  return v
}

/** Tests reset the in-memory send list. */
export function resetRecentSendsForTests(): void {
  recent.length = 0
}