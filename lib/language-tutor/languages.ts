/**
 * lib/language-tutor/languages.ts — The five tutor languages and their chrome
 *
 * French, Spanish, Italian, Mandarin, and Japanese. The room speaks the
 * language being learned. Mandarin and Japanese keep a reading under the
 * script until the alphabet gate is open, and a small reading after that for
 * Mandarin, because the first character set is not enough to read the room.
 * Romance languages are already in the Latin script, so they have no reading
 * line and no alphabet gate.
 */

import type { CefrLevel } from "@/lib/widgets/language-levels"
import { VOCAB_LANG_ENDONYM, VOCAB_LANG_SPEECH } from "@/lib/vocab-words"

export const TUTOR_LANGS = ["fr", "es", "it", "zh", "ja"] as const
export type TutorLang = (typeof TUTOR_LANGS)[number]

export function isTutorLang(value: unknown): value is TutorLang {
  return typeof value === "string" && (TUTOR_LANGS as readonly string[]).includes(value)
}

/** A new script: the alphabet (or pinyin, then a first character set) comes before talk. */
export function needsScript(lang: TutorLang): boolean {
  return lang === "zh" || lang === "ja"
}

export function tutorSpeechTag(lang: TutorLang): string {
  return VOCAB_LANG_SPEECH[lang]
}

export function tutorEndonym(lang: TutorLang): string {
  return VOCAB_LANG_ENDONYM[lang]
}

export type TutorPage = "home" | "letters" | "sounds" | "talk" | "twenty" | "exam" | "lesson"

export type CopyKey =
  | TutorPage
  | "score"
  | "streak"
  | "level"
  | "listen"
  | "again"
  | "next"
  | "check"
  | "send"
  | "retry"
  | "submit"
  | "correction"
  | "grade"
  | "voice"
  | "text"
  | "both"
  | "gloss"
  | "start"
  | "passed"
  | "failed"
  | "useLevel"
  | "modelDown"
  | "twentyHelp"
  | "twentyHold"
  | "lessonReady"
  | "write"
  | "read"
  | "study"
  | "drill"
  | "gotIt"
  | "locked"
  | "talkPlaceholder"
  | "you"
  | "tutor"
  | "worksheet"
  | "reveal"
  | "vocab"
  | "grammar"
  | "today"
  | "examHelp"
  | "writing"
  | "soundsHelp"
  | "lettersHelp"
  | "emptyTalk"
  | "right"
  | "wrong"
  | "paper"
  | "sitting"

const FR: Record<CopyKey, string> = {
  home: "Accueil",
  letters: "Lettres",
  sounds: "Sons",
  talk: "Conversation",
  twenty: "20 phrases",
  exam: "Examen",
  lesson: "Leçon",
  score: "Score",
  streak: "Série",
  level: "Niveau",
  listen: "Écouter",
  again: "Encore",
  next: "Suivant",
  check: "Vérifier",
  send: "Envoyer",
  retry: "Réécrire",
  submit: "Terminer",
  correction: "Correction",
  grade: "Note",
  voice: "Voix",
  text: "Texte",
  both: "Les deux",
  gloss: "Anglais",
  start: "Commencer",
  passed: "Réussi",
  failed: "Pas encore",
  useLevel: "Prendre ce niveau",
  modelDown: "Le tuteur ne répond pas.",
  twentyHelp: "Écris vingt phrases. Pas de dictionnaire, pas de traduction, pas d'aide. Écris ce que tu veux dire.",
  twentyHold: "La correction reste cachée pendant que tu réécris.",
  lessonReady: "Faire la leçon",
  write: "Écrire",
  read: "Lire",
  study: "Voir",
  drill: "S'entraîner",
  gotIt: "Entendu",
  locked: "D'abord l'alphabet.",
  talkPlaceholder: "Écris ici",
  you: "Moi",
  tutor: "Tuteur",
  worksheet: "Exercices",
  reveal: "Réponse",
  vocab: "Mots",
  grammar: "Grammaire",
  today: "Aujourd'hui",
  examHelp: "Une épreuve à ton niveau, sur le modèle de l'examen. Les questions sont écrites pour Brain2.",
  writing: "Écriture",
  soundsHelp: "Tous les sons, et comment les faire.",
  lettersHelp: "Lis, puis écris.",
  emptyTalk: "Dis bonjour.",
  right: "Juste",
  wrong: "Faux",
  paper: "Épreuve",
  sitting: "Passage",
}

