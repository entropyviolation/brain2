/**
 * lib/recall-bimby/kinds.ts — The kinds of thing the Recall BIMBY can gather, and their word sheets
 *
 * Pure. A kind names a class of thing (merch), never one person's thing. Each kind has the words that say it
 * (`says`), and a sheet of pieces: a canonical name, a group, the words for it, and whether the word alone is
 * sure enough to count next to the topic's name (`strong`). A weak word ("lighter", "magnet") only counts in a
 * sentence that also says the kind, or in a list that does. A new kind is one more row.
 */

export interface PieceWord {
  /** Shown name: "Hoodies". */
  name: string
  group: string
  /** Matched on word edges, case ignored. Longest names are tried first, so "baby tee" wins over "tee". */
  re: RegExp
  /** Counts in a sentence that names only the topic ("Moth Parade poster"), not the kind. */
  strong: boolean
}

export interface RecallKind {
  id: string
  /** What the reply calls it: "merch". */
  label: string
  /** A sentence that says this kind. */
  says: RegExp
  /** The words a question may use for the kind ("merch pieces", "merch ideas"). */
  asked: RegExp
  pieces: readonly PieceWord[]
  /** Groups in the order the reply lists them. */
  groups: readonly string[]
}

const w = (name: string, group: string, words: string, strong = true): PieceWord => ({
  name,
  group,
  re: new RegExp(`\\b(?:${words})\\b`, "i"),
  strong,
})

const MERCH_PIECES: readonly PieceWord[] = [
  // Apparel. "baby tee" and "zip-up" before the plain shirt and hoodie words.
  w("Baby tees", "Apparel", "baby ?tees?|baby ?t-?shirts?"),
  w("Zip-ups", "Apparel", "zip[- ]?ups?|zip hoodies?"),
  w("T-shirts", "Apparel", "t-?shirts?|tshirts?|tees|shirts?"),
  w("Hoodies", "Apparel", "hoodies?|hoody"),
  w("Crewnecks", "Apparel", "crew ?necks?|sweatshirts?"),
  w("Baseball caps", "Apparel", "baseball caps?|dad hats?|trucker hats?|snap ?backs?"),
  w("Beanies", "Apparel", "beanies?"),
  w("Hats", "Apparel", "hats?"),
  w("Bandanas", "Apparel", "bandanas?|bandannas?"),
  w("Scarves", "Apparel", "scarf|scarves"),
  w("Miniskirts", "Apparel", "mini ?skirts?"),
  w("Socks", "Apparel", "socks"),
  w("Jerseys", "Apparel", "jerseys?"),
  // Things to carry or use.
  w("Tote bags", "Accessories", "tote ?bags?|totes?"),
  w("Lighters", "Accessories", "lighters?", false),
  w("Enamel pins", "Accessories", "enamel pins?|pin badges?"),
  w("Patches", "Accessories", "patch(?:es)?", false),
  w("Keychains", "Accessories", "key ?chains?|key ?rings?"),
  w("Lanyards", "Accessories", "lanyards?"),
  w("Phone cases", "Accessories", "phone cases?"),
  w("Mugs", "Accessories", "mugs?"),
  w("Koozies", "Accessories", "koozies?"),
  w("Rolling trays", "Accessories", "rolling trays?"),
  w("Buttons", "Accessories", "buttons", false),
  // Paper and print.
  w("Posters", "Paper and print", "posters?"),
  w("Postcards", "Paper and print", "post ?cards?"),
  w("Stickers", "Paper and print", "stickers?"),
  w("Tour book", "Paper and print", "tour ?books?"),
  w("Zines", "Paper and print", "zines?"),
  w("Prints", "Paper and print", "art prints?|prints", false),
  w("PR boxes", "Paper and print", "pr box(?:es)?|press kits?"),
  // Toys and objects.
  w("Plush", "Toys and objects", "plush(?:ies|y)?|webkinz\\w*|stuffed (?:animals?|toys?|fox(?:es)?)"),
  w("Tech decks", "Toys and objects", "tech ?decks?|finger ?boards?"),
  w("Disposable cameras", "Toys and objects", "disposable cameras?"),
  w("Magnets", "Toys and objects", "magnets?", false),
  // Music on things, a project of its own more often than not.
  // Not the shell's "cd /path".
  w("CDs", "Music", "cds?(?!\\s*[~/$])|compact discs?"),
  w("Vinyl", "Music", "vinyls?|lps?"),
  w("Cassettes", "Music", "cassettes?|tapes", false),
]

export const RECALL_KINDS: readonly RecallKind[] = [
  {
    id: "merch",
    label: "merch",
    says: /\bmerch(?:andise)?\b|\bswag\b/i,
    asked: /\bmerch(?:andise)?\b|\bswag\b/i,
    pieces: MERCH_PIECES,
    groups: ["Apparel", "Accessories", "Paper and print", "Toys and objects", "Music", "Named in a merch list"],
  },
]

/** The kind a question asks about, if any. */
export function kindAsked(text: string): RecallKind | null {
  return RECALL_KINDS.find((k) => k.asked.test(text)) ?? null
}
