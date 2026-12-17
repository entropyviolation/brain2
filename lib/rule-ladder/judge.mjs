/**
 * lib/rule-ladder/judge.mjs — Promote a Survived card to Trusted
 *
 * Slice R2 of `docs/RULE_LADDER_PLAN.md`. The nightly door leaves rung 1 where it is. A person, or a stronger
 * model on a night with no person, promotes it. A model move is marked `model` and never reads as a person.
 * The room must already allow Trusted (its rung is at least 2): a proposed skill stays until its own room accepts it.
 * Pure. The app's `/api/rule-ladder` and the door's tests both call this.
 */

/**
 * @param {{ cards?: Record<string, any> }} state
 * @param {{ id: string, by?: string }[]} picks
 * @param {string} nowIso
 * @returns {{ state: { at: string, cards: Record<string, any> }, moves: Array<{ id: string, name: string, kind: "judged", from: 1, to: 2, by: "person" | "model", why: string, cases: [] }> }}
 */
export function judgeSurvived(state, picks, nowIso) {
  const cards = { ...(state?.cards ?? {}) }
  const moves = []
  for (const pick of picks) {
    const h = cards[pick?.id]
    if (!h || h.goneAt || h.state === "retired" || h.rung !== 1 || h.storeRung < 2) continue
    const by = pick.by === "model" ? "model" : "person"
    cards[h.id] = { ...h, rung: 2 }
    moves.push({
      id: h.id,
      name: h.name,
      kind: "judged",
      from: 1,
      to: 2,
      by,
      why:
        by === "model"
          ? "A stronger model accepted it, seeing its evidence. Marked as a model; a person did not."
          : "A person accepted it, seeing its evidence.",
      cases: [],
    })
  }
  return { state: { ...state, at: nowIso, cards }, moves }
}
