/**
 * lib/language-tutor/sounds.ts — How each language makes its noises
 *
 * A reference, not a quiz. The mouth notes are in English because a beginner
 * cannot yet read "round your lips" in the language. The example is in the
 * language, and it is what gets spoken aloud. Mandarin initials, finals, and
 * tones live here and are also the alphabet drills.
 */

import type { TutorLang } from "@/lib/language-tutor/languages"

export type Sound = {
  id: string
  symbol: string
  ipa: string
  how: string
  example: string
  say: string
}

export type SoundGroup = {
  id: string
  title: string
  reading?: string
  sounds: Sound[]
}

function sound(id: string, symbol: string, ipa: string, how: string, example: string, say = example): Sound {
  return { id, symbol, ipa, how, example, say }
}

const FR: SoundGroup[] = [
  {
    id: "vowels",
    title: "Voyelles",
    sounds: [
      sound("fr:a", "a", "a", "Like the a in father, but shorter. The mouth is open.", "chat"),
      sound("fr:i", "i", "i", "A tight ee. The lips are spread, and the tongue is high.", "vie"),
      sound("fr:ou", "ou", "u", "Oo, with the lips fully round. The tongue stays back.", "vous"),
      sound("fr:u", "u", "y", "Say ee, then round the lips hard without moving the tongue.", "tu"),
      sound("fr:e-acute", "é", "e", "Like ay in day, with no glide at the end. The lips stay spread.", "été"),
      sound("fr:e-grave", "è, ê", "ɛ", "The e in bed. The mouth is more open than for é.", "père"),
      sound("fr:e-mute", "e", "ə", "A short uh. In many words it almost disappears.", "le"),
      sound("fr:eu-closed", "eu", "ø", "Say é, then round the lips. The tongue does not move.", "peu"),
      sound("fr:eu-open", "eu, œu", "œ", "Say è, then round the lips. More open than peu.", "peur"),
      sound("fr:o-closed", "o, au, eau", "o", "A pure oh. The lips are round, and there is no glide.", "eau"),
      sound("fr:o-open", "o", "ɔ", "The aw in law, shorter, with the mouth more open.", "porte"),
    ],
  },
  {
    id: "nasal",
    title: "Voyelles nasales",
    sounds: [
      sound("fr:an", "an, en", "ɑ̃", "Say ah, and let the air out through the nose too. Do not say a consonant n.", "enfant"),
      sound("fr:on", "on", "ɔ̃", "Say oh through the nose. The n is not pronounced after it.", "nom"),
      sound("fr:in", "in, ain, ein", "ɛ̃", "Say eh through the nose.", "pain"),
      sound("fr:un", "un", "œ̃", "The open eu, through the nose. Many speakers now say it like in.", "un"),
    ],
  },
  {
    id: "consonants",
    title: "Consonnes",
    sounds: [
      sound("fr:r", "r", "ʁ", "Friction in the back of the throat, like a light gargle. Not an English r.", "rouge"),
      sound("fr:gn", "gn", "ɲ", "The ny in canyon, said as one sound.", "montagne"),
      sound("fr:y", "ill, y", "j", "The y in yes. After a vowel it is a glide, not a full syllable.", "fille"),
      sound("fr:h", "h", "", "Silent. It does not make a sound, and it does not block liaison.", "hôtel"),
      sound("fr:liaison", "liaison", "", "A silent final consonant is said when the next word starts with a vowel.", "vous avez", "vous avez"),
      sound("fr:final", "consonne finale", "", "Most final consonants are silent. c, r, f, and l are the ones often said.", "beaucoup"),
    ],
  },
]

