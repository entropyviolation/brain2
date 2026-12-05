/**
 * lib/ingest/main-thread-busy.ts — How long the page's main thread was blocked while a step ran
 *
 * On 2026-12-05 the executor's write took 27–50 s in the app (with no model call) and under 1 s on the same vault in
 * Node. A step that waits and a step the page is too busy to run look the same on a Trace. This counts the browser's
 * long tasks (50 ms or more of blocked main thread) during the step, so the Trace can tell them apart. Where long
 * tasks are not reported (Node, Safari), `busyMs` is null.
 */

export async function withBusy<T>(run: () => Promise<T>): Promise<{ out: T; busyMs: number | null }> {
  const PO = typeof PerformanceObserver === "function" ? PerformanceObserver : null
  if (!PO || !(PO.supportedEntryTypes ?? []).includes("longtask")) return { out: await run(), busyMs: null }
  let busy = 0
  const seen = new PO((list) => {
    for (const e of list.getEntries()) busy += e.duration
  })
  try {
    seen.observe({ type: "longtask" })
  } catch {
    return { out: await run(), busyMs: null }
  }
  try {
    const out = await run()
    // Long tasks are reported after they end; take the ones still queued.
    for (const e of seen.takeRecords()) busy += e.duration
    return { out, busyMs: Math.round(busy) }
  } finally {
    seen.disconnect()
  }
}

/** " · main thread blocked 41.2 s", or "" under a second. */
export const busyNote = (ms: number | null): string => (ms != null && ms >= 1000 ? ` · main thread blocked ${(ms / 1000).toFixed(1)} s` : "")
