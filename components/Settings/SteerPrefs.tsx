/**
 * components/Settings/SteerPrefs.tsx — Which kinds and tones a nudge may use
 *
 * Settings → You → Steering (`settings-steer`). One switch per kind and tone,
 * plus self-compassion and the cost-of-waiting arm. `setStrategyPrefs` merges
 * the patch, so an omitted switch stays. Blunt and cost of waiting start off.
 */
"use client"

import { Switch } from "@/components/ui/switch"
import { setStrategyPrefs, useStrategyStore } from "@/lib/strategy-library/store"
import { STRATEGY_KINDS, TONES, type StrategyKind, type Tone } from "@/lib/strategy-library/strategies"

function word(id: string): string {
  const text = id.replaceAll("-", " ")
  return text.charAt(0).toUpperCase() + text.slice(1)
}

function kindOn(kinds: Partial<Record<StrategyKind, boolean>>, kind: StrategyKind): boolean {
  return kinds[kind] !== false
}

/** Missing is on, except blunt, which starts off. */
function toneOn(tones: Partial<Record<Tone, boolean>>, tone: Tone): boolean {
  const set = tones[tone]
  if (set === true) return true
  if (set === false) return false
  return tone !== "blunt"
}

function PrefSwitch(props: { label: string; checked: boolean; onCheckedChange: (on: boolean) => void }) {
  return (
    <label className="flex items-center justify-between gap-3 text-sm">
      <span className="font-medium">{props.label}</span>
      <Switch aria-label={props.label} checked={props.checked} onCheckedChange={props.onCheckedChange} />
    </label>
  )
}

export function SteerPrefs() {
  const prefs = useStrategyStore((s) => s.prefs)

  return (
    <div className="space-y-3 rounded-lg border border-dashed p-4" data-ui-name="Steering">
      <div>
        <h3 className="font-semibold">Steering</h3>
        <p className="text-sm text-muted-foreground">Kinds and tones a nudge may use.</p>
      </div>
      <div className="space-y-2">
        {STRATEGY_KINDS.map((kind) => (
          <PrefSwitch
            key={kind}
            label={word(kind)}
            checked={kindOn(prefs.kinds, kind)}
            onCheckedChange={(on) => setStrategyPrefs({ kinds: { [kind]: on } })}
          />
        ))}
        {TONES.map((tone) => (
          <PrefSwitch
            key={tone}
            label={word(tone)}
            checked={toneOn(prefs.tones, tone)}
            onCheckedChange={(on) => setStrategyPrefs({ tones: { [tone]: on } })}
          />
        ))}
        <PrefSwitch
          label="Self-compassion"
          checked={prefs.selfCompassion}
          onCheckedChange={(on) => setStrategyPrefs({ selfCompassion: on })}
        />
        <PrefSwitch
          label="Cost of waiting"
          checked={prefs.arms["loss-framing"] === true}
          onCheckedChange={(on) => setStrategyPrefs({ arms: { "loss-framing": on } })}
        />
      </div>
    </div>
  )
}
