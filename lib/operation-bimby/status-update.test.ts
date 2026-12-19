import { beforeEach, describe, expect, it } from "vitest"
import { peekUndoLabel, undoLastAction } from "@/lib/action-history"
import { getPhases } from "@/lib/operations"
import { TASK_STATUS_ATTR } from "@/lib/ops-bimby/task-status"
import { useTaskStore } from "@/lib/task-store"
import { resetAllStores } from "@/tests/test-utils"
import type { Task } from "@/lib/types"
import { tryOpsAsk } from "@/lib/ops-bimby/ask-run"
import { askOperationBimby } from "./run"
import { classifyPaste } from "./paste"
import { readRename } from "./rename"
import { planStatusUpdate, readStatusUpdate } from "./status-update"
import { BUDGET_ATTR, budgetListId } from "./status-update-apply"

const now = new Date(2026, 11, 18, 21, 0)

// Fiction: a lighthouse postcard shop, same shape as a real status update.
const UPDATE = `Lighthouse Reel status update (Dec 18)

The product

It's a web app that makes animated lighthouse postcards. A customer picks a lamp style and uploads a photo. Checkout is $12.99 through Stripe.

Done today

Code checks: the build, typecheck and lint all pass.
Security fix: a production build no longer falls back to the demo checkout. One gap: the new "shop closed" notice never actually appeared in testing.
Domain: bought lighthousereel.test. Its DNS is on Cloudflare.
Database: the schema is loaded and the keys are in .env.local.
Email (Resend): the sending domain is verified.
Stripe (test mode): connected to the sandbox. I tested a $12.99 checkout and cancelled it.
Vercel: the project is saved, but it never deployed. Deploying stopped at an emailed code.
Hosting decision: you picked Cloudflare Workers on the paid plan, $5 a month.

Where things stand in this folder right now

The Cloudflare move hasn't started here. There's no OpenNext adapter or wrangler config yet.
There's a risk with the move: sharp, the image library, can't run on Cloudflare Workers. It needs a replacement.
.env.local has STRIPE_WEBHOOK_SECRET. That value can't be real yet, because the webhook needs the live site.

Next: the Cloudflare move

Add the OpenNext Cloudflare adapter and config, and deal with sharp.
Build and test in Cloudflare's local runtime.
You: create a Cloudflare account, pay for the $5 plan and sign in.
Deploy and connect lighthousereel.test.
Add the Stripe webhook for its 5 events.

Still needed before real money

Stripe activation (you): business details, ID and bank account. Then switch to the live key.
Style and model: pick the winners from the comparison and set the style flag. Both are on the defaults.

After launch (optional)

Turnstile bot check. Every free preview costs real money.

Monthly cost so far: $5 for Cloudflare, plus previews and Stripe fees.

also include itemized total costs so far and expected costs breakdown

Yes, I'll add a cost section. I'll mark unknown amounts as "check".

Spent so far

Domain (lighthousereel.test): check your registrar receipt. Usually about $10–12 a year.
Cloudflare: $0 so far. The $5 plan isn't bought yet.
Total: the domain plus preview spend.

Fixed monthly costs going forward

Item\tCost\tNotes
Cloudflare Workers, paid plan\t$5 a month\tThe plan you chose.
Supabase\t$0 now, $25 a month on Pro\tFree plan has about 1 GB.
Total\tabout $6 a month now\tMore if you outgrow the free plans.

Cost per customer (estimates)

Free preview: one image, roughly $0.15 each.
Stripe fee: 2.9% + $0.30 per charge, about $0.68 on a $12.99 order.

Two things I noticed in the code while checking costs

Lamp style licence: the glow pass uses a model whose licence is non-commercial. Either confirm the hosted version allows selling, or turn that pass off before real orders.`

function todo(id: string, description: string, extra: Partial<Task> = {}): Task {
  return { id, description, stage: "list", createdAt: now, completed: false, lists: ["op-list-op1"], ...extra }
}

