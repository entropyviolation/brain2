import { PenVariant, TrackPen, TrackScope } from "@/lib/time-tracking-store-parts/types"
import { type TrackingPrecision } from "@/lib/time-entries"
import { penAtDepth } from "@/lib/pen-tree"

/** The pen behind an entry, wherever it lives. */
export function findPen(scopes: TrackScope[], penId: string): TrackPen | undefined {
  for (const scope of scopes) {
    const pen = scope.pens.find((p) => p.id === penId)
    if (pen) return pen
  }
  return undefined
}


/**
 * The pen to color and name at this view's current depth. Painting still wrote
 * the leaf; this is only how the grid, log, Day Log and totals present it.
 */
export function displayedPen(scope: TrackScope | undefined, penId: string): TrackPen | undefined {
  if (!scope) return undefined
  const shown = penAtDepth(scope.pens, penId, scope.displayDepth ?? null)
  if (!shown) return scope.pens.find((p) => p.id === penId)
  return scope.pens.find((p) => p.id === shown.id)
}


/** Hatch assumed blocks so they read as reconstructed rather than observed. */
export function entryFill(color: string | undefined, precision?: TrackingPrecision): string | undefined {
  if (!color) return undefined
  if (precision !== "estimated") return color
  return `repeating-linear-gradient(135deg, ${color} 0 5px, rgba(255,255,255,0.38) 5px 10px)`
}


/**
 * Grid cell paint: a pen's photograph tiles as a mosaic when set, otherwise
 * the solid (or hatched) color. `minute` offsets the tile so neighbouring
 * cells of the same pen read as one surface.
 */
export function penCellStyle(
  pen: { color: string; image?: string } | null | undefined,
  precision?: TrackingPrecision,
  minute = 0,
): { background?: string; backgroundImage?: string; backgroundSize?: string; backgroundPosition?: string } {
  if (!pen) return {}
  if (pen.image) {
    const hatch =
      precision === "estimated"
        ? `repeating-linear-gradient(135deg, transparent 0 5px, rgba(255,255,255,0.38) 5px 10px), `
        : ""
    return {
      backgroundImage: `${hatch}url("${pen.image}")`,
      backgroundSize: "48px 48px",
      backgroundPosition: `${-(minute % 48)}px ${-(Math.floor(minute / 60) % 48)}px`,
    }
  }
  return { background: entryFill(pen.color, precision) }
}


export function findVariant(pen: TrackPen | undefined, variantId: string): PenVariant | undefined {
  return pen?.variants?.find((v) => v.id === variantId)
}


/** "Carl + Margaret" for an entry's variants, or "" when it has none. */
export function variantNames(pen: TrackPen | undefined, variantIds: string[] | undefined): string {
  if (!pen || !variantIds?.length) return ""
  return variantIds
    .map((id) => findVariant(pen, id)?.name)
    .filter(Boolean)
    .join(" + ")
}
