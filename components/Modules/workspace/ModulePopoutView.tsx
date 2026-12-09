/**
 * components/Modules/workspace/ModulePopoutView.tsx — Standalone module window
 *
 * Renders a single module workspace on its own — no global header or app tabs —
 * for the "Pop out" feature. `app/popout/page.tsx` mounts this at
 * `/popout/?module=<id>` (no global header or app tabs). In Electron this is a
 * real `BrowserWindow`; in the browser it's a `window.open(...)` popup. Item
 * clicks open an inline detail view within the same window.
 */
"use client"

import { lazy, Suspense, useEffect, useState } from "react"
import { MachineLoading } from "@/components/machine-loading"
import { useModulesStore } from "@/lib/modules-store"
import { ModuleWorkspace } from "./ModuleWorkspace"

const EnhancedTaskDetail = lazy(() =>
  import("@/components/ItemDetail/ItemDetailPage").then((mod) => ({ default: mod.EnhancedTaskDetail })),
)

export function ModulePopoutView({ moduleId }: { moduleId: string }) {
  const moduleInstance = useModulesStore((s) => s.modules.find((m) => m.id === moduleId))
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null)
  // Persisted stores hydrate synchronously, but guard one tick for safety so a
  // freshly-opened window doesn't flash "not found" before hydration completes.
  const [ready, setReady] = useState(false)
  useEffect(() => {
    const t = setTimeout(() => setReady(true), 0)
    return () => clearTimeout(t)
  }, [])

  useEffect(() => {
    if (!moduleInstance || typeof document === "undefined") return
    const previous = document.title
    document.title = moduleInstance.title
    return () => {
      document.title = previous
    }
  }, [moduleInstance])

  if (!moduleInstance) {
    return (
      <main className="min-h-screen bg-background">
        <div className="container mx-auto px-6 py-10">
          {ready ? (
            <p className="text-muted-foreground">This module could not be found. It may have been deleted.</p>
          ) : (
            <MachineLoading label="Loading module…" />
          )}
        </div>
      </main>
    )
  }

  return (
    <main className="min-h-screen bg-background">
      <div className="container mx-auto px-6 py-6 sm:px-8 lg:px-12">
        {selectedTaskId ? (
          <Suspense fallback={<MachineLoading />}>
            <EnhancedTaskDetail taskId={selectedTaskId} onBack={() => setSelectedTaskId(null)} />
          </Suspense>
        ) : (
          <ModuleWorkspace
            module={moduleInstance}
            popout
            onBack={() => {
              if (typeof window !== "undefined") window.close()
            }}
            onOpenItem={setSelectedTaskId}
          />
        )}
      </div>
    </main>
  )
}
