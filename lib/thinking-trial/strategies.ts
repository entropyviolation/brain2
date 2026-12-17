/**
 * lib/thinking-trial/strategies.ts — Five ways of thinking, as plain data
 *
 * The person picks two. One is assigned each day for a fortnight. These are
 * thinking practices, not Overcome tactics and not a bandit arm.
 */

export interface ThinkingStrategy {
  id: string
  name: string
  /** What the day asks, in our words. */
  line: string
}

export const THINKING_STRATEGIES: readonly ThinkingStrategy[] = [
  {
    id: "worry-postponement",
    name: "Worry postponement",
    line: "When a worry shows up, write it down and give it a later time.",
  },
  {
    id: "next-action",
    name: "Write the next action",
    line: "When you stall, write the next physical action, small enough to start.",
  },
  {
    id: "mental-contrasting",
    name: "Mental contrasting",
    line: "Name the wish, then the obstacle in you that stands in the way.",
  },
  {
    id: "self-compassion",
    name: "A self-compassion line",
    line: "When you stumble, one line: this is hard, and you can be kind about it.",
  },
  {
    id: "reframe-should",
    name: "Reframe a should",
    line: "Catch a should, and say the want or the fact under it.",
  },
] as const

const byId = new Map(THINKING_STRATEGIES.map((s) => [s.id, s]))

export function thinkingStrategy(id: string): ThinkingStrategy | undefined {
  return byId.get(id)
}
