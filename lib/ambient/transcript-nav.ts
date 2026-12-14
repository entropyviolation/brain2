/**
 * lib/ambient/transcript-nav.ts — Jump from a call block to its transcript
 *
 * `openCallTranscript` remembers the call's clock span for one visit, writes the
 * app tab (Data) and the Data view (Transcripts → Phone calls), and fires the
 * nav-restore event so the shell re-reads them. The Phone calls shelf reads the
 * span, widens its window when the call is older than the range, scrolls to the
 * call, and marks it (`components/Analytics/transcripts/TranscriptsView.tsx`).
 */
import { APP_NAV_KEYS, writeStoredId, writeStoredTab } from "@/lib/app-navigation"
import { COGS_NAV_RESTORE_EVENT } from "@/lib/screen-location"

const FOCUS_KEY = "brain2-call-transcript-focus"

export interface CallFocus {
  from: number
  to: number
}

export function openCallTranscript(focus: CallFocus): void {
  if (typeof window === "undefined") return
  try {
    window.sessionStorage.setItem(FOCUS_KEY, JSON.stringify(focus))
  } catch {
    // The shelf still opens, on the range as it is.
  }
  writeStoredId(APP_NAV_KEYS.appItemId, null)
  writeStoredTab(APP_NAV_KEYS.analyticsTab, "call-transcripts")
  writeStoredTab(APP_NAV_KEYS.appTab, "analytics")
  window.dispatchEvent(new CustomEvent(COGS_NAV_RESTORE_EVENT))
}

/** The call to show, if a block asked for one. Read without clearing; `clearCallFocus` once shown. */
export function readCallFocus(): CallFocus | null {
  try {
    const v = JSON.parse(window.sessionStorage.getItem(FOCUS_KEY) ?? "null") as unknown
    if (v && typeof v === "object" && typeof (v as CallFocus).from === "number" && typeof (v as CallFocus).to === "number") return v as CallFocus
  } catch {
    // Fall through.
  }
  return null
}

export function clearCallFocus(): void {
  try {
    window.sessionStorage.removeItem(FOCUS_KEY)
  } catch {
    // Nothing to clear.
  }
}

/** The transcript that is this call: the one overlapping its span (a minute of slack), closest start first. */
export function matchCallFocus<T extends { from: number; to: number }>(list: readonly T[], focus: CallFocus): T | null {
  let best: T | null = null
  for (const t of list) {
    if (t.from > focus.to + 60_000 || t.to < focus.from - 60_000) continue
    if (!best || Math.abs(t.from - focus.from) < Math.abs(best.from - focus.from)) best = t
  }
  return best
}
