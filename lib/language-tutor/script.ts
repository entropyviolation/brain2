/**
 * lib/language-tutor/script.ts — The alphabet, before anything else
 *
 * Japanese: hiragana, then the voiced marks, then katakana the same way.
 * Small-ya combinations stay on the chart and are not part of the gate.
 * Mandarin: pinyin initials, finals, and the four tones, then twenty
 * characters. French, Spanish, and Italian have no gate.
 *
 * A glyph is learned when it has been read and written. Read means the
 * face is showing and the reading is chosen. Write means the reading is
 * showing and the face is chosen.
 */

import type { CefrLevel } from "@/lib/widgets/language-levels"
import { needsScript, type TutorLang } from "@/lib/language-tutor/languages"
import { PINYIN_FINALS, PINYIN_INITIALS, PINYIN_TONES, type Sound } from "@/lib/language-tutor/sounds"

export type Drill = {
  id: string
  set: string
  /** The shape, spelling, or tone mark. */
  face: string
  /** What it says, or how the mouth makes it. */
  reading: string
  /** Spoken aloud. */
  say: string
  note: string
  /** Required before conversation, the twenty, and the exam, at A1. */
  gate: boolean
}

export type DrillChoice = { text: string; ok: boolean }

const GOJUON: [string, string, string][] = [
  ["あ", "ア", "a"], ["い", "イ", "i"], ["う", "ウ", "u"], ["え", "エ", "e"], ["お", "オ", "o"],
  ["か", "カ", "ka"], ["き", "キ", "ki"], ["く", "ク", "ku"], ["け", "ケ", "ke"], ["こ", "コ", "ko"],
  ["さ", "サ", "sa"], ["し", "シ", "shi"], ["す", "ス", "su"], ["せ", "セ", "se"], ["そ", "ソ", "so"],
  ["た", "タ", "ta"], ["ち", "チ", "chi"], ["つ", "ツ", "tsu"], ["て", "テ", "te"], ["と", "ト", "to"],
  ["な", "ナ", "na"], ["に", "ニ", "ni"], ["ぬ", "ヌ", "nu"], ["ね", "ネ", "ne"], ["の", "ノ", "no"],
  ["は", "ハ", "ha"], ["ひ", "ヒ", "hi"], ["ふ", "フ", "fu"], ["へ", "ヘ", "he"], ["ほ", "ホ", "ho"],
  ["ま", "マ", "ma"], ["み", "ミ", "mi"], ["む", "ム", "mu"], ["め", "メ", "me"], ["も", "モ", "mo"],
  ["や", "ヤ", "ya"], ["ゆ", "ユ", "yu"], ["よ", "ヨ", "yo"],
  ["ら", "ラ", "ra"], ["り", "リ", "ri"], ["る", "ル", "ru"], ["れ", "レ", "re"], ["ろ", "ロ", "ro"],
  ["わ", "ワ", "wa"], ["を", "ヲ", "o"], ["ん", "ン", "n"],
]

const VOICED: [string, string, string][] = [
  ["が", "ガ", "ga"], ["ぎ", "ギ", "gi"], ["ぐ", "グ", "gu"], ["げ", "ゲ", "ge"], ["ご", "ゴ", "go"],
  ["ざ", "ザ", "za"], ["じ", "ジ", "ji"], ["ず", "ズ", "zu"], ["ぜ", "ゼ", "ze"], ["ぞ", "ゾ", "zo"],
  ["だ", "ダ", "da"], ["ぢ", "ヂ", "ji"], ["づ", "ヅ", "zu"], ["で", "デ", "de"], ["ど", "ド", "do"],
  ["ば", "バ", "ba"], ["び", "ビ", "bi"], ["ぶ", "ブ", "bu"], ["べ", "ベ", "be"], ["ぼ", "ボ", "bo"],
  ["ぱ", "パ", "pa"], ["ぴ", "ピ", "pi"], ["ぷ", "プ", "pu"], ["ぺ", "ペ", "pe"], ["ぽ", "ポ", "po"],
]

const YOON_BASE: [string, string, string][] = [
  ["き", "キ", "k"], ["し", "シ", "sh"], ["ち", "チ", "ch"], ["に", "ニ", "n"],
  ["ひ", "ヒ", "h"], ["み", "ミ", "m"], ["り", "リ", "r"],
  ["ぎ", "ギ", "g"], ["じ", "ジ", "j"], ["び", "ビ", "b"], ["ぴ", "ピ", "p"],
]

const YOON_SMALL: [string, string, string][] = [
  ["ゃ", "ャ", "ya"], ["ゅ", "ュ", "yu"], ["ょ", "ョ", "yo"],
]

const KANA_NOTE: Record<string, string> = {
  shi: "Two strokes. The first is a curve down, the second a short sweep.",
  chi: "The first stroke is a curve, then a short cross.",
  tsu: "A small tick, then a long curve.",
  fu: "One stroke, like a loose knot. The sound is closer to hu.",
  wo: "The particle. Some charts write wo. The sound is o.",
  n: "One beat. The stroke is a small loop, not a Latin n.",
  fuu: "Closer to hu than to an English f.",
}

function kanaNote(reading: string): string {
  return KANA_NOTE[reading] ?? "One beat. Copy the shape, then hide it and choose it."
}

function kanaDrill(script: "hira" | "kata", glyph: string, reading: string, set: string, gate: boolean): Drill {
  return {
    id: `ja:${script}:${glyph}`,
    set,
    face: glyph,
    reading,
    say: glyph,
    note: kanaNote(reading),
    gate,
  }
}

