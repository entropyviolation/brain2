/**
 * components/Lab/SelfImage/ModaClaimsSection.tsx — What Brain2 knows about one Item, collapsed (M2)
 *
 * Shown on an item's detail page (people and projects first) when a moda is about that item. Renders nothing
 * otherwise, so no page changes until a page of claims exists. Collapsed by default; no redesign of the host page.
 * The word "moda" stays out of the UI.
 */
"use client"

import { useMemo } from "react"
import { useTaskStore } from "@/lib/task-store"
import { CLAIM_TYPE_ID } from "@/lib/modas/claim-type"
import { claimHolds, claimsOfModa, claimStrength, dayOf, readClaim, type SelfClaim } from "@/lib/modas/claim"
import { listModas, modasAbout } from "@/lib/modas/moda-type"
import { useClaimMathSettings } from "@/lib/modas/math-settings"

export function ModaClaimsSection({ subjectId }: { subjectId: string }) {
  const tasks = useTaskStore((s) => s.tasks)
  const math = useClaimMathSettings()
  const rows = useMemo(() => {
    const modas = listModas(tasks)
    const about = modasAbout(modas, subjectId).filter((m) => m.status !== "archived")
    if (!about.length) return null
    const now = new Date()
    const today = dayOf(now)
    const claimItems = tasks.filter((t) => t.type === CLAIM_TYPE_ID)
    const out: (SelfClaim & { strength: number })[] = []
    for (const m of about) {
      for (const item of claimsOfModa(claimItems, m.id, modas)) {
        const c = readClaim(item)
        if (!c || !claimHolds(c, today) || c.correction) continue
        out.push({ ...c, strength: claimStrength(c, now, tasks, math) })
      }
    }
    return out.sort((a, b) => b.strength - a.strength || a.title.localeCompare(b.title))
  }, [tasks, subjectId, math])

  if (!rows) return null
  return (
    <details className="id-bay" data-testid="moda-claims">
      <summary>{`What Brain2 knows · ${rows.length} ${rows.length === 1 ? "claim" : "claims"}`}</summary>
      {rows.length ? (
        <ul>
          {rows.map((c) => (
            <li key={c.id} title={`${c.kind} · ${c.order} · seen ${c.seenFirst ?? "?"} to ${c.seenLast ?? "?"}`}>
              {c.text} <span className="text-muted-foreground">{c.strength.toFixed(2)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-muted-foreground">Nothing yet. Claims land here as rows about it arrive.</p>
      )}
    </details>
  )
}
