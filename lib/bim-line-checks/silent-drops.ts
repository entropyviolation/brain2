/**
 * lib/bim-line-checks/silent-drops.ts — Committed cases BIM keeps today as a plain Text log and nothing else
 *
 * A silent drop (`isPlainLogOnly` in `lib/bim-scorecard/fields.ts`): the turn's only write is a plain `event-log`
 * on the Text log pen, with no card and no other store changed. The words are kept; what the line asked for is not.
 * The replay test fails on a drop that is not listed here, and on a listed case that no longer drops ("remove it
 * from SILENT_DROPS"), so the list only shrinks. Measured 2026-12-04, code only, on the committed sets.
 */

export const SILENT_DROPS: Record<string, string> = {
  // S2: the "also" chain after "add … to shoppinglist" reads as no list at all.
  "s2-four-groceries": "four groceries kept as one plain log",
  // S3: the place and the hunger are lost; only the words are kept.
  "s3-show-hungry": "'at the show, hungry' is a plain log: no place, no intake",
  // S5: the two-day habit line is not checked off.
  "s5-hard-days-write": "'did required reading today and yesterday' is a plain log, no habit cell",
}
