/**
 * lib/report-bimby/store.ts — The plans BIM has proposed from reports, kept on this device
 *
 * A chat line points at a plan by id (`BimLine.reportId`). The plan lives here so a field edit or an
 * accept updates the card without rewriting the transcript. Per device in `localStorage`
 * (`bimchat-reports`, no `brain2-` prefix), like the transcript itself. Oldest plans drop past `KEEP`, but a plan
 * with a change still waiting is kept (to `KEEP_WAITING`), so the Approve and Tidy up boards never lose one.
 */
import { create } from "zustand"
import { createJSONStorage, persist } from "zustand/middleware"
import type { EffectStatus, ReportPlan } from "./types"

const KEEP = 40
/** Plans with a change still waiting are kept past `KEEP`, up to this many in all. */
const KEEP_WAITING = 400

type State = {
  plans: Record<string, ReportPlan>
  order: string[]
  put: (plan: ReportPlan) => void
  setField: (planId: string, effectId: string, key: string, value: string) => void
  setStatus: (planId: string, effectId: string, status: EffectStatus, result?: string) => void
  addComment: (planId: string, effectId: string, text: string) => void
  /** Take changes off a plan (moved to Tidy up, or no longer true). A Tidy up plan left with none goes. */
  removeEffects: (planId: string, effectIds: string[]) => void
}

const waiting = (plan: ReportPlan | undefined) => !!plan?.effects.some((e) => e.status === "pending" || e.status === "failed")

const mapEffect = (plan: ReportPlan, effectId: string, fn: (e: ReportPlan["effects"][number]) => ReportPlan["effects"][number]): ReportPlan => ({
  ...plan,
  effects: plan.effects.map((e) => (e.id === effectId ? fn(e) : e)),
})

export const useReportStore = create<State>()(
  persist(
    (set) => ({
      plans: {},
      order: [],
      put: (plan) =>
        set((s) => {
          const order = [...s.order.filter((id) => id !== plan.id), plan.id]
          const plans = { ...s.plans, [plan.id]: plan }
          // Past KEEP, the oldest decided plans go first; a plan still waiting stays until KEEP_WAITING.
          let extra = order.length - KEEP
          for (const id of [...order]) {
            if (extra <= 0) break
            if (waiting(plans[id]) && order.length <= KEEP_WAITING) continue
            order.splice(order.indexOf(id), 1)
            delete plans[id]
            extra--
          }
          return { plans, order }
        }),
      setField: (planId, effectId, key, value) =>
        set((s) => {
          const plan = s.plans[planId]
          if (!plan) return s
          return {
            plans: { ...s.plans, [planId]: mapEffect(plan, effectId, (e) => ({ ...e, fields: e.fields.map((f) => (f.key === key ? { ...f, value } : f)) })) },
          }
        }),
      addComment: (planId, effectId, text) =>
        set((s) => {
          const plan = s.plans[planId]
          const said = text.trim()
          if (!plan || !said) return s
          return { plans: { ...s.plans, [planId]: mapEffect(plan, effectId, (e) => ({ ...e, comments: [...(e.comments ?? []), { at: new Date().toISOString(), text: said }] })) } }
        }),
      removeEffects: (planId, effectIds) =>
        set((s) => {
          const plan = s.plans[planId]
          if (!plan) return s
          const effects = plan.effects.filter((e) => !effectIds.includes(e.id))
          if (effects.length === plan.effects.length) return s
          if (!effects.length && plan.tidy) {
            const plans = { ...s.plans }
            delete plans[planId]
            return { plans, order: s.order.filter((id) => id !== planId) }
          }
          return { plans: { ...s.plans, [planId]: { ...plan, effects } } }
        }),
      setStatus: (planId, effectId, status, result) =>
        set((s) => {
          const plan = s.plans[planId]
          if (!plan) return s
          return { plans: { ...s.plans, [planId]: mapEffect(plan, effectId, (e) => ({ ...e, status, result })) } }
        }),
    }),
    { name: "bimchat-reports", storage: createJSONStorage(() => localStorage), partialize: (s) => ({
        // A save cut off by a reload never finished; it comes back as pending, not stuck on "working".
        plans: Object.fromEntries(Object.entries(s.plans).map(([id, p]) => [id, { ...p, effects: p.effects.map((e) => (e.status === "working" ? { ...e, status: "pending" as const } : e)) }])),
        order: s.order,
      }),
    },
  ),
)