const ES: SoundGroup[] = [
  {
    id: "vowels",
    title: "Vocales",
    sounds: [
      sound("es:a", "a", "a", "Ah, as in father. Short and pure. Do not slide into uh.", "casa"),
      sound("es:e", "e", "e", "Ay, without the y. The mouth barely moves.", "mesa"),
      sound("es:i", "i", "i", "A tight ee. It does not become ih.", "sí"),
      sound("es:o", "o", "o", "Oh, without a w at the end. The lips stay round.", "solo"),
      sound("es:u", "u", "u", "Oo. After q or g it is silent: que, gui.", "luna"),
    ],
  },
  {
    id: "consonants",
    title: "Consonantes",
    sounds: [
      sound("es:r", "r", "ɾ", "A single quick tap of the tongue on the ridge behind the teeth.", "pero"),
      sound("es:rr", "rr, r inicial", "r", "A trill. The tongue tip flutters. Word-initial r is this sound too.", "perro"),
      sound("es:n", "ñ", "ɲ", "Ny in canyon, one sound. The tongue stays on the ridge.", "niño"),
      sound("es:j", "j, ge, gi", "x", "A harsh h, from the back of the mouth. Like Scottish loch, softer in many places.", "jugo"),
      sound("es:ll", "ll, y", "ʝ", "A y, as in yes. In some places it is more like a j or a sh.", "calle"),
      sound("es:b", "b, v", "b / β", "The same sound. After a pause it is a soft b. Between vowels the lips barely meet.", "uva"),
      sound("es:d", "d", "d / ð", "A d after a pause. Between vowels, the tongue touches the teeth lightly, like the th in this.", "nada"),
      sound("es:h", "h", "", "Silent.", "hola"),
      sound("es:z", "z, ce, ci", "s / θ", "An s in Latin America. In most of Spain, a th as in thin.", "cinco"),
      sound("es:stress", "acento", "", "If a word ends in a vowel, n, or s, the stress is on the next-to-last syllable. A written accent wins.", "teléfono"),
    ],
  },
]

const IT: SoundGroup[] = [
  {
    id: "vowels",
    title: "Vocali",
    sounds: [
      sound("it:a", "a", "a", "Ah, open and pure.", "casa"),
      sound("it:i", "i", "i", "A tight ee.", "vino"),
      sound("it:u", "u", "u", "Oo, with round lips.", "luna"),
      sound("it:e-closed", "e chiusa", "e", "Ay, with no glide. The mouth is almost closed.", "sera"),
      sound("it:e-open", "e aperta", "ɛ", "Eh, as in bed. More open than the closed e.", "bello"),
      sound("it:o-closed", "o chiusa", "o", "Oh, with round lips and no glide.", "sole"),
      sound("it:o-open", "o aperta", "ɔ", "Aw, more open. The lips are less round.", "porta"),
    ],
  },
  {
    id: "consonants",
    title: "Consonanti",
    sounds: [
      sound("it:c", "c, ch", "k / tʃ", "Ca, co, cu are k. Ce and ci are ch, as in church. Chi and che are k.", "ciao"),
      sound("it:g", "g, gh", "g / dʒ", "Ga, go, gu are a hard g. Ge and gi are a j. Ghi and ghe are hard.", "gelato"),
      sound("it:sc", "sc", "sk / ʃ", "Sca, sco, scu are sk. Sce and sci are sh.", "pesce"),
      sound("it:gli", "gli", "ʎ", "Like lli in million, one sound. The tongue is wide on the ridge.", "famiglia"),
      sound("it:gn", "gn", "ɲ", "Ny in canyon, one sound.", "gnocchi"),
      sound("it:double", "doppie", "", "Hold the consonant longer. A double changes the word: note is notes, notte is night.", "notte"),
      sound("it:r", "r", "r", "A trill of the tongue tip. One tap is enough between vowels.", "rosso"),
      sound("it:h", "h", "", "Silent. It only marks that c or g stays hard.", "ho"),
    ],
  },
]

