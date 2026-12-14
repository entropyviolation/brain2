/**
 * lib/operation-setup/hear.ts — Pull names, dates, people, vendors, and waiting out of a dump
 *
 * Pure. Nothing is written. A token is kept only when the words name it.
 */

import { readTodoItems } from "@/lib/ops-bimby/status"
import type { FileKind, Heard, StageOrder } from "./types"

const MONTH =
  "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?"

const NOT_A_PERSON = new Set(
  "gifts gift album release operation hub merch people notes files audio shop trip rooms software brief demos songs mix master current status buy board library deadlines phases home docs".split(
    " ",
  ),
)

const NOT_A_VENDOR = new Set("the a an my our this that it them me us some any one two".split(" "))

const SHOP = /\b(amazon|goodwill|etsy|ebay|bandcamp|ikea|target|thrift)\b/gi

function clean(s: string): string {
  return s.replace(/\s+/g, " ").replace(/^[\s,:;.-]+|[\s,:;.!-]+$/g, "").trim()
}

function titleWord(s: string): string {
  const t = clean(s)
  if (!t) return t
  return t[0]!.toUpperCase() + t.slice(1)
}

function unique(rows: string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const row of rows) {
    const key = row.toLowerCase()
    if (!row || seen.has(key)) continue
    seen.add(key)
    out.push(row)
  }
  return out
}

function peopleIn(text: string): string[] {
  const out: string[] = []
  for (const match of text.matchAll(/\b(?:for|with|to)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2})\b/g)) {
    const name = match[1]!
    const first = name.split(" ")[0]!.toLowerCase()
    if (NOT_A_PERSON.has(first) || NOT_A_PERSON.has(name.toLowerCase())) continue
    out.push(name)
  }
  return unique(out)
}

function vendorsIn(text: string): string[] {
  const out: string[] = []
  for (const match of text.matchAll(SHOP)) out.push(titleWord(match[1]!))
  for (const match of text.matchAll(/\b(?:from|at|via)\s+([A-Za-z][\w'&-]*(?:\s+or\s+[A-Za-z][\w'&-]*)*)/gi)) {
    for (const part of match[1]!.split(/\s+or\s+/i)) {
      const word = titleWord(part)
      if (!word || NOT_A_VENDOR.has(word.toLowerCase()) || word.length < 3) continue
      out.push(word)
    }
  }
  return unique(out)
}

function datesIn(text: string): string[] {
  const out: string[] = []
  for (const match of text.matchAll(new RegExp(String.raw`\b(?:${MONTH})\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s+\d{4})?`, "gi"))) {
    out.push(clean(match[0]))
  }
  for (const match of text.matchAll(/\b\d{4}-\d{2}-\d{2}\b/g)) out.push(match[0])
  return unique(out)
}

function waitingIn(text: string): string[] {
  const out: string[] = []
  for (const match of text.matchAll(/\bwaiting\s+(?:on|for)\s+([^.;\n]+)/gi)) {
    const line = clean(match[1]!)
    if (line) out.push(line)
  }
  return unique(out)
}

function todosIn(text: string): string[] {
  const match = /\bto[\s-]?do(?:\s+list)?\s*[:\-–—]\s*([\s\S]+)/i.exec(text)
  return match ? readTodoItems(match[1]!) : []
}

function fileKindOf(text: string): FileKind | null {
  if (/\b(?:audio|wav|mp3|aiff|demos?)\b/i.test(text) && /\b(?:audio|wav|mp3|aiff|files?|demos?)\b/i.test(text)) {
    if (/\b(?:audio|wav|mp3|aiff)\b/i.test(text) || /\bdemos?\b/i.test(text)) return "audio"
  }
  if (/\b(?:audio|wav|mp3|aiff)\b/i.test(text)) return "audio"
  if (/\b(?:photos?|images?|mockups?|png|jpe?g)\b/i.test(text)) return "image"
  if (/\bpdfs?\b/i.test(text)) return "pdf"
  if (/\bfiles?\b/i.test(text)) return "file"
  return null
}

function stagesOf(text: string): StageOrder | null {
  if (/\bno stages?\b/i.test(text)) return "none"
  if (/\bany order\b/i.test(text)) return "any"
  if (/\b(?:in order|then)\b/i.test(text)) return "ordered"
  return null
}

/** Names, dates, people-like tokens, vendors, and waiting phrases. No write. */
export function hear(text: string): Heard {
  const body = text.trim()
  const fileKind = fileKindOf(body)
  return {
    people: peopleIn(body),
    peopleMentioned: /\bpeople\b/i.test(body),
    vendors: vendorsIn(body),
    dates: datesIn(body),
    waiting: waitingIn(body),
    todos: todosIn(body),
    gifts: /\b(?:gifts?|presents?)\b/i.test(body),
    files: fileKind !== null,
    notes: /\bnotes?\b/i.test(body),
    fileKind,
    stages: stagesOf(body),
    travel: /\b(?:trip|flight|flights|hotel|travel|packing)\b/i.test(body),
  }
}

/** The operation's name, from "operation for …" / "release for …". */
export function operationName(text: string): string {
  const named = /\b(?:operation|hub|workshop|release)\s+for\s+(?:the\s+)?([^.\n]{2,80})/i.exec(text)
  if (named) return titleWord(clean(named[1]!))
  if (/\bmerch\b/i.test(text)) return "Merch"
  return "New operation"
}

export function statusParagraph(text: string): string {
  const body = text.trim().replace(/^(?:the\s+)?(?:current\s+)?status\s*(?:is|:)\s+/i, "")
  const sentence = clean(body.split(/(?<=\.)\s+/)[0] ?? body)
  return sentence.length > 280 ? `${sentence.slice(0, 277).replace(/\s+\S*$/, "")}…` : sentence
}
