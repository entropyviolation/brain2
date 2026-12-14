/**
 * lib/correct/words.ts — Content words, for matching a correction to the claims it touches (pure)
 *
 * "I don't drink coffee anymore" and the claim "I always drink coffee before noon" share `drink` and `coffe`. Words
 * that only say how you feel about a thing (love, like, want) or how sure you are (always, never, actually) are left
 * out, so "stop assuming I like hoodies" finds "I love hoodies". The stem is crude on purpose: it only has to make
 * "hoodies" and "hoodie", "drinking" and "drink" meet.
 */

const STOP = new Set(
  `i me my mine myself you your we our the a an to of and or but so for from with without by on in at as into onto
   is am are was were be been being do does did don't dont doesn't didn't not no nor any more anymore longer now just
   really actually always never ever usually often sometimes tend tends that this these those it its it's there here
   have has had having i've ive i'm im i'd id will would should could can can't cant get got stop stopped quit
   assume assuming assumed think thinking true only except when while during before after about all some much many
   very too also still yet again lot lots kind sort thing things stuff one ones`.split(/\s+/),
)

/** Words that say how you stand toward a thing, not what the thing is. */
const ATTITUDE = new Set(
  `love loves loved like likes liked enjoy enjoys enjoyed hate hates hated want wants wanted value values valued care
   cares cared prefer prefers preferred into obsessed mind need needs needed`.split(/\s+/),
)

export function stem(word: string): string {
  let w = word.toLowerCase().replace(/[’']/g, "")
  if (w.length > 4) w = w.replace(/(?:ing|ed|s)$/, "")
  if (w.length > 3) w = w.replace(/(?:ie|y|e|i)$/, "")
  return w
}

/** The content words of a line, stemmed, in order, without repeats. */
export function contentWords(text: string): string[] {
  const out: string[] = []
  for (const raw of text.toLowerCase().match(/[\p{L}\p{N}’']+/gu) ?? []) {
    const plain = raw.replace(/[’']/g, "'")
    if (STOP.has(plain) || STOP.has(plain.replace(/'/g, "")) || ATTITUDE.has(plain)) continue
    const s = stem(plain)
    if (s.length < 3 || out.includes(s)) continue
    out.push(s)
  }
  return out
}

/** Share of `topic`'s words that `text` has. 0 when the topic has none. */
export function overlap(topic: readonly string[], text: string): number {
  if (!topic.length) return 0
  const have = new Set(contentWords(text))
  return topic.filter((w) => have.has(w)).length / topic.length
}

/**
 * A line touches a topic when it has two thirds of the topic's words: the one word of a one-word topic, both of a
 * two-word topic ("drink coffee" does not touch "drink tea"), two of three.
 */
export function touches(topic: readonly string[], text: string): boolean {
  if (!topic.length) return false
  const have = new Set(contentWords(text))
  const hits = topic.filter((w) => have.has(w)).length
  return hits >= Math.max(1, Math.ceil((topic.length * 2) / 3))
}
