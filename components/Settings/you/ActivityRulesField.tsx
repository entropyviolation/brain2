/**
 * components/Settings/you/ActivityRulesField.tsx — This person's own folder and app rules
 *
 * Folder rules (`path=Activity`) and app rules (`needle=Activity`), joined by ";". The Tracking Helper and the
 * BIM read them through `lib/close-names.ts`: files saved in that folder, or a screen pen whose name contains
 * the needle, stand for that activity. They live on `user-settings`, so each user has their own. The field
 * commits on blur, so typing is never trimmed mid-word.
 */
"use client"

import { useEffect, useState } from "react"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { appActivities, folderActivities } from "@/lib/close-names"
import { useUserSettingsStore } from "@/lib/user-settings-store"

function RuleInput(props: {
  id: string
  label: string
  placeholder: string
  value: string
  onCommit: (raw: string) => void
  inForce: number
}) {
  const [draft, setDraft] = useState(props.value)
  useEffect(() => setDraft(props.value), [props.value])
  return (
    <div className="space-y-1">
      <Label htmlFor={props.id} className="text-xs text-muted-foreground">
        {props.label}
      </Label>
      <Input
        id={props.id}
        value={draft}
        placeholder={props.placeholder}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          if (draft.trim() !== props.value) props.onCommit(draft)
        }}
      />
      <p className="text-xs text-muted-foreground">
        {props.inForce === 1 ? "1 rule in force." : `${props.inForce} rules in force.`}
      </p>
    </div>
  )
}

export function ActivityRulesField() {
  const folders = useUserSettingsStore((s) => s.folderActivities)
  const apps = useUserSettingsStore((s) => s.appActivities)
  const setFolders = useUserSettingsStore((s) => s.setFolderActivities)
  const setApps = useUserSettingsStore((s) => s.setAppActivities)

  return (
    <div className="space-y-3 rounded-lg border border-dashed p-4" data-ui-name="Activity rules">
      <div>
        <h3 className="font-semibold">Activity rules</h3>
        <p className="text-sm text-muted-foreground">
          Folders and apps that always mean one activity. Tracking suggestions read them as your rule. Write
          pairs as name=Activity, joined by a semicolon.
        </p>
      </div>
      <RuleInput
        id="activity-rules-folders"
        label="Folders"
        placeholder="work/thesis=Thesis writing"
        value={folders}
        onCommit={setFolders}
        inForce={folderActivities().length}
      />
      <RuleInput
        id="activity-rules-apps"
        label="Apps"
        placeholder="instagram=scrolling; photoshop=Design work"
        value={apps}
        onCommit={setApps}
        inForce={appActivities().length}
      />
    </div>
  )
}