function yoonReading(stem: string, small: string): string {
  const tail = small.slice(1)
  if (stem === "sh" || stem === "ch" || stem === "j") return stem + tail
  return stem + small
}

function buildKana(): Drill[] {
  const out: Drill[] = []
  for (const [hira, kata, reading] of GOJUON) {
    out.push(kanaDrill("hira", hira, reading, "hira", true))
    out.push(kanaDrill("kata", kata, reading, "kata", true))
  }
  for (const [hira, kata, reading] of VOICED) {
    out.push(kanaDrill("hira", hira, reading, "hira-voice", true))
    out.push(kanaDrill("kata", kata, reading, "kata-voice", true))
  }
  for (const [hira, kata, stem] of YOON_BASE) {
    for (const [smallH, smallK, smallReading] of YOON_SMALL) {
      const reading = yoonReading(stem, smallReading)
      out.push(kanaDrill("hira", hira + smallH, reading, "hira-yoon", false))
      out.push(kanaDrill("kata", kata + smallK, reading, "kata-yoon", false))
    }
  }
  return out
}

const HANZI: [string, string, number][] = [
  ["一", "yī", 1], ["二", "èr", 2], ["三", "sān", 3], ["人", "rén", 2], ["口", "kǒu", 3],
  ["日", "rì", 4], ["月", "yuè", 4], ["水", "shuǐ", 4], ["火", "huǒ", 4], ["木", "mù", 4],
  ["山", "shān", 3], ["女", "nǚ", 3], ["大", "dà", 3], ["小", "xiǎo", 3], ["中", "zhōng", 4],
  ["上", "shàng", 3], ["下", "xià", 3], ["天", "tiān", 4], ["子", "zǐ", 3], ["不", "bù", 4],
]

function fromSound(item: Sound, set: string, gate: boolean): Drill {
  return {
    id: item.id,
    set,
    face: item.symbol,
    reading: item.how,
    say: item.say,
    note: item.how,
    gate,
  }
}

function buildZh(): Drill[] {
  const tones = PINYIN_TONES.filter((item) => item.id !== "zh:tone:0")
  return [
    ...PINYIN_INITIALS.map((item) => fromSound(item, "initial", true)),
    ...PINYIN_FINALS.map((item) => fromSound(item, "final", true)),
    ...tones.map((item) => fromSound(item, "tone", true)),
    ...HANZI.map(([glyph, reading, strokes]) => ({
      id: `zh:hanzi:${glyph}`,
      set: "hanzi",
      face: glyph,
      reading,
      say: glyph,
      note: strokes === 1 ? "One stroke. Study the shape, then choose it from the reading." : `${strokes} strokes. Study the shape, then choose it from the reading.`,
      gate: true,
    })),
  ]
}

const DRILLS: Record<TutorLang, Drill[]> = {
  fr: [],
  es: [],
  it: [],
  zh: buildZh(),
  ja: buildKana(),
}

export function drillsFor(lang: TutorLang): Drill[] {
  return DRILLS[lang]
}

export function drillSets(lang: TutorLang): string[] {
  const seen: string[] = []
  for (const drill of DRILLS[lang]) if (!seen.includes(drill.set)) seen.push(drill.set)
  return seen
}

export function gateDrills(lang: TutorLang): Drill[] {
  return DRILLS[lang].filter((drill) => drill.gate)
}

export function readRef(id: string): string {
  return `${id}:read`
}

export function writeRef(id: string): string {
  return `${id}:write`
}

export function gateDone(lang: TutorLang, learned: ReadonlySet<string>): boolean {
  const need = gateDrills(lang)
  if (!need.length) return true
  return need.every((drill) => learned.has(readRef(drill.id)) && learned.has(writeRef(drill.id)))
}

/**
 * Talk, the twenty, and the exam wait on the alphabet only for a new script
 * at A1. A higher level, or a native language, is already past that door.
 */
export function practiceLocked(lang: TutorLang, level: CefrLevel, learned: ReadonlySet<string>, native = false): boolean {
  if (native || !needsScript(lang) || level !== "A1") return false
  return !gateDone(lang, learned)
}

function shuffle<T>(items: readonly T[], random: () => number): T[] {
  const next = [...items]
  for (let i = next.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    const swap = next[i]!
    next[i] = next[j]!
    next[j] = swap
  }
  return next
}

/** Four choices. The right one is in there once. `which` is what the learner picks. */
export function drillChoices(lang: TutorLang, item: Drill, which: "face" | "reading", random: () => number): DrillChoice[] {
  const pool = DRILLS[lang].filter((drill) => drill.set === item.set && drill.id !== item.id)
  const answer = item[which]
  const seen = new Set<string>([answer])
  const wrong: string[] = []
  for (const drill of shuffle(pool, random)) {
    const text = drill[which]
    if (seen.has(text)) continue
    seen.add(text)
    wrong.push(text)
    if (wrong.length === 3) break
  }
  const choices = shuffle([answer, ...wrong], random)
  return choices.map((text) => ({ text, ok: text === answer }))
}

/** The next gate item that is still missing a side, read before write. */
export function nextDrill(lang: TutorLang, learned: ReadonlySet<string>): { drill: Drill; side: "read" | "write" } | null {
  for (const drill of DRILLS[lang]) {
    if (!drill.gate) continue
    if (!learned.has(readRef(drill.id))) return { drill, side: "read" }
    if (!learned.has(writeRef(drill.id))) return { drill, side: "write" }
  }
  for (const drill of DRILLS[lang]) {
    if (drill.gate) continue
    if (!learned.has(readRef(drill.id))) return { drill, side: "read" }
    if (!learned.has(writeRef(drill.id))) return { drill, side: "write" }
  }
  return null
}
