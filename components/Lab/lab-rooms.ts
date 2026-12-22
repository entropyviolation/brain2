/**
 * components/Lab/lab-rooms.ts — Every lab room that is not one agent's own page
 *
 * The Agents desk lists agents and opens each one's lab. These rooms have no row there, so they live in one
 * strip (`LabRooms` in `LabFrame.tsx`): the same doors on the desk and on every framed lab page. An agent's
 * own page (Critic, Lists helper, Overcome, …) stays on that agent's Open lab key.
 */

export const LAB_ROOM_GROUPS = ["Picture", "Bench", "Tests"] as const

export type LabRoomGroup = (typeof LAB_ROOM_GROUPS)[number]

export interface LabRoom {
  group: LabRoomGroup
  href: string
  name: string
  /** Desk tests look these up. */
  testId?: string
}

export const LAB_ROOMS: readonly LabRoom[] = [
  { group: "Picture", href: "/lab/self-image", name: "Self-image" },
  { group: "Picture", href: "/lab/thought-see", name: "Thought see" },
  { group: "Picture", href: "/lab/geniuses", name: "Geniuses" },
  { group: "Bench", href: "/lab/agents", name: "Agent bench", testId: "agents-open-bench" },
  { group: "Bench", href: "/lab/bim-flow", name: "BIM flow" },
  { group: "Bench", href: "/lab/big-models", name: "Big models" },
  { group: "Bench", href: "/lab/swarm-vote", name: "Swarm vote" },
  { group: "Bench", href: "/lab/swarm", name: "Swarm lab" },
  { group: "Bench", href: "/lab/idea-swarm", name: "Idea swarm" },
  { group: "Tests", href: "/lab/bim-tests", name: "Test runs", testId: "agents-open-test-runs" },
  { group: "Tests", href: "/lab/tests", name: "All tests", testId: "agents-open-all-tests" },
  { group: "Tests", href: "/lab/rule-ladder", name: "Rule ladder" },
]
