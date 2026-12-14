/**
 * lib/operation-setup/lesson.ts — A setup card's dismiss or correction, as an Experience
 *
 * `recordReaction` appends an Experience for the agent `operation-bimby`. That
 * store is the skill bank (`skillexp:`), not a vault row. Skills only change a
 * prompt, and this lane is code-only, so nothing here is injected and a skill
 * cannot create a panel.
 */

import { recordReaction } from "@/lib/skills/learn"
import type { Experience } from "@/lib/skills/types"

export const SETUP_AGENT_ID = "operation-bimby"

export function recordSetupDismiss(input: string, chose: string, storage?: Storage): Experience {
  return recordReaction(
    {
      agentId: SETUP_AGENT_ID,
      category: "operation-setup",
      input,
      chose,
      skillsUsed: [],
      severity: 2,
      should: "Do not set that up.",
    },
    [],
    storage,
  )
}

export function recordSetupCorrection(input: string, chose: string, should: string, storage?: Storage): Experience {
  return recordReaction(
    {
      agentId: SETUP_AGENT_ID,
      category: "operation-setup",
      input,
      chose,
      skillsUsed: [],
      severity: 1,
      should,
    },
    [],
    storage,
  )
}
