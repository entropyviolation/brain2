import { it } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { sendToBim, useBimChatStore } from "@/lib/ingest/bim-chat"
import { useReportStore } from "@/lib/report-bimby/store"
import { useTaskStore } from "@/lib/task-store"
import { clearThread } from "@/lib/filing-bimby/thread"
import { clausesOf } from "@/lib/filing-bimby/words"
it("dbg", async () => {
  resetAllStores(); clearThread(); useBimChatStore.setState({ lines: [], busy: false, queued: 0 })
  console.log(JSON.stringify(clausesOf("Woke up a bit ago (Enjoying the new app) carl gave me 1 tylenol and i must finish my foxtide stuff but also he cant log in so im gonna fix that")))
  const a = await sendToBim("need a new cart really bad like gonna get one today", new Date(2026, 11, 4, 13, 45), { llm: false })
  console.log(a.route, a.reportId, Object.keys(useReportStore.getState().plans))
  const done = await sendToBim("done: Get a new cart", new Date(2026, 11, 4, 16, 3), { llm: false })
  console.log(done.route, done.text, useTaskStore.getState().tasks.map((t) => [t.description, t.completed]))
})