beforeEach(() => {
  resetAllStores()
  const op: Task = {
    id: "op1",
    description: "lighthouse postcards",
    type: "operation",
    stage: "clarified",
    createdAt: now,
    completed: false,
    lists: [],
    notes: "Old pinned info.",
    attributes: { stage: "planning", taskListId: "op-list-op1", operationBrief: "Sell lamp postcards by the solstice." },
  }
  useTaskStore.setState({
    tasks: [
      op,
      todo("t-domain", "Pick the name and domain"),
      todo("t-checkout", "Stripe checkout"),
      todo("t-open", "Open Stripe, Meta Business and Pixel, Resend"),
      todo("t-model", "Pick the winning model"),
      todo("t-vercel", "Vercel"),
      todo("t-posters", "Print the window posters"),
    ],
    lists: [{ id: "op-list-op1", name: "lighthouse postcards", createdAt: now } as never],
  })
})

const task = (id: string) => useTaskStore.getState().tasks.find((row) => row.id === id)!
const byTitle = (title: string) => useTaskStore.getState().tasks.find((row) => row.description === title)

describe("reading a status update", () => {
  it("is a status update, not a plan", () => {
    expect(classifyPaste(UPDATE)).toBe("status")
  })

  it("reads each section and keeps chatter out", () => {
    const u = readStatusUpdate(UPDATE, now)
    expect(u.name).toBe("Lighthouse Reel")
    expect(u.date).toBe("2026-12-18")
    expect(u.sections.map((s) => s.role)).toEqual(["title", "info", "done", "state", "next", "needed", "later", "cost", "cost", "cost", "issues"])
    expect(u.chatter).toHaveLength(2)
    const names = u.costs.map((c) => c.name)
    expect(names).toEqual(["Domain (lighthousereel.test)", "Cloudflare", "Cloudflare Workers, paid plan", "Supabase", "Free preview", "Stripe fee"])
    expect(u.costs[0]).toMatchObject({ status: "check", low: 10, high: 12, cadence: "year", kind: "spent" })
    expect(u.costs[2]).toMatchObject({ amount: "$5 a month", status: "expected", kind: "monthly", cadence: "month" })
    expect(u.costs[5]).toMatchObject({ amount: "2.9% + $0.30 per charge", cadence: "per charge" })
    expect(u.costNotes.some((n) => /about \$6 a month/.test(n))).toBe(true)
  })

  it("plans ticks, blocks, to-dos by phase, and risks on their step", () => {
    const u = readStatusUpdate(UPDATE, now)
    const p = planStatusUpdate(u, useTaskStore.getState().tasks.filter((t) => t.id !== "op1").map((t) => ({ id: t.id, title: t.description, done: false })))
    expect(p.ticks.map((t) => t.id).sort()).toEqual(["t-checkout", "t-domain"])
    expect(p.partial.map((t) => t.id)).toContain("t-open")
    expect(p.blocked[0]).toMatchObject({ id: "t-vercel" })
    expect(p.decisions).toHaveLength(1)
    const step1 = p.todos.find((t) => t.title.startsWith("Add the OpenNext"))!
    expect(step1.phase).toBe("The Cloudflare move")
    expect(step1.extra.join(" ")).toMatch(/sharp/)
    expect(p.todos.find((t) => t.title.startsWith("Add the Stripe webhook"))!.extra.join(" ")).toMatch(/STRIPE_WEBHOOK_SECRET/)
    expect(p.todos.find((t) => t.title.startsWith("Create a Cloudflare account"))!.yours).toBe(true)
    expect(p.todos.find((t) => t.title.startsWith("Style and model"))!.sameAs).toBe("t-model")
    expect(p.todos.find((t) => t.from === "gap")!.title).toMatch(/^Security fix gap: the new "shop closed" notice/)
  })
})