export const PINYIN_INITIALS: Sound[] = [
  sound("zh:b", "b", "p", "A soft b, with no puff of air. The English p in spot is close.", "波 bō", "波"),
  sound("zh:p", "p", "pʰ", "Like an English p, with a clear puff of air.", "坡 pō", "坡"),
  sound("zh:m", "m", "m", "An m. The lips meet.", "摸 mō", "摸"),
  sound("zh:f", "f", "f", "An f. The teeth touch the lower lip.", "佛 fó", "佛"),
  sound("zh:d", "d", "t", "A soft d, with no puff. The English t in stop is close.", "多 duō", "多"),
  sound("zh:t", "t", "tʰ", "Like an English t, with a puff of air.", "他 tā", "他"),
  sound("zh:n", "n", "n", "An n. The tongue tip touches the ridge.", "你 nǐ", "你"),
  sound("zh:l", "l", "l", "An l. The tongue tip touches the ridge and the air goes around it.", "了 le", "了"),
  sound("zh:g", "g", "k", "A soft g, with no puff. The English k in sky is close.", "哥 gē", "哥"),
  sound("zh:k", "k", "kʰ", "Like an English k, with a puff of air.", "可 kě", "可"),
  sound("zh:h", "h", "x", "A harsh h, like the ch in Scottish loch. More friction than an English h.", "喝 hē", "喝"),
  sound("zh:j", "j", "tɕ", "The tongue is flat against the teeth, and the sound is a tight jee, with no puff.", "鸡 jī", "鸡"),
  sound("zh:q", "q", "tɕʰ", "The same place as j, with a puff of air. Like chee, but the tongue stays flat.", "七 qī", "七"),
  sound("zh:x", "x", "ɕ", "A long hiss, like see, with the tongue flat against the teeth. Not an English sh.", "西 xī", "西"),
  sound("zh:zh", "zh", "ʈʂ", "Curl the tongue tip back. Like the j in juice, but farther back, and with no puff.", "知 zhī", "知"),
  sound("zh:ch", "ch", "ʈʂʰ", "The same curled tongue as zh, with a puff of air.", "吃 chī", "吃"),
  sound("zh:sh", "sh", "ʂ", "The same curled tongue, with no stop. Like shr, farther back than an English sh.", "是 shì", "是"),
  sound("zh:r", "r", "ʐ", "The same curled place, voiced. Not an English r. The tongue does not point at the teeth.", "日 rì", "日"),
  sound("zh:z", "z", "ts", "The tongue tip is on the teeth. Like the ds in kids, with no puff.", "字 zì", "字"),
  sound("zh:c", "c", "tsʰ", "The same place as z, with a puff. Like ts in cats.", "次 cì", "次"),
  sound("zh:s", "s", "s", "An s. The tongue tip is near the teeth.", "四 sì", "四"),
]

export const PINYIN_FINALS: Sound[] = [
  sound("zh:a", "a", "a", "Ah, open.", "啊 ā", "啊"),
  sound("zh:o", "o", "o", "Oh, with round lips. After b, p, m, f it is more like wo.", "喔 ō", "喔"),
  sound("zh:e", "e", "ɤ", "Uh, with the tongue back and the lips not round. Not the e in bed.", "鹅 é", "鹅"),
  sound("zh:i", "i", "i", "Ee. After z, c, s, zh, ch, sh, r it is a buzz, not a real ee.", "衣 yī", "衣"),
  sound("zh:u", "u", "u", "Oo. On a keyboard after j, q, x, the letter u is often ü.", "乌 ū", "乌"),
  sound("zh:v", "ü", "y", "Say ee, then round the lips. Type v on most keyboards. After j, q, x the dots are dropped.", "鱼 yú", "鱼"),
  sound("zh:ai", "ai", "ai", "Eye, said as one beat. Do not add a second syllable.", "爱 ài", "爱"),
  sound("zh:ei", "ei", "ei", "Ay, as in day, one beat.", "诶 ēi", "诶"),
  sound("zh:ao", "ao", "au", "Ow, as in now. The spelling is ao, the sound ends in oo.", "熬 áo", "熬"),
  sound("zh:ou", "ou", "ou", "Oh, then a quick oo.", "欧 ōu", "欧"),
  sound("zh:an", "an", "an", "Ah plus n. The n is a real consonant.", "安 ān", "安"),
  sound("zh:en", "en", "ən", "Uh plus n.", "恩 ēn", "恩"),
  sound("zh:ang", "ang", "ɑŋ", "Ah plus ng, as in sing. The ng is one sound.", "昂 áng", "昂"),
  sound("zh:eng", "eng", "əŋ", "Uh plus ng.", "灯 dēng", "灯"),
  sound("zh:ong", "ong", "ʊŋ", "Oo plus ng. The o is not a pure oh.", "中 zhōng", "中"),
  sound("zh:er", "er", "ɚ", "Like an American er. It is its own syllable.", "二 èr", "二"),
  sound("zh:ia", "ia", "ia", "Ee then ah, one beat.", "家 jiā", "家"),
  sound("zh:ie", "ie", "ie", "Ee then eh.", "姐 jiě", "姐"),
  sound("zh:iao", "iao", "iau", "Ee then ow.", "小 xiǎo", "小"),
  sound("zh:iu", "iu", "iou", "Ee then oh then oo. The o is easy to miss.", "六 liù", "六"),
  sound("zh:ian", "ian", "iɛn", "Ee then a tight an. The a is closer to eh.", "天 tiān", "天"),
  sound("zh:in", "in", "in", "Ee plus n.", "心 xīn", "心"),
  sound("zh:iang", "iang", "iɑŋ", "Ee plus ang.", "两 liǎng", "两"),
  sound("zh:ing", "ing", "iŋ", "Ee plus ng.", "明 míng", "明"),
  sound("zh:ua", "ua", "ua", "Oo then ah.", "花 huā", "花"),
  sound("zh:uo", "uo", "uo", "Oo then oh.", "说 shuō", "说"),
  sound("zh:uai", "uai", "uai", "Oo then eye.", "快 kuài", "快"),
  sound("zh:ui", "ui", "uei", "Oo then ay. The e is easy to miss.", "对 duì", "对"),
  sound("zh:uan", "uan", "uan", "Oo then an.", "乱 luàn", "乱"),
  sound("zh:un", "un", "uən", "Oo then un.", "春 chūn", "春"),
  sound("zh:uang", "uang", "uɑŋ", "Oo then ang.", "光 guāng", "光"),
  sound("zh:ue", "üe", "yɛ", "The rounded ee, then eh.", "月 yuè", "月"),
  sound("zh:iong", "iong", "iʊŋ", "Ee then ong.", "兄 xiōng", "兄"),
]

