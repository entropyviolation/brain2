/**
 * lib/filing-bimby/words.ts — Small word tools the Filing BIMBY's readers share (pure)
 *
 * Stretched words ("sooooo", "reallllly"), the clause cut, title case, the short forms people type
 * ("prac", "fig out", "nyc"), and a one-letter-off match so a typo finds a word filed today or a
 * person's name. No store, no model.
 */

/** "sooooo" → "so", "reallllly" → "really", "anddd" → "and". Runs of three or more letters become one, then two where the word wants it. */
export function destretch(text: string): string {
  return text
    .replace(/([a-z])\1{2,}/gi, "$1")
    .replace(/\brealy\b/gi, (w) => (w[0] === "R" ? "Really" : "really"))
    .replace(/\bal\b/gi, "all")
    .replace(/\bsoo?\b/gi, "so")
}

/** How hard a line pushes: stretched words, "really really", "asap", "!!". 0 to 3. */
export function pushOf(text: string): number {
  let n = 0
  if (/([a-z])\1{3,}/i.test(text)) n++
  if (/\b(?:really\s+(?:really|bad)|so\s+bad|asap|urgent|need\s+\w+\s+really|must)\b/i.test(destretch(text))) n++
  if (/!{2,}|\bomg+\b/i.test(text)) n++
  return Math.min(3, n)
}

