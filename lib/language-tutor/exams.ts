/**
 * lib/language-tutor/exams.ts — A level paper in the shape of the real exam
 *
 * The questions are the Language study placement bank: original items in the
 * format of DELF, DELE, CELI, HSK, or JLPT, never the exam's own wording.
 * One sitting is every item at one level, plus a short piece of writing.
 * Writing is half the marks. Half the marks is a pass, the same bar as DELF.
 * Eighty percent on a pass offers the next level. A fail offers the one below.
 */

import { FR_PLACEMENT } from "@/lib/language-study/placement/fr"
import { ES_PLACEMENT } from "@/lib/language-study/placement/es"
import { IT_PLACEMENT } from "@/lib/language-study/placement/it"
import { JA_PLACEMENT } from "@/lib/language-study/placement/ja"
import { shuffleChoices } from "@/lib/language-study/placement/scorer"
import type { PlacementBank } from "@/lib/language-study/placement/types"
import { ZH_PLACEMENT } from "@/lib/language-study/placement/zh"
import { clampGrade } from "@/lib/language-tutor/sentences"
import { stepCefr, type TutorLang } from "@/lib/language-tutor/languages"
import { examLevelName, LANGUAGE_EXAMS, type CefrLevel } from "@/lib/widgets/language-levels"

const BANKS: Record<TutorLang, PlacementBank> = {
  fr: FR_PLACEMENT,
  es: ES_PLACEMENT,
  it: IT_PLACEMENT,
  zh: ZH_PLACEMENT,
  ja: JA_PLACEMENT,
}

const WRITING: Record<TutorLang, Record<CefrLevel, string>> = {
  fr: {
    A1: "Présente-toi en deux ou trois phrases : ton prénom, ta ville, ce que tu aimes.",
    A2: "Raconte ta journée d'hier en quelques phrases.",
    B1: "Tu dois changer un rendez-vous. Écris un court message pour proposer un autre jour.",
    B2: "Le télétravail est-il toujours un progrès ? Donne ton avis, avec des raisons.",
    C1: "Une ville veut fermer son centre aux voitures. Présente les deux côtés, puis ta position.",
    C2: "Le mot « progrès » décrit-il encore quelque chose de réel ? Discute, avec des nuances.",
  },
  es: {
    A1: "Preséntate en dos o tres frases: tu nombre, tu ciudad y algo que te gusta.",
    A2: "Cuenta el día de ayer en unas frases.",
    B1: "Tienes que cambiar una cita. Escribe un mensaje corto para proponer otro día.",
    B2: "¿El teletrabajo es siempre un avance? Da tu opinión, con razones.",
    C1: "Una ciudad quiere cerrar el centro a los coches. Presenta las dos posturas y luego la tuya.",
    C2: "¿La palabra «progreso» nombra todavía algo real? Discútelo, con matices.",
  },
  it: {
    A1: "Presentati in due o tre frasi: il tuo nome, la tua città, una cosa che ti piace.",
    A2: "Racconta la giornata di ieri in qualche frase.",
    B1: "Devi spostare un appuntamento. Scrivi un breve messaggio per proporre un altro giorno.",
    B2: "Il lavoro da casa è sempre un progresso? Di' la tua, con delle ragioni.",
    C1: "Una città vuole chiudere il centro alle auto. Presenta le due posizioni e poi la tua.",
    C2: "La parola «progresso» nomina ancora qualcosa di reale? Discutine, con delle sfumature.",
  },
  zh: {
    A1: "用两三个句子介绍你自己：名字、城市、喜欢的东西。",
    A2: "用几个句子说说昨天。",
    B1: "你要改一个约会。写一条短消息，提出另一天。",
    B2: "在家工作一定是进步吗？写出你的看法和理由。",
    C1: "一座城市想让车不能进市中心。写出两边的理由，然后写出你的立场。",
    C2: "「进步」这个词现在还指某种真实的东西吗？请加以讨论，并写出其中的差别。",
  },
  ja: {
    A1: "なまえと、すんでいるところと、すきなものを、２つか３つのぶんでかいてください。",
    A2: "きのうのいちにちを、いくつかのぶんでかいてください。",
    B1: "やくそくのひをかえたいです。みじかいメッセージをかいて、べつのひをていあんしてください。",
    B2: "リモートワークはいつもいいことでしょうか。りゆうをつけて、いけんをかいてください。",
    C1: "としのちゅうしんをくるまがとおれなくするけいかくがあります。りょうほうのいけんと、じぶんのいけんをかいてください。",
    C2: "「しんぽ」ということばは、いまもなにかほんとうのものをさしているでしょうか。ちがいをふくめてろんじてください。",
  },
}

export const EXAM_PASS = 0.5

export type PaperItem = {
  id: string
  skill: string
  task: string
  passage?: string
  stem: string
  choices: string[]
  answer: number
  why: string
}

export type Paper = {
  lang: TutorLang
  level: CefrLevel
  examName: string
  levelName: string
  items: PaperItem[]
  writing: { prompt: string; worth: number }
}

export function buildLevelPaper(lang: TutorLang, level: CefrLevel, random: () => number = Math.random): Paper {
  const pool = BANKS[lang].questions.filter((question) => question.level === level)
  const items: PaperItem[] = pool.map((question) => {
    const shuffled = shuffleChoices(question, random)
    return {
      id: shuffled.id,
      skill: shuffled.skill,
      task: shuffled.task,
      ...(shuffled.passage ? { passage: shuffled.passage } : {}),
      stem: shuffled.stem,
      choices: shuffled.choices,
      answer: shuffled.answer,
      why: shuffled.why,
    }
  })
  return {
    lang,
    level,
    examName: LANGUAGE_EXAMS[lang].name,
    levelName: examLevelName(lang, level),
    items,
    writing: { prompt: WRITING[lang][level], worth: Math.max(items.length, 1) },
  }
}

export function writingPoints(grade: number, worth: number): number {
  return Math.round((clampGrade(grade) / 100) * worth)
}

export type PaperScore = {
  correct: number
  total: number
  percent: number
  passed: boolean
}

/**
 * `choices` lines up with `paper.items`. A missing choice is wrong.
 * `writing` is null when that half was not scored; it drops out of the total.
 */
export function scorePaper(paper: Paper, choices: readonly (number | null)[], writing: number | null): PaperScore {
  let correct = 0
  let total = 0
  paper.items.forEach((item, index) => {
    total += 1
    if (choices[index] === item.answer) correct += 1
  })
  if (writing != null) {
    const earned = Math.max(0, Math.min(paper.writing.worth, writing))
    total += paper.writing.worth
    correct += earned
  }
  const percent = total ? Math.round((correct / total) * 100) : 0
  return { correct, total, percent, passed: total > 0 && correct / total >= EXAM_PASS }
}

/** The level to offer after a paper. A high pass steps up. A fail steps down. */
export function suggestedLevel(sat: CefrLevel, passed: boolean, percent: number): CefrLevel {
  if (passed && percent >= 80) return stepCefr(sat, 1)
  if (!passed) return stepCefr(sat, -1)
  return sat
}
