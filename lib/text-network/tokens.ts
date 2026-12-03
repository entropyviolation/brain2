/**
 * lib/text-network/tokens.ts — Words to concept ids for the text network
 *
 * Lowercase, drop stopwords and numbers, fold a word to a light lemma
 * ("laboratories" → "laboratory", "walked" → "walk"). A `[[wiki]]` title and a
 * `#tag` stay whole: each is one concept, whatever its words. No model, no
 * dictionary file: the rules below are small on purpose. An `@mention` is
 * whole too, and `build.ts` joins it to every word in its paragraph.
 */

/** English function words and fillers. A user exclude list adds to this. */
export const STOPWORDS: ReadonlySet<string> = new Set(
  `a about above across after again against all almost also although always am among an and another any anyone anything are aren around as at away
  back be became because become becomes been before being below between both but by
  came can cannot could couldn did didn do does doesn doing don done down during
  each either else enough etc even ever every everyone everything
  few for from further get gets getting go goes going gone got gotten had hadn has hasn have haven having he her here hers herself him himself his how however
  i if im in into is isn it its itself ive just
  last least less let lets like likely made make makes many may maybe me might mine more most mostly much must my myself
  near need needs neither never next no nobody none nor not nothing now of off often oh ok okay on once one only onto or other others otherwise our ours ourselves out over own
  per perhaps please put quite rather really
  said same say says see seem seemed seems seen several shall she should shouldn since so some somebody someone something sometimes somewhat soon still such sure
  take than that thats the their theirs them themselves then there therefore these they thing things think this those though through thus to together too toward towards
  under until up upon us use used uses using
  very via want wanted wants was wasn way we well went were weren what whatever when whenever where whether which while who whoever whole whom whose why will with within without won would wouldn
  yeah yes yet you your yours yourself yourselves
  dont cant wont isnt arent wasnt werent didnt doesnt hasnt havent hadnt shouldnt wouldnt couldnt youre theyre were weve theyve ill youll hell shell
  today tomorrow yesterday min mins hr hrs sec secs am pm etc mon tue tues wed thu thur thurs fri jan feb apr jun jul aug sep sept oct nov dec`.split(/\s+/).filter(Boolean),
)

/** Words that end in -s but are not plurals. */
const KEEP_S = new Set(
  `always perhaps news bus gas lens series species analysis basis crisis thesis axis this his hers its yes was has does is us plus status campus bonus virus focus chaos atlas canvas
  physics mathematics economics ethics politics genesis process access success address business class glass grass less loss boss cross dress mess miss kiss pass progress stress`.split(/\s+/),
)

const IRREGULAR: Record<string, string> = {
  children: "child",
  people: "person",
  men: "man",
  women: "woman",
  feet: "foot",
  teeth: "tooth",
  mice: "mouse",
  geese: "goose",
  ran: "run",
  ate: "eat",
  wrote: "write",
  written: "write",
  thought: "think",
  felt: "feel",
  knew: "know",
  known: "know",
  took: "take",
  taken: "take",
  gave: "give",
  given: "give",
  began: "begin",
  begun: "begin",
  slept: "sleep",
  spoke: "speak",
  spoken: "speak",
  found: "find",
  brought: "bring",
  bought: "buy",
  taught: "teach",
  left: "leave",
  kept: "keep",
  meant: "mean",
  met: "meet",
  sat: "sit",
  stood: "stand",
  understood: "understand",
  became: "become",
  spent: "spend",
  went: "go",
  made: "make",
  said: "say",
  told: "tell",
  heard: "hear",
  held: "hold",
  built: "build",
  better: "good",
  best: "good",
  worse: "bad",
  worst: "bad",
  data: "data",
}

const VOWEL = /[aeiou]/

// Stems that take a silent e back: "charged", "continued", "nursed". "og" stays: "cataloged".
const E_STEM = /(at|iz|bl|v|c|rg|ng|dg|ag|us|u|rs|ns)$/

/**
 * Base forms for one word, the rule's own pick first. Plural, past, and
 * -ing endings only. A known vocabulary (the words of the whole text) lets
 * `lemma` take the form that is really written somewhere, so "cataloged"
 * joins "catalog" and "charged" joins "charge".
 */
