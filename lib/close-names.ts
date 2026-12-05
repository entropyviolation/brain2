/**
 * lib/close-names.ts — the names of your closest people, kept out of the public repo.
 *
 * A few readers need to know a name is a person, not food or a thing to buy ("pick up Carl at 5"). Those names
 * come from `.env.local` (gitignored), never from source:
 *
 *   NEXT_PUBLIC_BRAIN2_CLOSE_NAMES=carl,lynn
 *   NEXT_PUBLIC_BRAIN2_FOLDER_ACTIVITIES=carl/foxtide=Foxtide work
 *   NEXT_PUBLIC_BRAIN2_APP_ACTIVITIES=instagram=scrolling;photoshop=Foxtide work
 *
 * Tests set stand-ins from the approved example list in `vitest.config.ts`. Examples in code and docs use that
 * list too (`.cursor/rules/example-people.mdc`).
 *
 * Planned (2026-12-05): Brain2 is meant for more than one person now. A `NEXT_PUBLIC_` value is baked into the
 * build and is the same for every user of it, so these should come from each person's own People rows.
 * `docs/PEOPLE_AND_KEYS.md` → Trusted circle first.
 */

const split = (raw: string | undefined, sep: string) =>
  (raw ?? "").split(sep).map((s) => s.trim()).filter(Boolean)

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

/** Lowercase first names, e.g. `["carl"]`. Empty when none are set. */
export const CLOSE_NAMES: string[] = split(process.env.NEXT_PUBLIC_BRAIN2_CLOSE_NAMES, ",").map((s) => s.toLowerCase())

/** Matches any close name as a whole word, or nothing when none are set. */
export const CLOSE_NAME_WORD: RegExp = CLOSE_NAMES.length
  ? new RegExp(`\\b(?:${CLOSE_NAMES.map(escape).join("|")})\\b`, "i")
  : /(?!)/

/** Matches a line that starts with a close name. */
export const CLOSE_NAME_LEAD: RegExp = CLOSE_NAMES.length
  ? new RegExp(`^(?:${CLOSE_NAMES.map(escape).join("|")})\\b`, "i")
  : /(?!)/

/** "carl" → "Carl" for every close name in the text. */
export function capitalizeCloseNames(text: string): string {
  if (!CLOSE_NAMES.length) return text
  return text.replace(new RegExp(`\\b(?:${CLOSE_NAMES.map(escape).join("|")})\\b`, "gi"), (w) => w[0]!.toUpperCase() + w.slice(1).toLowerCase())
}

/** Folders that always mean one activity: `path=Activity` pairs joined by ";". */
export const FOLDER_ACTIVITIES: { label: string; needle: string; activity: string }[] = split(
  process.env.NEXT_PUBLIC_BRAIN2_FOLDER_ACTIVITIES,
  ";",
).flatMap((pair) => {
  const [path, activity] = pair.split("=").map((s) => s.trim())
  return path && activity ? [{ label: path, needle: path.toLowerCase(), activity }] : []
})

/**
 * App names that always mean one activity, for this install only: `needle=Activity`
 * pairs joined by ";". `needle` is matched inside the pen name, so `photoshop`
 * hits "Adobe Photoshop 2026". Empty when unset, so another install does not
 * inherit them.
 */
export const APP_ACTIVITIES: { needle: string; activity: string }[] = split(
  process.env.NEXT_PUBLIC_BRAIN2_APP_ACTIVITIES,
  ";",
).flatMap((pair) => {
  const eq = pair.indexOf("=")
  if (eq <= 0) return []
  const needle = pair.slice(0, eq).trim().toLowerCase()
  const activity = pair.slice(eq + 1).trim()
  return needle.length >= 4 && activity ? [{ needle, activity }] : []
})
