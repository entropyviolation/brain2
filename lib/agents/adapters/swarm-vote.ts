/**
 * lib/agents/adapters/swarm-vote.ts — The Swarm vote, seen as a Blueprint
 *
 * A shared shape for any BIMBY with a closed tool list: BALLOTS (many small models) → TALLY (code) → REWORD (one model, only on a split).
 * Code: `lib/swarm-vote/`. Its lab is `/lab/swarm-vote`. It picks what to show and never writes.
 */

import type { Blueprint, NamedPipeline, PipelineStage } from "../blueprint"

export const SWARM_VOTE_HREF = "/lab/swarm-vote"
export const SWARM_VOTE_ID = "swarm-vote"

export const SWARM_VOTE_STAGES: PipelineStage[] = [
  { id: "ballots", label: "Ballots", cost: "local-model", does: "Asks every voter the same line in parallel. Each returns a ranked list of tools; anything off the closed list is dropped. A timeout votes with whoever answered." },
  { id: "tally", label: "Tally", cost: "code", does: "Merges the rankings by Borda count and reports agreement and margin. The verdict is clear (go to the plan), split (reword and keys) or empty (ask the person)." },
  { id: "reword", label: "Reword", cost: "local-model", does: "Only on a split. One mid-model call turns each surviving action into one imperative sentence, shown as a key. A click puts it back in the line box." },
]

export const SWARM_VOTE_PIPELINES: NamedPipeline[] = [
  { id: "vote-on-tool", name: "Which tool does this line mean", does: "Votes on a closed list of tools; used by the Lists BIMBY.", status: "built", stages: SWARM_VOTE_STAGES, asTool: "vote-on-tool" },
  { id: "vote-on-lane", name: "Which lane does this line belong to", does: "Votes at the BIM chat lane point. A line can be several jobs, so voters select every lane with a part of the line and the lanes at least half the voters listed survive. Tried in the lab only.", status: "built", stages: [
    { id: "ballots", label: "Ballots", cost: "local-model", does: "Each voter ranks the lanes, most fitting first, and may list more than one." },
    { id: "survivors", label: "Survivors", cost: "code", does: "Keeps the lanes listed by at least half the voters; the lane with most votes leads." },
    { id: "score", label: "Score", cost: "code", does: "On a labelled line, compares the selection with the right set: exact match, precision and recall." },
  ] },
  { id: "judge-output", name: "Is this output good", does: "Votes good or bad on a simulated BIMBY reply, in four tiers (plain, shorthand, context, subtle). The right/wrong wording is the same cases to test whether phrasing moves accuracy.", status: "built", stages: [
    { id: "ballots", label: "Ballots", cost: "local-model", does: "Each voter judges one reply against the line and any stated context." },
    { id: "tally", label: "Tally", cost: "code", does: "Merges the judgments; agreement tells how sure the crowd is." },
  ] },
  { id: "line-checks", name: "Line checks: split, ask, same person", does: "Three small yes/no vote points taken from the BIM line checks: split or whole, ask or file, same person. Tried in the lab only.", status: "built", stages: [
    { id: "ballots", label: "Ballots", cost: "local-model", does: "Voters answer the two-choice question for one line." },
    { id: "tally", label: "Tally", cost: "code", does: "Borda merge; a split goes to the person." },
  ] },
  { id: "replay-bench", name: "Replay bench", does: "Asks live voters once per labelled line, keeps the ballots, then replays them at 1, 3, 5, 10 and 20 voters as copies or mixed families. Reports Borda and plurality accuracy and how often a clear vote was right.", status: "built", stages: [
    { id: "collect", label: "Collect", cost: "local-model", does: "One live call per voter per labelled line; ballots are kept." },
    { id: "sweep", label: "Sweep", cost: "code", does: "Pure replay at each swarm size and pick order; re-scores when the tally rule moves, with no new calls." },
    { id: "store", label: "Store", cost: "code", does: "The run is kept in the test-run archive and shows at /lab/tests." },
  ] },
  { id: "swarm-size-lab", name: "Crowd vs one big judge", does: "Compares a crowd of small judges with one big one across swarm size, temperature and token cap, with charts and a per-user store.", status: "built", stages: [], plan: "lib/swarm-lab/" },
  { id: "confidence-escalation", name: "Confidence-driven escalation", does: "The bench scores one-then-climb: one resident voter, one climb when the margin is thin, then keys. Chat does not climb. Confidence-weighted voting stays off.", status: "planned", stages: [], plan: "docs/AGENT_COST_PLAN.md" },
  { id: "bench-from-own-lines", name: "Bench from my own lines", does: "Feed the replay bench from the person's recorded lines and the picks they made. A family where one voter matches the crowd is a candidate to freeze, by a person, into code or the gate.", status: "planned", stages: [], plan: "docs/BIMBY_IDEAS.md" },
  { id: "slot-voting", name: "Slot-by-slot voting", does: "Stays an experiment until a slot schema is worth voting on. Even then the lab votes. Chat does not.", status: "planned", stages: [], plan: "docs/BIMBY_IDEAS.md" },
]

export function swarmVoteBlueprint(): Blueprint {
  return {
    id: SWARM_VOTE_ID,
    name: "Swarm vote",
    owner: "house",
    rev: "1",
    purpose: "A reusable vote for any BIMBY with a closed tool list: several small models rank the tools for one line and code merges the rankings. It picks what to show and never writes.",
    senses: ["text"],
    memory: { reads: [], writes: [] },
    tools: [{ name: "vote-on-tool", writes: false }],
    skills: [],
    models: { ladders: {}, pinned: {}, localOnly: true },
    limits: { maxMs: 20000 },
    door: { proposes: [], surface: "swarm-vote" },
    checks: [],
    mind: { kind: "pipeline", stages: SWARM_VOTE_STAGES, pipelines: SWARM_VOTE_PIPELINES },
  }
}
