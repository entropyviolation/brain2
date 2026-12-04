/**
 * BIM chat's look, per device: the silver case (default), a dark graphite case, or whichever the device is set to.
 * Kept in `localStorage` (`brain2-bim-look`), like the key sound. The console reads `useBimDark()` and puts
 * `bim-dark` on its dialog; the phone block of `components/Bim/console/bim-console.css` paints the dark case.
 */
import { useSyncExternalStore } from "react"

export type BimLook = "light" | "dark" | "auto"

export const BIM_LOOKS: { id: BimLook; name: string; says: string }[] = [
  { id: "light", name: "Light", says: "Silver case, the default." },
  { id: "dark", name: "Dark", says: "Graphite case, dark keys." },
  { id: "auto", name: "Match", says: "Follows the device's light or dark setting." },
]

const KEY = "brain2-bim-look"
const listeners = new Set<() => void>()

export function bimLook(): BimLook {
  try {
    const raw = localStorage.getItem(KEY)
    return raw === "dark" || raw === "auto" ? raw : "light"
  } catch {
    return "light"
  }
}

export function setBimLook(next: BimLook): void {
  try {
    if (next === "light") localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, next)
  } catch {
    /* private mode: the look stays for this page only */
  }
  listeners.forEach((fn) => fn())
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn)
  const mq = typeof window !== "undefined" && window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null
  mq?.addEventListener("change", fn)
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) fn()
  }
  if (typeof window !== "undefined") window.addEventListener("storage", onStorage)
  return () => {
    listeners.delete(fn)
    mq?.removeEventListener("change", fn)
    if (typeof window !== "undefined") window.removeEventListener("storage", onStorage)
  }
}

/** True when the dark case should show: picked, or "Match" on a device set to dark. */
export function bimDarkNow(look: BimLook = bimLook()): boolean {
  if (look === "dark") return true
  if (look !== "auto" || typeof window === "undefined" || !window.matchMedia) return false
  return window.matchMedia("(prefers-color-scheme: dark)").matches
}

export function useBimLook(): BimLook {
  return useSyncExternalStore(subscribe, bimLook, () => "light")
}

export function useBimDark(): boolean {
  return useSyncExternalStore(subscribe, () => bimDarkNow(), () => false)
}
