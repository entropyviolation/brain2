/**
 * components/Lab/Geniuses/GeniusesLab.tsx — Play with the geniuses: talk back, visits, council meetings, prompts, memory
 *
 * Every call that a baby animal friend or a genius makes to a model is here, with its exact prompt. The engine is
 * `lib/geniuses/`; this file only draws it, on the shared `LabFrame` with the tabs in its header. Writes only the geniuses store (talks, notes, minutes, prompt edits).
 */
"use client"

import { useState } from "react"
import { LabFrame } from "../LabFrame"
import { CouncilTab } from "./CouncilTab"
import { GeniusesTab } from "./GeniusesTab"
import { ModelBar, useModelBar } from "./lab-kit"
import { MemoryTab } from "./MemoryTab"
import { PromptsTab } from "./PromptsTab"
import { TalkTab } from "./TalkTab"
import { VisitTab } from "./VisitTab"

const TABS = [
  { id: "talk", label: "Talk" },
  { id: "visit", label: "Visit" },
  { id: "council", label: "Council" },
  { id: "geniuses", label: "Geniuses" },
  { id: "prompts", label: "Prompts" },
  { id: "memory", label: "Memory" },
] as const
type TabId = (typeof TABS)[number]["id"]

export function GeniusesLab() {
  const bar = useModelBar()
  const [tab, setTab] = useState<TabId>("talk")
  return (
    <LabFrame
      title="Geniuses"
      note="Baby animal friends with a higher goal, one per area of your life. Argue with one, call a council, edit the exact prompts. Plan: docs/GENIUSES.md."
      width="narrow"
      data-ui-name="Geniuses lab"
      data-ui-docs="lib/geniuses/README.md"
      right={
        <nav className="lf-tabs" aria-label="Lab tabs">
          {TABS.map((t) => (
            <button data-no95 key={t.id} type="button" aria-pressed={tab === t.id} className={tab === t.id ? "is-on" : undefined} onClick={() => setTab(t.id)}>
              {t.label}
            </button>
          ))}
        </nav>
      }
    >
      <div className="lf-body">
        <div className="lf-sheet lf-host">
          <ModelBar bar={bar} />
        </div>
        <div className="lf-sheet lf-host">
          {tab === "talk" ? <TalkTab bar={bar} /> : null}
          {tab === "visit" ? <VisitTab bar={bar} /> : null}
          {tab === "council" ? <CouncilTab bar={bar} /> : null}
          {tab === "geniuses" ? <GeniusesTab /> : null}
          {tab === "prompts" ? <PromptsTab /> : null}
          {tab === "memory" ? <MemoryTab /> : null}
        </div>
      </div>
    </LabFrame>
  )
}
