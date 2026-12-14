/**
 * lib/selves/when.ts — A spoken period to a month: "last December", "spring", "March 2026", "3 months ago" (pure)
 *
 * For the Self-ask questions of §16. A bare month or season means the most recent one that has ended or begun
 * before the month in progress: in December 2026, "December" and "last December" are December 2025, and "spring"
 * is March 2026.
 */

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]
/** A season starts in this month (northern meteorological seasons; a setting is Planned). */
const SEASONS: Record<string, number> = { spring: 3, summer: 6, fall: 9, autumn: 9, winter: 12 }

export const PERIOD =
  /^(?:(?:in|back in|during|around|over|since)\s+)?(?:the\s+)?(?:(last|this)\s+)?(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec|spring|summer|fall|autumn|winter|month|year)(?:\s+(?:of\s+)?(\d{4}))?$|^(?:(?:about|around)\s+)?(a|one|two|three|four|five|six|\d{1,2})\s+(months?|years?)\s+ago$/i

const NUM: Record<string, number> = { a: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 }
const pad = (n: number) => String(n).padStart(2, "0")
const ym = (y: number, m: number) => {
  const d = new Date(y, m - 1, 1)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`
}

/** `YYYY-MM`, or null when the words are not a period. */
export function monthFromPhrase(phrase: string, now: Date): string | null {
  const p = phrase.trim().toLowerCase().replace(/[?.!]+$/, "").replace(/\s+/g, " ")
  const m = PERIOD.exec(p)
  if (!m) return null
  const y = now.getFullYear()
  const cur = now.getMonth() + 1
  if (m[4]) {
    const n = NUM[m[4]] ?? Number(m[4])
    return /^year/.test(m[5]!) ? ym(y - n, cur) : ym(y, cur - n)
  }
  const rel = m[1]
  const word = m[2]!
  const year = m[3] ? Number(m[3]) : null
  if (word === "month") return rel === "this" ? ym(y, cur) : ym(y, cur - 1)
  if (word === "year") return rel === "this" ? ym(y, 1) : ym(y - 1, cur)
  const month = SEASONS[word] ?? MONTHS.indexOf(word.slice(0, 3)) + 1
  if (year) return ym(year, month)
  if (rel === "this") return ym(y, month)
  // The most recent one before the month in progress. A season counts once it has begun.
  const seasonal = word in SEASONS
  return seasonal ? (month <= cur && !(month === cur && rel === "last") ? ym(y, month) : ym(y - 1, month)) : month < cur ? ym(y, month) : ym(y - 1, month)
}
