/**
 * lib/filing-bimby/meds.ts — Medicines by name and by the short names people type (pure)
 *
 * A short name ("addy", "vyv") is a medicine only right after a taking word ("take another addy", "popped an
 * addie", "my 2nd addy"). Anywhere else it may be a person, so it is left to the people match.
 * Why (2026-12-09): "take another addy (2 total today)" was read as a to-do and a person named Addy.
 */

/** Full names, always a medicine. */
export const DRUG_NAMES = /\b(adderall|vyvanse|ritalin|concerta|ibuprofen|advil|tylenol|aleve|melatonin|xanax|klonopin|zoloft|lexapro|wellbutrin|benadryl|zyrtec|claritin|caffeine\s+pill|edible|gummy)\b/i

/** Short names and the medicine each means. */
const SLANG: [RegExp, string][] = [
  [/^(?:addy|addie|addies|addys|adderal)$/i, "Adderall"],
  [/^(?:vyv|vyvs|vyvance)$/i, "Vyvanse"],
  [/^(?:ibu|ibus|ibuprophen)$/i, "Ibuprofen"],
  [/^(?:melly|melatonins)$/i, "Melatonin"],
  [/^(?:benadryls)$/i, "Benadryl"],
]

/** Taking words a short name must follow: "take another", "popped a", "had my 2nd". */
const TAKING = /\b(?:take|taking|took|takin|pop|popped|popping|had|have|swallowed|dose\s+of)\s+(?:(?:my|an?|another|one|1|half|a\s+half|the|second|third|2nd|3rd|other)\s+){0,2}$/i

export interface DrugSaid {
  /** "Adderall" */
  name: string
  /** Where the word starts in the clause, and the word as said. */
  index: number
  word: string
  /** True for a short name. */
  slang: boolean
}

/** The medicine a clause names: a full name anywhere, or a short name right after a taking word. */
export function drugIn(clause: string): DrugSaid | null {
  const full = DRUG_NAMES.exec(clause)
  if (full) return { name: full[1]![0]!.toUpperCase() + full[1]!.slice(1).toLowerCase(), index: full.index, word: full[1]!, slang: false }
  for (const m of clause.matchAll(/\b[a-z]+\b/gi)) {
    const hit = SLANG.find(([re]) => re.test(m[0]))
    if (hit && TAKING.test(clause.slice(0, m.index))) return { name: hit[1], index: m.index!, word: m[0], slang: true }
  }
  return null
}

/** "2 total today", "that's 2 today", "2nd one today", "(3rd)": which dose of the day this is. */
export function doseOfDay(text: string): number | null {
  const m = /\b(\d)\s*(?:total|in\s+total|so\s+far)?\s*(?:today|for\s+the\s+day)\b|\b(\d)(?:st|nd|rd|th)\b(?:\s+(?:one|dose|today))?|\b(second|third|fourth)\b\s+(?:one|dose|today)/i.exec(text)
  if (!m) return null
  if (m[1]) return Number(m[1])
  if (m[2]) return Number(m[2])
  return { second: 2, third: 3, fourth: 4 }[m[3]!.toLowerCase() as "second"] ?? null
}

/** "another" with no count said: at least the second today. */
export const saysAnother = (clause: string): boolean => /\banother\b/i.test(clause)

export const ordinal = (n: number): string => `${n}${n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"}`