export function lemmaCandidates(word: string): string[] {
  const w = word.toLowerCase()
  if (IRREGULAR[w]) return [IRREGULAR[w]!]
  if (w.length <= 3 || KEEP_S.has(w)) return [w]
  if (w.endsWith("ies") && w.length > 4) return [`${w.slice(0, -3)}y`]
  if (/(ches|shes|xes|sses|zzes)$/.test(w)) return [w.slice(0, -2), w.slice(0, -1)]
  if (w.endsWith("ss") || w.endsWith("us") || w.endsWith("is")) return [w]
  if (w.endsWith("'s")) return [w.slice(0, -2)]
  if (w.endsWith("es") && w.length > 4) return [w.slice(0, -1), w.slice(0, -2)]
  if (w.endsWith("s") && w.length > 3) return [w.slice(0, -1)]
  if (w.endsWith("ied") && w.length > 4) return [`${w.slice(0, -3)}y`]
  const suffix = w.endsWith("ing") && w.length > 5 ? 3 : w.endsWith("ed") && w.length > 4 ? 2 : 0
  if (suffix) {
    const stem = w.slice(0, -suffix)
    if (!VOWEL.test(stem)) return [w]
    const single = /([b-df-hj-np-tv-z])\1$/.test(stem) && !/(ll|ss|zz)$/.test(stem) ? stem.slice(0, -1) : null
    const withE = `${stem}e`
    if (single) return [single, stem]
    return E_STEM.test(stem) ? [withE, stem] : [stem, withE]
  }
  return [w]
}

/**
 * A light lemma. With `vocab`, the first candidate that appears in it wins;
 * otherwise the rule's pick. It errs toward keeping the word, because a wrong
 * merge joins two concepts and a missed merge only leaves two near-twins.
 */
export function lemma(word: string, vocab?: ReadonlySet<string>): string {
  const options = lemmaCandidates(word)
  if (vocab) for (const o of options) if (vocab.has(o)) return o
  return options[0]!
}

export interface Token {
  /** Concept id: a lemma, `[[title]]`, `#tag`, or `@mention`. */
  id: string
  /** The form as written, for labels. */
  surface: string
}

const TOKEN = /\[\[[^[\]\n]+?\]\]|#[\p{L}\p{N}_/-]+|(?<![\p{L}\p{N}])@[\p{L}\p{N}_.-]*[\p{L}\p{N}]|[\p{L}][\p{L}\p{N}'’-]*/gu

/**
 * Concept tokens in one statement, in order. Stopwords, user excludes, and
 * words shorter than `minLength` are dropped. `[[A|alias]]` keeps the title.
 */
export function tokenize(
  text: string,
  exclude: ReadonlySet<string> = new Set(),
  minLength = 3,
  vocab?: ReadonlySet<string>,
): Token[] {
  const out: Token[] = []
  for (const m of text.matchAll(TOKEN)) {
    const raw = m[0]
    if (raw.startsWith("[[")) {
      const inner = raw.slice(2, -2)
      const title = inner.split("|")[0]!.split("#")[0]!.replace(/^[^:]*::/, "").trim()
      if (!title) continue
      const id = `[[${title.toLowerCase()}]]`
      if (exclude.has(id)) continue
      out.push({ id, surface: title })
      continue
    }
    if (raw.startsWith("@")) {
      const id = raw.toLowerCase()
      if (id.length < 2 || exclude.has(id)) continue
      out.push({ id, surface: raw })
      continue
    }
    if (raw.startsWith("#")) {
      // `#MultiWord` and `#multi_word` are one tag, as InfraNodus stores it.
      const id = raw.replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, "$1_$2").toLowerCase()
      if (id.length < 2 || exclude.has(id)) continue
      out.push({ id, surface: raw })
      continue
    }
    const word = raw.replace(/[’]/g, "'").replace(/^['-]+|['-]+$/g, "")
    const lower = word.toLowerCase()
    const flat = lower.replace(/'/g, "")
    if (flat.length < minLength) continue
    // A word with a digit in it is a code or a count ("e11", "3pm"), not a concept.
    if (/\d/.test(flat)) continue
    // A `-word` entry in the hide list takes that word off the stoplist ("-not" keeps "not").
    const unstopped = exclude.has(`-${flat}`)
    if (!unstopped && (STOPWORDS.has(flat) || STOPWORDS.has(lower))) continue
    const id = unstopped ? flat : lemma(lower, vocab)
    if (id.length < minLength || (!unstopped && STOPWORDS.has(id)) || exclude.has(id) || exclude.has(lower)) continue
    out.push({ id, surface: word })
  }
  return out
}

/** Every plain word in a text, lowercased: the vocabulary `lemma` checks against. */
export function vocabularyOf(texts: Iterable<string>): Set<string> {
  const out = new Set<string>()
  for (const text of texts) {
    for (const m of text.toLowerCase().matchAll(/\p{L}[\p{L}'’-]*/gu)) {
      const word = m[0].replace(/[’]/g, "'")
      // A stopword is never a base form: "notes" must not fold to "not".
      if (!STOPWORDS.has(word)) out.add(word)
    }
  }
  return out
}

/** Split a block of text into statements: sentences, kept short enough to scan. */
export function splitStatements(paragraph: string): string[] {
  return paragraph
    .split(/(?<=[.!?])\s+(?=[\p{Lu}\d"“[#])/u)
    .map((s) => s.trim())
    .filter(Boolean)
}
