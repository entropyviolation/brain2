/**
 * lib/ingest/bim-question-owner.ts — Questions the `today` lane must leave to `before` or `owed`
 *
 * "What do I have to do before Marilyn gets home", "how long do I have until he gets home" and "who do I
 * need to text back?" are the `before` and `owed` lanes' questions. The `today` lane sits ahead of both.
 * When the day's clock or the texts are gone it used to take them as `TODAY · ask fixed / ask matters /
 * ask dread` and answer the wrong thing ("Added: before marilyn gets home", "the day runs to 23:00").
 *
 * This is only the ownership test, in code: the lanes themselves decide what they can answer.
 * 2026-12-04 S1.
 */
import { readBeforeAsk } from "@/lib/before-bimby/parse"
import { parseOwedAsk } from "./bim-owed"

export function asksBeforeOrOwed(text: string): boolean {
  return !!readBeforeAsk(text) || parseOwedAsk(text)
}
