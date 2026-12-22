/**
 * lib/bim-flow/archive.ts — Keep every BIM flow run on disk, whoever ran it
 *
 * The browser keeps a few runs in `localStorage` and drops the rest. Model runs
 * cost minutes, so each one is also sent to `/api/bim-flow-archive`, which
 * appends a line to `data/bim-flow-runs/YYYY-MM-DD.jsonl` (git-ignored). The
 * lab calls this for every model call, flow run, and test result, so a run
 * started by Claude while testing is kept like any other. The iPhone app sends
 * to the Mac hub it last reached. Fire and forget: a failed write never stops a run.
 */

import { isPhoneWebStorage } from "@/lib/phone-device"

export type ArchiveKind = "model-call" | "flow-run" | "test-result" | "suggestion-verdict" | "critic-verdict" | "route-verdict" | "where-verdict" | "trace" | "test-run" | "bimby-turn"

export function archive(kind: ArchiveKind, record: unknown): void {
  if (typeof fetch === "undefined" || typeof window === "undefined") return
  const body = JSON.stringify({ kind, record })
  const send = (base: string) =>
    void fetch(`${base}/api/bim-flow-archive`, { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: true }).catch(() => {})
  try {
    if (!isPhoneWebStorage()) return send("")
    // The iPhone app has no /api of its own: a relative post went nowhere, so no phone Trace reached the disk
    // archive (found 2026-12-02, when a whole evening of phone turns had no Trace to read). Send it to the Mac hub.
    void import("@/lib/phone-window")
      .then((m) => m.phoneHubRoute())
      .then((route) => {
        if (route.url) send(route.url.replace(/\/+$/, ""))
      })
      .catch(() => {})
  } catch {}
}