/** Cut a chat line into clauses: sentences, "...", brackets, ";", new lines, and "but also" / "so i'm" joins. */
export function clausesOf(raw: string): string[] {
  const text = raw.replace(/\s+/g, " ").replace(/…/g, "...").trim()
  const out: string[] = []
  const push = (s: string) => {
    const t = s.replace(/^[\s,;:-]+|[\s,;-]+$/g, "").trim()
    if (t) out.push(t)
  }
  // A bracket is a clause of its own; the words around it are one clause again.
  const flat: string[] = []
  let rest = text
  for (let m = /\(([^()]*)\)/.exec(rest); m; m = /\(([^()]*)\)/.exec(rest)) {
    flat.push(rest.slice(0, m.index))
    flat.push(`\u0000${m[1]}`)
    rest = rest.slice(m.index + m[0].length)
  }
  flat.push(rest)
  let carry = ""
  for (const part of flat) {
    if (part.startsWith("\u0000")) {
      if (carry) out.push("\u0001" + carry)
      carry = ""
      push(part.slice(1))
      continue
    }
    carry += part
  }
  if (carry) out.push("\u0001" + carry)
  const final: string[] = []
  for (const c of out) {
    if (!c.startsWith("\u0001")) {
      final.push(c)
      continue
    }
    const pieces = c
      .slice(1)
      .split(/\.{2,}|(?<=[.?!])\s+|;\s*|\s+(?:but\s+also|and\s+also|anddd*|but)\s+|,?\s+so\s+(?=i'?m\b|im\b|i\s+)/i)
    for (const p of pieces) {
      const t = p.replace(/^[\s,;:-]+|[\s,;.!-]+$/g, "").trim()
      if (t) final.push(t)
    }
  }
  void push
  return final
}

/** "garden stuff" → "Garden stuff". Only the first letter of the phrase. */
export const capFirst = (s: string): string => (s ? s[0]!.toUpperCase() + s.slice(1) : s)

/** Every word capitalised: "pine street market" → "Pine Street Market". */
export const titleCase = (s: string): string => s.replace(/\b([a-z])([a-z']*)/g, (_, a: string, b: string) => a.toUpperCase() + b)

/** The short forms typed fast, read whole. Only whole words. */
const SHORT: [RegExp, string][] = [
  [/\bprac\b/gi, "practice"],
  [/\bfig out\b/gi, "figure out"],
  [/\bfig\b(?=\s+out)/gi, "figure"],
  [/\beur\b/gi, "Europe"],
  [/\bnyc\b/gi, "New York"],
  [/\b(?<!new\s)york\b/gi, "New York"],
  [/\bfam\b/gi, "family"],
  [/\brn\b/gi, "now"],
  [/\bcant\b/gi, "can't"],
  [/\bim\b/gi, "I'm"],
  [/\bisnt\b/gi, "isn't"],
  [/\bdont\b/gi, "don't"],
  [/\btheyre\b/gi, "they're"],
  [/\babt\b/gi, "about"],
  [/\bwanna\b/gi, "want to"],
  [/\bgotta\b/gi, "have to"],
]

export function unshort(text: string): string {
  let t = text
  for (const [re, to] of SHORT) t = t.replace(re, to)
  return t
}

/** Edit distance, capped: enough to say "one letter off". */
export function editDistance(a: string, b: string): number {
  if (a === b) return 0
  if (Math.abs(a.length - b.length) > 2) return 3
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0]!
    prev[0] = i
    for (let j = 1; j <= b.length; j++) {
      const keep = prev[j]!
      prev[j] = Math.min(prev[j]! + 1, prev[j - 1]! + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1))
      diag = keep
    }
  }
  return prev[b.length]!
}

/**
 * Mend a word one letter off a known word ("recipt" → "receipt" when "receipt" was filed today, "adaa" → "Ada").
 * Only words of four letters or more, and only to a word the person or the calendar already uses.
 */
export function mendWords(text: string, known: string[]): { text: string; fixed: [string, string][] } {
  const fixed: [string, string][] = []
  // Strict on purpose: no word list ships with the app, so a real word ("cart", "went", "black") must never
  // be "mended" into a name or a filed word. Five letters or more on both sides, one edit, the same first
  // letter, and never a plural of the other ("flight" / "flights").
  const dict = [...new Set(known.filter((k) => k.length >= 5))]
  const lower = new Set(dict.map((d) => d.toLowerCase()))
  const out = text.replace(/\b[A-Za-z][a-z]{4,}\b/g, (w) => {
    const lw = w.toLowerCase()
    if (lower.has(lw)) return w
    const near = [...new Set(dict.filter((d) => {
      const dl = d.toLowerCase()
      if (dl[0] !== lw[0] || dl === `${lw}s` || lw === `${dl}s` || dl === `${lw}es` || lw === `${dl}es`) return false
      return editDistance(lw, dl) === 1
    }).map((d) => d.toLowerCase()))]
    if (near.length !== 1) return w
    const to = dict.find((d) => d.toLowerCase() === near[0])!
    fixed.push([w, to])
    return to
  })
  return { text: out, fixed }
}

/** Clock for a reply or a line: "1:44pm". */
export function clock12(d: Date): string {
  const h = d.getHours()
  const m = d.getMinutes()
  return `${h % 12 || 12}:${String(m).padStart(2, "0")}${h < 12 ? "am" : "pm"}`
}

/** "1:44 PM" for a reply. */
export function clockSay(d: Date): string {
  return clock12(d).replace(/(am|pm)$/, (s) => ` ${s.toUpperCase()}`)
}

export const minutesBefore = (d: Date, min: number): Date => new Date(d.getTime() - min * 60_000)

/** YYYY-MM-DD, local. */
export function dayKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}

/** "HH:mm", 24-hour, for a card field. */
export const hhmm = (d: Date): string => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`

/** A clock said in a phrase: "noon", "midnight", "1:10", "1:10pm", "9 am". */
export const CLOCK_SAID = /\b(noon|midday|midnight|(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?)(?![\d:])/i

/**
 * The clock in a phrase as a time today, or yesterday for a done thing whose fixed clock is still ahead. With no am or pm, the hour is read as the one nearest the line:
 * in the past for a thing done ("until about 1:10" at 1:20 PM is 1:10 PM), ahead for a plan.
 */
export function clockSaid(phrase: string, now: Date, when: "past" | "ahead" = "past"): Date | null {
  const m = CLOCK_SAID.exec(phrase)
  if (!m) return null
  const slack = 10 * 60_000
  // A done thing with a fixed clock still ahead of now was yesterday's: "woke up at 2pm" said at 12:55 AM is
  // 2 PM yesterday, not a time to throw away. 2026-12-13.
  const day = (h: number, min: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, min)
  const fixed = (h: number, min: number) => {
    const d = day(h, min)
    if (when === "past" && d.getTime() > now.getTime() + slack) d.setDate(d.getDate() - 1)
    return d
  }
  const word = m[1]!.toLowerCase()
  if (word === "noon" || word === "midday") return fixed(12, 0)
  if (word === "midnight") return day(0, 0)
  const h = Number(m[2])
  const min = m[3] ? Number(m[3]) : 0
  if (h > 23 || min > 59) return null
  // A bare number with no colon and no am/pm is a count, not a clock ("3 tablets").
  if (!m[3] && !m[4]) return null
  const ap = m[4]?.toLowerCase().replace(/\./g, "")
  if (ap) return fixed((h % 12) + (ap === "pm" ? 12 : 0), min)
  if (h >= 13) return fixed(h, min)
  const a = day(h % 12, min)
  const b = day((h % 12) + 12, min)
  if (when === "past") return b.getTime() <= now.getTime() + slack ? b : a
  return a.getTime() >= now.getTime() - slack ? a : b
}

/** Up to the next quarter hour: 2:07 PM → 2:15 PM. */
export function quarterUp(d: Date): Date {
  const q = 15 * 60_000
  return new Date(Math.ceil(d.getTime() / q) * q)
}
