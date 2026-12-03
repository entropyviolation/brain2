/**
 * lib/tracking-helper/fill-ask.ts — "fill in tracking timeblocks for yesterday from all available info"
 *
 * Pure. The day is yesterday unless a day is named. A rundown of the day is the Recap BIMBY, not this.
 */

import { formatLocalDateKey } from "@/lib/date-utils"
import { readDay } from "@/lib/day-log-bimby/amend"

const FILL = /\b(?:fill(?:ing)?(?:\s+in)?|complete|reconstruct|back[\s-]?fill|propose|paint(?:\s+in)?)\b/i
const TARGET = /\b(?:time\s*blocks?|timeblocks?|tracking(?:\s+(?:data|blocks?|time|gaps?))?|activity(?:\s+blocks?)?)\b/i
const SOURCE_FILL = /\b(?:from|using|with)\b[\s\S]{0,80}\b(?:location|logs?|chat)\b/i
const NOT_HERE = /\b(?:master\s*log|day\s*log|daylog|week\s*log|grocery|list|lists|rundown|recap|re-cap|what\s+did\s+i\s+do|how\s+did\s+(?:my\s+)?day)\b/i

/** The day a line asks to fill Activity blocks for, or null when it is not that ask. */
export function readFillAsk(text: string, now = new Date()): string | null {
  const t = text.trim()
  if (t.length > 400 || t.length < 12) return null
  if (NOT_HERE.test(t) || !FILL.test(t)) return null
  if (!TARGET.test(t) && !SOURCE_FILL.test(t)) return null
  return readDay(t, now) ?? formatLocalDateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1))
}
