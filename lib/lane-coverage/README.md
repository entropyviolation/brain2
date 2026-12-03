# `lib/lane-coverage/` — What tests each BIM chat lane

_Last mapped: 2026-12-01_

The coverage map of `docs/AGENT_LAB_TEST_PROPOSAL.md` §1, computed (item 10 of §7). `laneCoverage` takes the lanes of
`lib/ingest/bim-lanes.ts`, every labelled real line, the unit test titles, the `bim-lane` swarm vote cases and the
newest scorecard, and returns one row per lane in the order a line meets them. Pure.

| Column | Read from |
|---|---|
| real | Labelled lines that name the lane: `expectedChatLane`, or an `expectedLane` kind only this lane takes (`KIND_LANES`, `exact`). Counted once per wording |
| via | Lines whose kind this lane shares ("shopping" is kitchen or grammar). The shape is tested, not the lane |
| unit | Test titles under the files and folders in `LANE_UNITS`; a shared file (`bim-chat.test.ts`) counts only titles that match |
| vote | `bim-lane` cases in `lib/swarm-vote/points.ts` |
| pass | Lane right on the newest scorecard: rows with `expectedChatLane` first, then the lane's own kinds, then (marked via) its shared kinds |
| red | No real line |

The kind-to-lane map and the unit paths are hand-kept here, from §1. A test checks every lane they name exists.

## Files

| File | Role |
|---|---|
| `coverage.ts` | `laneCoverage`, `LANE_UNITS`, `KIND_LANES`, `LANE_LABS`, `unitPaths`. Pure |
| `coverage.test.ts` | Real vs via, red, unit counts under a folder and in a shared file, vote, pass by lane, kind and via |

The page is the **Coverage** view of `/lab/bim-tests` (`components/Lab/BimTests/CoverageBoard.tsx`). The hub route
`/api/bim-lane-coverage` (`scripts/bim-tests-replay-api.mjs`, owner only) reads the labelled lines
(`data/bim-log-export/real-lines.labelled.jsonl`, `data/bim-test-sets/*.jsonl`), the test titles for the paths asked,
and the newest card in `data/bim-scorecards/`.

**Planned:** the Blueprint's `checks` field naming each lane's set and floor, so `LANE_UNITS` is read from the lane
owner instead of kept here; pass over time per lane.
