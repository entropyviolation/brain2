/**
 * components/Lab/ThoughtSee/ThoughtMap.tsx — The thought map
 *
 * One SVG: PCA points, a cluster disc sized by how many lines it holds, and a
 * trail through `today`. Pass `days` to keep only those local days. No UMAP.
 * `onPoint` and `onCluster` open a line or a cluster on the lab page. The week
 * steer block leaves them off and the map stays a picture.
 */
import type { ThoughtSnapshot } from "@/lib/thought-see/types"
import "./thought-see.css"

/** House lamps: seafoam, cornflower, dusty violet, phosphor. No yellow. */
export const CLUSTER_INK = ["#3f9b8f", "#5d83d0", "#7d6bb8", "#1a6b4a", "#4a6298", "#17243f", "#2f6f78", "#3d4a6b"]

const MAP = 100
const place = (v: number) => 50 + v * 40

export type MapPick = {
  /** Points at full strength. Absent means the whole map is even. */
  ids?: ReadonlySet<string>
  /** The point drawn with a ring. */
  ring?: string
  /** A cluster kept readable beside one bright point. */
  cluster?: number
}

export function ThoughtMap({
  snap,
  today,
  days,
  names,
  pick,
  onPoint,
  onCluster,
}: {
  snap: ThoughtSnapshot
  today: string
  days?: readonly string[]
  names?: Record<number, string>
  pick?: MapPick
  onPoint?: (id: string) => void
  onCluster?: (index: number) => void
}) {
  const keep = days ? new Set(days) : null
  const points = keep ? snap.points.filter((p) => keep.has(p.day)) : snap.points
  const lit = (id: string, cluster: number) => !pick?.ids || pick.ids.has(id) || (pick.cluster != null && pick.cluster === cluster)
  const trail = points.filter((p) => p.day === today && lit(p.id, p.cluster)).sort((a, b) => a.at.localeCompare(b.at))
  const d = trail.map((p, i) => `${i ? "L" : "M"}${place(p.x).toFixed(2)} ${place(p.y).toFixed(2)}`).join(" ")
  const live = !!(onPoint || onCluster)
  return (
    <svg className="ts-map" viewBox={`0 0 ${MAP} ${MAP}`} role={live ? "group" : "img"} aria-label="Thought map">
      <rect x="6" y="6" width="88" height="88" fill="none" stroke="#c9cdd2" />
      <line x1="50" y1="8" x2="50" y2="92" stroke="#c9cdd2" />
      <line x1="8" y1="50" x2="92" y2="50" stroke="#c9cdd2" />
      {snap.clusters.map((c) => {
        const hot = !pick?.ids || pick.cluster === c.index || points.some((p) => p.cluster === c.index && pick.ids!.has(p.id))
        return (
          <circle
            key={c.key}
            className={onCluster ? "ts-disc" : undefined}
            cx={place(c.x)}
            cy={place(c.y)}
            r={Math.min(7, 1.8 + Math.sqrt(c.count))}
            fill={CLUSTER_INK[c.index % CLUSTER_INK.length]}
            opacity={hot ? 0.34 : 0.1}
            role={onCluster ? "button" : undefined}
            aria-label={onCluster ? `Cluster ${names?.[c.index] ?? c.index + 1}` : undefined}
            onClick={
              onCluster
                ? (e) => {
                    e.stopPropagation()
                    onCluster(c.index)
                  }
                : undefined
            }
          />
        )
      })}
      {d ? <path d={d} fill="none" stroke="#1f2226" strokeWidth="0.7" /> : null}
      {points.map((p) => {
        const ring = pick?.ring === p.id
        const on = !pick?.ids || pick.ids.has(p.id)
        const near = !on && pick?.cluster != null && p.cluster === pick.cluster
        return (
          <circle
            key={p.id}
            className={onPoint ? `ts-pt${ring ? " is-ring" : ""}` : undefined}
            cx={place(p.x)}
            cy={place(p.y)}
            r={ring ? 2.15 : p.day === today ? 1.5 : 1.05}
            fill={CLUSTER_INK[p.cluster % CLUSTER_INK.length]}
            opacity={on ? 1 : near ? 0.45 : pick?.ids ? 0.14 : 1}
            stroke={ring ? "#1f2226" : "none"}
            strokeWidth={ring ? 0.45 : 0}
            role={onPoint ? "button" : undefined}
            aria-label={onPoint ? `Line ${p.id} ${p.day}` : undefined}
            onClick={
              onPoint
                ? (e) => {
                    e.stopPropagation()
                    onPoint(p.id)
                  }
                : undefined
            }
          >
            {onPoint ? null : <title>{p.day}</title>}
          </circle>
        )
      })}
    </svg>
  )
}
