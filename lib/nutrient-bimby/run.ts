/**
 * lib/nutrient-bimby/run.ts — The Nutrient BIMBY's door: the Food book and the tracking clock, read for `ask.ts`
 *
 * Plated entries and every intake entry (food, drink, drug) are passed, with the pen's name for an untitled one.
 * Secret entries stay out unless secrets are shown in chat, the same rule as `snapshotFromStores`.
 */

import { useKitchenStore } from "@/lib/kitchen-store"
import { stripSecretsDeep, withoutSecrets } from "@/lib/secrets"
import { secretsShown } from "@/lib/secrets-store"
import { useTimeTrackingStore } from "@/lib/time-tracking-store"
import { readWakingDay } from "@/lib/waking-day"
import { tryNutrients, type FoodLedger, type NutrientAnswer } from "./ask"

export function ledgerFromStores(includeSecrets: boolean = secretsShown("chat")): FoodLedger {
  const kitchen = useKitchenStore.getState()
  const plateIds = new Set(kitchen.plates.map((p) => p.entryId))
  const tt = useTimeTrackingStore.getState()
  const penNames = new Map((tt.scopes ?? []).flatMap((scope) => (scope.pens ?? []).map((pen) => [pen.id, pen.name] as const)))
  const entries = withoutSecrets(tt.entries ?? [], includeSecrets)
    .filter((e) => plateIds.has(e.id) || !!e.intakeClass || e.eventKind?.startsWith("intake"))
    .map((e) => {
      const penName = penNames.get(e.penId)
      return {
        id: e.id,
        date: e.date,
        startMin: e.startMin,
        ...(e.title ? { title: e.title } : {}),
        ...(penName ? { penName } : {}),
        ...(e.intakeClass || e.eventKind?.startsWith("intake") ? { intake: true } : {}),
      }
    })
  const ledger: FoodLedger = { entries, plates: kitchen.plates, foods: kitchen.foods, recipes: kitchen.recipes }
  return includeSecrets ? ledger : stripSecretsDeep(ledger)
}

export function askNutrients(text: string, now: Date): NutrientAnswer | null {
  return tryNutrients(text, ledgerFromStores(), now, readWakingDay(now))
}
