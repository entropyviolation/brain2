/**
 * app/lab/layout.tsx — Shared shell for every `/lab/*` route
 *
 * Adds only `LabHotkeys`, so ⌘J BIM Chat and ⌘⇧A Quick Add open over any lab page without leaving it.
 */
import type React from "react"
import { LabHotkeys } from "@/components/Lab/LabHotkeys"

export default function LabLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      {children}
      <LabHotkeys />
    </>
  )
}