const ES: Record<CopyKey, string> = {
  home: "Inicio",
  letters: "Letras",
  sounds: "Sonidos",
  talk: "Conversación",
  twenty: "20 frases",
  exam: "Examen",
  lesson: "Lección",
  score: "Puntos",
  streak: "Racha",
  level: "Nivel",
  listen: "Oír",
  again: "Otra vez",
  next: "Siguiente",
  check: "Comprobar",
  send: "Enviar",
  retry: "Reescribir",
  submit: "Terminar",
  correction: "Corrección",
  grade: "Nota",
  voice: "Voz",
  text: "Texto",
  both: "Las dos",
  gloss: "Inglés",
  start: "Empezar",
  passed: "Apto",
  failed: "Aún no",
  useLevel: "Usar este nivel",
  modelDown: "El tutor no contesta.",
  twentyHelp: "Escribe veinte frases. Sin diccionario, sin traducción, sin ayuda. Escribe lo que quieres decir.",
  twentyHold: "La corrección sigue oculta mientras reescribes.",
  lessonReady: "Hacer la lección",
  write: "Escribir",
  read: "Leer",
  study: "Ver",
  drill: "Practicar",
  gotIt: "Oído",
  locked: "Primero el alfabeto.",
  talkPlaceholder: "Escribe aquí",
  you: "Yo",
  tutor: "Tutor",
  worksheet: "Ejercicios",
  reveal: "Respuesta",
  vocab: "Palabras",
  grammar: "Gramática",
  today: "Hoy",
  examHelp: "Una prueba de tu nivel, con la forma del examen. Las preguntas están escritas para Brain2.",
  writing: "Escritura",
  soundsHelp: "Todos los sonidos, y cómo hacerlos.",
  lettersHelp: "Lee, y luego escribe.",
  emptyTalk: "Di hola.",
  right: "Bien",
  wrong: "Mal",
  paper: "Prueba",
  sitting: "Intento",
}

const IT: Record<CopyKey, string> = {
  home: "Inizio",
  letters: "Lettere",
  sounds: "Suoni",
  talk: "Conversazione",
  twenty: "20 frasi",
  exam: "Esame",
  lesson: "Lezione",
  score: "Punti",
  streak: "Serie",
  level: "Livello",
  listen: "Ascolta",
  again: "Ancora",
  next: "Avanti",
  check: "Controlla",
  send: "Invia",
  retry: "Riscrivi",
  submit: "Finisci",
  correction: "Correzione",
  grade: "Voto",
  voice: "Voce",
  text: "Testo",
  both: "Tutti e due",
  gloss: "Inglese",
  start: "Inizia",
  passed: "Promosso",
  failed: "Non ancora",
  useLevel: "Usa questo livello",
  modelDown: "Il tutor non risponde.",
  twentyHelp: "Scrivi venti frasi. Niente dizionario, niente traduzione, niente aiuto. Scrivi quello che vuoi dire.",
  twentyHold: "La correzione resta nascosta mentre riscrivi.",
  lessonReady: "Fare la lezione",
  write: "Scrivere",
  read: "Leggere",
  study: "Vedere",
  drill: "Esercitarsi",
  gotIt: "Capito",
  locked: "Prima l'alfabeto.",
  talkPlaceholder: "Scrivi qui",
  you: "Io",
  tutor: "Tutor",
  worksheet: "Esercizi",
  reveal: "Risposta",
  vocab: "Parole",
  grammar: "Grammatica",
  today: "Oggi",
  examHelp: "Una prova al tuo livello, nella forma dell'esame. Le domande sono scritte per Brain2.",
  writing: "Scrittura",
  soundsHelp: "Tutti i suoni, e come farli.",
  lettersHelp: "Leggi, poi scrivi.",
  emptyTalk: "Di' ciao.",
  right: "Giusto",
  wrong: "Sbagliato",
  paper: "Prova",
  sitting: "Tentativo",
}