export const PINYIN_TONES: Sound[] = [
  sound("zh:tone:1", "mā", "˥", "High and level. Do not let it fall or rise.", "妈", "妈"),
  sound("zh:tone:2", "má", "˧˥", "Start in the middle and rise, like a question.", "麻", "麻"),
  sound("zh:tone:3", "mǎ", "˨˩˦", "Dip low, then rise. Before another dip it often only goes low.", "马", "马"),
  sound("zh:tone:4", "mà", "˥˩", "Start high and fall, short and sharp.", "骂", "骂"),
  sound("zh:tone:0", "ma", "˨", "Light and short. It borrows height from the syllable before it. Not one of the four tones.", "吗", "吗"),
]

const ZH: SoundGroup[] = [
  { id: "initials", title: "声母", reading: "shēngmǔ", sounds: PINYIN_INITIALS },
  { id: "finals", title: "韵母", reading: "yùnmǔ", sounds: PINYIN_FINALS },
  { id: "tones", title: "声调", reading: "shēngdiào", sounds: PINYIN_TONES },
]

const JA: SoundGroup[] = [
  {
    id: "mora",
    title: "モーラ",
    reading: "moora",
    sounds: [
      sound("ja:mora", "一拍", "", "Each kana is one beat of the same length. Do not stress one the way English does.", "あ", "あ"),
      sound("ja:small-tsu", "っ", "", "A beat of silence, then a tighter consonant. It is a whole beat, not just a pause.", "きって", "きって"),
      sound("ja:n", "ん", "ɴ", "A beat of its own. Before p, b, or m it sounds like m. Before t or d it sounds like n.", "ほん", "ほん"),
      sound("ja:long", "長音", "", "A long vowel is two beats: おかあさん is o-ka-a-sa-n. Do not rush the extra vowel.", "おかあさん", "おかあさん"),
    ],
  },
  {
    id: "hard",
    title: "むずかしいおと",
    reading: "muzukashii oto",
    sounds: [
      sound("ja:r", "ら行", "ɾ", "A quick flap. The tongue taps the ridge. It is not an English r and not an English l.", "らりるれろ", "らりるれろ"),
      sound("ja:wa", "は を", "", "The particle は is wa, not ha. The particle を is o, not wo. The letters elsewhere keep their own sounds.", "は を", "わたし"),
      sound("ja:pitch", "ピッチ", "", "Japanese uses pitch, not English stress. One place in the word drops. The meaning can change with the drop.", "はし", "はし"),
      sound("ja:fu", "ふ", "ɸ", "A soft f, closer to hu. The lips do not bite the way they do for an English f.", "ふ", "ふ"),
    ],
  },
]

const GROUPS: Record<TutorLang, SoundGroup[]> = { fr: FR, es: ES, it: IT, zh: ZH, ja: JA }

export function soundsFor(lang: TutorLang): SoundGroup[] {
  return GROUPS[lang]
}

export function soundById(lang: TutorLang, id: string): Sound | undefined {
  for (const group of GROUPS[lang]) {
    const found = group.sounds.find((item) => item.id === id)
    if (found) return found
  }
  return undefined
}
