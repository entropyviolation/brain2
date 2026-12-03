/**
 * lib/bim-line-checks/known-misses.ts — Cases BIM fails today, by id, with the reason
 *
 * The replay test expects these to fail and every other case to pass. When a fix makes one pass, the test fails
 * with "fixed: remove it from KNOWN_MISSES": the list only shrinks. Measured 2026-12-01, code only, on the
 * committed sets: S2 2 of 10, S3 8 of 11, S5 4 of 5. `s3-cook-after-displaced` left the list the same day: the
 * kitchen lane now keeps it as a cooking idea, with no follow-through question.
 */

export const KNOWN_MISSES: Record<string, string> = {
  // S2: the Split BIMBY is not built. A line is filed whole, so the second part rides inside the first.
  "s2-habits-and-coffee": "the habit grammar reads 'habits),' as a habit name; nothing is checked off, coffee lost",
  "s2-two-texts": "one To Do holds both texts",
  "s2-pill-and-walk": "the pill is carded as intake; the walk ending is lost",
  "s2-card-and-money": "one To Do; the expense note is not kept",
  "s2-dentist-ortho": "one To Do holds both visits",
  "s2-list-and-tickets": "one To Do holds both",
  "s2-with-marilyn-list": "one Inbox item holds both, not a 'with Marilyn' list",
  "s2-four-groceries": "the 'also' chain is one grocery item, or a plain log",
  // S3: the question gate (`lib/ingest/bim-chat.ts`, `lib/follow-through/`) is being patched in another branch.
  "s3-asap-todo": "the stream card asks 'how much do you want to?' on an ASAP filing",
  "s3-show-hungry": "the location lane asks 'Which location for the show, hungry?'",
  "s3-ghee": "'feeling that…' opens the mood picker",
  // S5
  "s5-stop-feeling": "'stop …' runs the stop command ('Nothing was running.')",
}