/** Kana only, so the room is readable once hiragana and katakana are learned. */
const JA: Record<CopyKey, string> = {
  home: "はじめに",
  letters: "もじ",
  sounds: "おと",
  talk: "かいわ",
  twenty: "20ぶん",
  exam: "しけん",
  lesson: "レッスン",
  score: "てん",
  streak: "れんぞく",
  level: "レベル",
  listen: "きく",
  again: "もういちど",
  next: "つぎ",
  check: "こたえ",
  send: "おくる",
  retry: "かきなおす",
  submit: "おわる",
  correction: "ていせい",
  grade: "てん",
  voice: "こえ",
  text: "テキスト",
  both: "りょうほう",
  gloss: "えいご",
  start: "はじめる",
  passed: "ごうかく",
  failed: "まだ",
  useLevel: "このレベルにする",
  modelDown: "せんせいがいません。",
  twentyHelp: "20のぶんをかいてください。じしょはありません。だれもたすけません。いいたいことを、このことばでかいてください。",
  twentyHold: "かきなおしているあいだ、ていせいはみえません。",
  lessonReady: "レッスンをつくる",
  write: "かく",
  read: "よむ",
  study: "みる",
  drill: "れんしゅう",
  gotIt: "わかった",
  locked: "はじめに、ひらがなとカタカナ。",
  talkPlaceholder: "ここにかいてください",
  you: "わたし",
  tutor: "せんせい",
  worksheet: "ワーク",
  reveal: "こたえ",
  vocab: "ことば",
  grammar: "ぶんぽう",
  today: "きょう",
  examHelp: "このレベルのしけんです。もんだいはBrain2のためにかいてあります。",
  writing: "さくぶん",
  soundsHelp: "このことばのおとと、だし方。",
  lettersHelp: "よんで、それからかく。",
  emptyTalk: "こんにちは。",
  right: "せいかい",
  wrong: "まちがい",
  paper: "しけん",
  sitting: "かい",
}

const JA_READING: Record<CopyKey, string> = {
  home: "Hajime ni",
  letters: "Moji",
  sounds: "Oto",
  talk: "Kaiwa",
  twenty: "Nijuu bun",
  exam: "Shiken",
  lesson: "Ressun",
  score: "Ten",
  streak: "Renzoku",
  level: "Reberu",
  listen: "Kiku",
  again: "Mou ichido",
  next: "Tsugi",
  check: "Kotae",
  send: "Okuru",
  retry: "Kakinaosu",
  submit: "Owaru",
  correction: "Teisei",
  grade: "Ten",
  voice: "Koe",
  text: "Tekisuto",
  both: "Ryouhou",
  gloss: "Eigo",
  start: "Hajimeru",
  passed: "Goukaku",
  failed: "Mada",
  useLevel: "Kono reberu ni suru",
  modelDown: "Sensei ga imasen.",
  twentyHelp: "Nijuu no bun o kaite kudasai. Jisho wa arimasen. Dare mo tasukemasen.",
  twentyHold: "Kakinaoshite iru aida, teisei wa miemasen.",
  lessonReady: "Ressun o tsukuru",
  write: "Kaku",
  read: "Yomu",
  study: "Miru",
  drill: "Renshuu",
  gotIt: "Wakatta",
  locked: "Hajime ni, hiragana to katakana.",
  talkPlaceholder: "Koko ni kaite kudasai",
  you: "Watashi",
  tutor: "Sensei",
  worksheet: "Waaku",
  reveal: "Kotae",
  vocab: "Kotoba",
  grammar: "Bunpou",
  today: "Kyou",
  examHelp: "Kono reberu no shiken desu.",
  writing: "Sakubun",
  soundsHelp: "Kono kotoba no oto to, dashikata.",
  lettersHelp: "Yonde, sorekara kaku.",
  emptyTalk: "Konnichiwa.",
  right: "Seikai",
  wrong: "Machigai",
  paper: "Shiken",
  sitting: "Kai",
}

const ZH: Record<CopyKey, string> = {
  home: "首页",
  letters: "字母",
  sounds: "发音",
  talk: "对话",
  twenty: "二十句",
  exam: "考试",
  lesson: "课文",
  score: "分数",
  streak: "连续",
  level: "级别",
  listen: "听",
  again: "再来",
  next: "下一个",
  check: "检查",
  send: "发送",
  retry: "再写",
  submit: "完成",
  correction: "改正",
  grade: "分数",
  voice: "语音",
  text: "文字",
  both: "两者",
  gloss: "英语",
  start: "开始",
  passed: "通过",
  failed: "还没有",
  useLevel: "用这个级别",
  modelDown: "老师没有回答。",
  twentyHelp: "写二十个句子。不要词典，不要翻译，不要帮助。写下你想说的话。",
  twentyHold: "再写的时候，看不见改正。",
  lessonReady: "做课文",
  write: "写",
  read: "读",
  study: "看",
  drill: "练习",
  gotIt: "会了",
  locked: "先学拼音和汉字。",
  talkPlaceholder: "写在这里",
  you: "我",
  tutor: "老师",
  worksheet: "练习",
  reveal: "答案",
  vocab: "词语",
  grammar: "语法",
  today: "今天",
  examHelp: "这个级别的考试。题目是为 Brain2 写的。",
  writing: "写作",
  soundsHelp: "所有的音，怎么发。",
  lettersHelp: "先读，再写。",
  emptyTalk: "你好。",
  right: "对",
  wrong: "错",
  paper: "试卷",
  sitting: "一次",
}

