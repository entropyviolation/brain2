/**
 * lib/test-runs/record.ts — Keep one test run
 *
 * Sends the run whole to the disk archive (`lib/bim-flow/archive.ts`, kind `test-run`), the long record the Tests
 * page reads (`/lab/tests`). Fire and forget: a run that cannot be kept never stops the test. A run kept twice
 * under one id is read back as the newer one.
 */

import { archive } from "@/lib/bim-flow/archive"
import type { TestRun } from "./types"

export function recordTestRun(run: TestRun): void {
  try {
    archive("test-run", run)
  } catch {}
}
