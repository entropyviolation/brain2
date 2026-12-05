/**
 * lib/bim-scorecard/gate-baseline.ts — The silent drops on the committed sets today, a ratchet that only shrinks
 *
 * A silent drop (`isSilentDrop` in `fields.ts`) is a line kept as a plain Text log and nothing else when it meant
 * more. `gate.test.ts` fails on a drop that is not listed here, and on a listed line that no longer drops ("remove
 * it from SILENT_DROP_BASELINE"). Keyed by the line's text, per set, LLM off and LLM on alike. Measured 2026-12-04,
 * with no model reachable (CI): the LLM-on turn falls back to the code lanes.
 */

export const SILENT_DROP_BASELINE: Record<"fixture" | "fixture-s1", Record<string, string>> = {
  fixture: {
    "take out trash": "a bare chore is a plain log, not a To Do",
    "g oat milk": "the `g` grocery shorthand is a plain log",
    "be able to tell bim i want to scroll less": "a Brain2 idea with no prefix is a plain log",
    "played guitar and exercised today and yesterday": "no habit cell for either day (empty vault: no habits to match)",
    "also just stretched.": "no habit cell (empty vault: no habits to match)",
    "oh what's up": "a greeting is logged, not answered",
    "The last time I saw my cousin was July 5th": "a last-seen fact is a plain log",
  },
  "fixture-s1": {
    "add sponge to shoppinglist also cinnamon also more spray bottles and disinfectant": "'shoppinglist' as one word and the 'also' chain: a plain log",
    "what do i have to do before Marilyn gets home": "a before question with no time told is a plain log",
    "i was working in photoshop so use screentime to see exactly when i stopped": "a Screen Time question with no blocks is a plain log",
    "hi whats up": "a greeting is logged, not answered",
    "to clean kitchen must figure out what to do about the mold in the wooden counter": "a Tidy chore is a plain log",
  },
}