const ZH_READING: Record<CopyKey, string> = {
  home: "shǒuyè",
  letters: "zìmǔ",
  sounds: "fāyīn",
  talk: "duìhuà",
  twenty: "èrshí jù",
  exam: "kǎoshì",
  lesson: "kèwén",
  score: "fēnshù",
  streak: "liánxù",
  level: "jíbié",
  listen: "tīng",
  again: "zàilái",
  next: "xià yí gè",
  check: "jiǎnchá",
  send: "fāsòng",
  retry: "zài xiě",
  submit: "wánchéng",
  correction: "gǎizhèng",
  grade: "fēnshù",
  voice: "yǔyīn",
  text: "wénzì",
  both: "liǎng zhě",
  gloss: "yīngyǔ",
  start: "kāishǐ",
  passed: "tōngguò",
  failed: "hái méiyǒu",
  useLevel: "yòng zhège jíbié",
  modelDown: "lǎoshī méiyǒu huídá.",
  twentyHelp: "Xiě èrshí gè jùzi. Bú yào cídiǎn, bú yào fānyì, bú yào bāngzhù.",
  twentyHold: "Zài xiě de shíhou, kàn bú jiàn gǎizhèng.",
  lessonReady: "zuò kèwén",
  write: "xiě",
  read: "dú",
  study: "kàn",
  drill: "liànxí",
  gotIt: "huì le",
  locked: "Xiān xué pīnyīn hé hànzì.",
  talkPlaceholder: "xiě zài zhèlǐ",
  you: "wǒ",
  tutor: "lǎoshī",
  worksheet: "liànxí",
  reveal: "dá'àn",
  vocab: "cíyǔ",
  grammar: "yǔfǎ",
  today: "jīntiān",
  examHelp: "Zhège jíbié de kǎoshì.",
  writing: "xiězuò",
  soundsHelp: "Suǒyǒu de yīn, zěnme fā.",
  lettersHelp: "Xiān dú, zài xiě.",
  emptyTalk: "nǐ hǎo.",
  right: "duì",
  wrong: "cuò",
  paper: "shìjuàn",
  sitting: "yí cì",
}

const COPY: Record<TutorLang, Record<CopyKey, string>> = { fr: FR, es: ES, it: IT, zh: ZH, ja: JA }

export function tutorCopy(lang: TutorLang, key: CopyKey): string {
  return COPY[lang][key]
}

/**
 * What a control shows. Before the script gate, Mandarin and Japanese lead
 * with the reading so the room can be used. After it, the script leads.
 * Mandarin keeps the reading underneath either way.
 */
export function tutorFace(lang: TutorLang, key: CopyKey, locked: boolean): { main: string; sub?: string } {
  const main = COPY[lang][key]
  if (lang === "ja") {
    const reading = JA_READING[key]
    return locked ? { main: reading, sub: main } : { main }
  }
  if (lang === "zh") {
    const reading = ZH_READING[key]
    return locked ? { main: reading, sub: main } : { main, sub: reading }
  }
  return { main }
}

const SKILL: Record<TutorLang, Record<string, string>> = {
  fr: { listening: "Oral", reading: "Écrit", grammar: "Grammaire", vocabulary: "Lexique" },
  es: { listening: "Oral", reading: "Lectura", grammar: "Gramática", vocabulary: "Léxico" },
  it: { listening: "Ascolto", reading: "Lettura", grammar: "Grammatica", vocabulary: "Lessico" },
  zh: { listening: "听力", reading: "阅读", grammar: "语法", vocabulary: "词语" },
  ja: { listening: "きく", reading: "よむ", grammar: "ぶんぽう", vocabulary: "ことば" },
}

export function skillLabel(lang: TutorLang, skill: string): string {
  return SKILL[lang][skill] ?? skill
}

/** One step up or down the ladder. Stays put at the ends. */
export function stepCefr(level: CefrLevel, dir: 1 | -1): CefrLevel {
  const ladder = ["A1", "A2", "B1", "B2", "C1", "C2"] as const
  const i = ladder.indexOf(level)
  const next = ladder[i + dir]
  return next ?? level
}