describe("filing a status update in the BIMBY tab", () => {
  it("writes each part to its place in one undo step, and adds nothing the second time", async () => {
    const reply = await askOperationBimby({ operationId: "op1", thread: [], said: UPDATE, now })
    expect(reply.by).toBe("code")
    expect(task("t-domain").completed).toBe(true)
    expect(task("t-domain").completedCertainty).toBe("estimated")
    expect(task("t-checkout").completed).toBe(true)
    expect(task("t-posters").completed).toBe(false)
    expect(task("t-open").completed).toBe(false)
    expect(task("t-open").noteLog?.some((n) => n.text.startsWith("Progress (Dec 18): Email (Resend)"))).toBe(true)
    expect(task("t-vercel").attributes?.[TASK_STATUS_ATTR]).toBe("Blocked")
    expect(useTaskStore.getState().lists.find((l) => l.id === "op-list-op1")?.itemAttributes?.some((a) => a.id === TASK_STATUS_ATTR)).toBe(true)
    expect(task("t-model").noteLog?.some((n) => n.text.startsWith("Needed (Dec 18): Style and model"))).toBe(true)

    const phases = getPhases("op1", useTaskStore.getState().tasks).map((p) => p.description)
    expect(phases).toEqual(["The Cloudflare move", "Before real money", "After launch (optional)"])
    const adapter = byTitle("Add the OpenNext Cloudflare adapter and config, and deal with sharp")!
    expect(adapter.lists).toContain("op-list-op1")
    expect(adapter.noteLog?.some((n) => /sharp, the image library/.test(n.text))).toBe(true)
    expect(byTitle("Turnstile bot check")).toBeTruthy()
    expect(byTitle("Pick the winning model")?.id).toBe("t-model")
    expect(useTaskStore.getState().tasks.filter((t) => /Style and model/.test(t.description))).toHaveLength(0)

    const budget = useTaskStore.getState().tasks.filter((t) => (t.lists ?? []).includes(budgetListId("op1")))
    expect(budget.map((t) => t.description)).toContain("Cloudflare Workers, paid plan")
    expect(budget.find((t) => t.description === "Cloudflare Workers, paid plan")!.attributes?.[BUDGET_ATTR.low]).toBe(5)
    expect(budget.every((t) => t.type === "item")).toBe(true)

    const op = task("op1")
    expect(op.attributes?.stage).toBe("active")
    expect(String(op.attributes?.operationBrief)).toMatch(/^Dec 18: \d+ done\./)
    expect(op.notes).toMatch(/Where things stand/)
    expect(op.noteLog?.some((n) => n.text.startsWith("Status update (Dec 18)\nLighthouse Reel status update"))).toBe(true)
    expect(op.noteLog?.some((n) => n.text.startsWith("Brief before the Dec 18 update:\nSell lamp postcards"))).toBe(true)
    expect(op.noteLog?.some((n) => n.text.startsWith("Info before the Dec 18 update:\nOld pinned info."))).toBe(true)
    expect(op.noteLog?.some((n) => n.text.startsWith("Decision (Dec 18): Hosting decision"))).toBe(true)
    expect(op.noteLog?.some((n) => n.text.startsWith("Costs (Dec 18)"))).toBe(true)
    expect(op.timeLogs?.find((l) => l.activityLabel === "Status update")?.notes).toMatch(/Code checks/)
    expect(op.attributes?.linkedListIds).toContain(budgetListId("op1"))
    expect(reply.choices?.[0]?.label).toBe("Rename to Lighthouse Reel")

    const count = useTaskStore.getState().tasks.length
    const again = await askOperationBimby({ operationId: "op1", thread: [], said: UPDATE, now })
    expect(again.text).toMatch(/already filed/)
    expect(useTaskStore.getState().tasks.length).toBe(count)

    expect(peekUndoLabel()).toBe("Operation BIMBY: status update on lighthouse postcards")
    undoLastAction()
    expect(task("t-domain").completed).toBe(false)
    expect(byTitle("Turnstile bot check")).toBeUndefined()
    expect(useTaskStore.getState().lists.some((l) => l.id === budgetListId("op1"))).toBe(false)
    expect(task("op1").notes).toBe("Old pinned info.")
  })

  it("answers what it has cost and what is next from what the update filed", async () => {
    await askOperationBimby({ operationId: "op1", thread: [], said: UPDATE, now })

    const spent = await askOperationBimby({ operationId: "op1", thread: [], said: "how much have we spent so far?", now })
    expect(spent.by).toBe("code")
    expect(spent.text).toMatch(/^Spent so far: nothing with a real amount yet, plus 1 to check \(Domain \(lighthousereel\.test\)\)\./)
    expect(spent.text).toMatch(/Free so far: Cloudflare\./)
    expect(spent.text).toMatch(/adds about \$10–\$12/)
    expect(spent.text).toMatch(/Monthly going forward: about \$5 a month now, up to \$30 if the free plans run out\./)
    expect(spent.text).toMatch(/- Stripe fee: 2\.9% \+ \$0\.30 per charge/)
    expect(spent.cites?.[0]).toMatch(/^B\d+$/)

    const time = await askOperationBimby({ operationId: "op1", thread: [], said: "how much time have I spent on this?", now })
    expect(time.text).not.toMatch(/Spent so far/)

    const next = await askOperationBimby({ operationId: "op1", thread: [], said: "what are the next steps?", now })
    expect(next.by).toBe("code")
    const lines = next.text.split("\n")
    expect(lines[0]).toBe("Next, from the Dec 18 update: The Cloudflare move")
    expect(lines[1]).toBe("1. Add the OpenNext Cloudflare adapter and config, and deal with sharp")
    expect(lines).toContain("Then Before real money")
    expect(lines).toContain("2. Pick the winning model")
    expect(lines).toContain("1. Stripe activation: business details, ID and bank account")
    expect(lines).toContain("Then After launch (optional)")
    expect(next.text).toMatch(/Also open from that update:\n- Security fix gap/)
    expect(next.text).toMatch(/Blocked: Vercel\./)
    expect(next.text).not.toMatch(/Print the window posters/)
  })

  it("renames the operation, and Undo puts the name back", async () => {
    const reply = await askOperationBimby({ operationId: "op1", thread: [], said: "Change the name of the operation to 'Lighthouse Reel'", now })
    expect(reply.text).toMatch(/Renamed/)
    expect(task("op1").description).toBe("Lighthouse Reel")
    expect(useTaskStore.getState().lists.find((l) => l.id === "op-list-op1")?.name).toMatch(/Lighthouse Reel/)
    undoLastAction()
    expect(task("op1").description).toBe("lighthouse postcards")
  })
})

