/**
 * lib/bim-flow/tests-real.ts — Bench tests worded from the person's own BIM texts
 *
 * The tests themselves are private and never committed. They live in `data/private/bim-tests-real.ts`
 * (gitignored). `@private/bim-tests-real` resolves to that file when it exists (`next.config.mjs`,
 * `vitest.config.ts`) and to `tests-real.empty.ts` otherwise, so a clone builds with no real tests.
 */

export { REAL_TESTS } from "@private/bim-tests-real"
