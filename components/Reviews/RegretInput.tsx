/**
 * components/Reviews/RegretInput.tsx — A 0-100 regret reading
 *
 * A slider and a number box that move together. Blank means no reading yet:
 * the slider rests at 0 but nothing is recorded until it is touched or a
 * number is typed. Used by `MissReasonDialog` (askRegret) and `RegretLog`.
 */
"use client"

import { useId } from "react"
import { MISS_REGRET_MAX, clampMissRegret } from "@/lib/services/completion-service"
import { cn } from "@/lib/utils"

export function RegretInput({
  value,
  onChange,
  label = "Regret",
  className,
  onEnter,
}: {
  value: number | undefined
  onChange: (value: number | undefined) => void
  label?: string
  className?: string
  /** Enter in the number box. */
  onEnter?: () => void
}) {
  const id = useId()
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <input
        type="range"
        min={0}
        max={MISS_REGRET_MAX}
        step={1}
        value={value ?? 0}
        aria-label={`${label} slider, 0 to ${MISS_REGRET_MAX}`}
        className={cn("min-w-0 flex-1", value === undefined && "opacity-50")}
        onChange={(e) => onChange(clampMissRegret(Number(e.target.value)))}
      />
      <input
        id={id}
        type="number"
        inputMode="numeric"
        min={0}
        max={MISS_REGRET_MAX}
        step={1}
        placeholder="0-100"
        aria-label={`${label}, 0 to ${MISS_REGRET_MAX}`}
        className="w-16 rounded border border-input bg-background px-1 py-0.5 text-right text-sm tabular-nums"
        value={value ?? ""}
        onChange={(e) => {
          const raw = e.target.value.trim()
          onChange(raw === "" ? undefined : clampMissRegret(Number(raw)))
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && onEnter) {
            e.preventDefault()
            onEnter()
          }
        }}
      />
    </div>
  )
}