describe("renaming from BIM chat", () => {
  it("renames the operation named, and leaves other renames alone", () => {
    const reply = tryOpsAsk("rename lighthouse postcards to Lighthouse Reel", now)
    expect(reply?.route).toBe("OPS · rename · code")
    expect(task("op1").description).toBe("Lighthouse Reel")
    expect(tryOpsAsk("rename the kitchen list to Pantry", now)).toBeNull()
    undoLastAction()
    expect(task("op1").description).toBe("lighthouse postcards")
  })
})

describe("reading a rename", () => {
  it("reads the shapes people say", () => {
    expect(readRename("Change the name of the operation to 'Lighthouse Reel'")).toEqual({ to: "Lighthouse Reel" })
    expect(readRename("rename this operation to \"Lighthouse Reel\"")).toEqual({ to: "Lighthouse Reel" })
    expect(readRename("rename it to Lighthouse Reel or something like that")).toEqual({ to: "Lighthouse Reel" })
    expect(readRename("rename lighthouse postcards to lighthouse reel")).toEqual({ from: "lighthouse postcards", to: "lighthouse reel" })
    expect(readRename("rename the operation lighthouse postcards to Lighthouse Reel")).toEqual({ from: "lighthouse postcards", to: "Lighthouse Reel" })
    expect(readRename("the lamp is done")).toBeNull()
  })
})
