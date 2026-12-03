/** components/Docs/use-docs-phone.ts — phone gate and keyboard inset for the Docs editor */
"use client"

import { useEffect, useLayoutEffect, useState } from "react"

/** Same break as the rest of the phone pages and `document-editor.css`. */
export const DOCS_PHONE_MEDIA = "(max-width: 767px)"

/** True at 767px and under. Reads the query on the first render. */
export function useDocsPhone(): boolean {
  const [phone, setPhone] = useState(
    () => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(DOCS_PHONE_MEDIA).matches,
  )
  useLayoutEffect(() => {
    if (typeof window.matchMedia !== "function") return
    const media = window.matchMedia(DOCS_PHONE_MEDIA)
    const apply = () => setPhone(media.matches)
    apply()
    media.addEventListener("change", apply)
    return () => media.removeEventListener("change", apply)
  }, [])
  return phone
}

/**
 * Height of the on-screen keyboard, in CSS px. The iOS web view lays the
 * keyboard over the page and only shrinks `visualViewport`, so a bar pinned
 * at `bottom: 0` would sit under the keys. The format bar sits this far up.
 */
export function useKeyboardInset(active: boolean): number {
  const [inset, setInset] = useState(0)
  useEffect(() => {
    const vv = typeof window !== "undefined" ? window.visualViewport : null
    if (!active || !vv) {
      setInset(0)
      return
    }
    const measure = () => setInset(Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)))
    measure()
    vv.addEventListener("resize", measure)
    vv.addEventListener("scroll", measure)
    return () => {
      vv.removeEventListener("resize", measure)
      vv.removeEventListener("scroll", measure)
    }
  }, [active])
  return inset
}
