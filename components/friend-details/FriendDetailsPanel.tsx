/**
 * components/friend-details/FriendDetailsPanel.tsx — One friend’s instrument
 *
 * Portrait, four readouts, voice keys, equalizer, keepsakes, journal, and the
 * Genius page (`FriendDetailsGenius.tsx`), which saves into the geniuses store.
 * The draft stays local until Save personality. Close asks when it is dirty.
 * Chat previews a line and does not log a mission.
 */
"use client"

import { useEffect, useState, type MutableRefObject } from "react"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import type { BabyAnimalPhoto } from "@/lib/baby-animal-photos"
import { pickFriendTodoNudge } from "@/lib/baby-animal-nudge"
import type { FriendSuggestion } from "@/lib/friend-suggestion"
import { missionsForAnimal } from "@/lib/friend-mission"
import { bondProgress, finishedMissionCount, friendPointsTotal, todayLamp } from "@/lib/friend-stats"
import { itemTitle } from "@/lib/item-utils"
import { isClearedFromWork } from "@/lib/completion-status"
import { useBabyAnimalsStore } from "@/lib/baby-animals-store"
import { useHabitsStore } from "@/lib/habits-store"
import { useTaskStore } from "@/lib/task-store"
import { useAttachmentSrc } from "@/components/use-attachment-src"
import { FriendDetailsEqualizer } from "@/components/friend-details/personality/FriendDetailsEqualizer"
import { FriendMissionDetail } from "@/components/friend-details/FriendMissionDetail"
import { FriendDetailsJournal } from "@/components/friend-details/FriendDetailsJournal"
import { FriendDetailsKeepsakes } from "@/components/friend-details/FriendDetailsKeepsakes"
import { FriendDetailsGenius } from "@/components/friend-details/FriendDetailsGenius"
import { FriendDetailsToday } from "@/components/friend-details/FriendDetailsToday"
import { useGeniusesStore } from "@/lib/geniuses/store"
import { FriendDetailsPortrait } from "@/components/friend-details/portrait/FriendDetailsPortrait"
import { FriendDetailsVoice } from "@/components/friend-details/personality/FriendDetailsVoice"
import { confirmDiscard, useFriendDraft } from "@/components/friend-details/useFriendDraft"
import { PixelIcon } from "@/components/friend-details/PixelIcon"
import "@/components/friend-details/friend-details.css"

const POWER_MS = 560
const TAB_KEY = "brain2-friend-details-tab"
const TONE_KEY = "brain2-friend-tones"
type FriendTab = "today" | "personality" | "genius" | "keepsakes" | "journal"

function readTab(animalId: string): FriendTab {
  if (typeof window === "undefined") return "today"
  const stored = window.localStorage.getItem(`${TAB_KEY}:${animalId}`)
  if (stored === "personality" || stored === "genius" || stored === "keepsakes" || stored === "journal" || stored === "today") return stored
  return "today"
}

function tonesTried(animalId: string): number {
  if (typeof window === "undefined") return 0
  try {
    const raw = JSON.parse(window.localStorage.getItem(`${TONE_KEY}:${animalId}`) || "[]")
    return Array.isArray(raw) ? raw.length : 0
  } catch {
    return 0
  }
}

export function FriendDetailsPanel({
  photo,
  onClose,
  closeBridge,
  onCoverChange,
  onReplacePicture,
  onRemove,
  pictureBusy,
  onAskMission,
}: {
  photo: BabyAnimalPhoto | null
  onClose: () => void
  /** Dialog overlay and Escape call this after the panel installs it. */
  closeBridge?: MutableRefObject<() => void>
  /** True while item detail covers this page, so the parent dialog can drop its lock. */
  onCoverChange?: (open: boolean) => void
  onReplacePicture?: (file: File) => void
  onRemove?: () => void
  pictureBusy?: boolean
  /** Present when the header nest can roll and open a mission from here. */
  onAskMission?: () => void
}) {
  const friendHistory = useBabyAnimalsStore((s) => s.friendHistory)
  const friendMissions = useBabyAnimalsStore((s) => s.friendMissions)
  const tasks = useTaskStore((s) => s.tasks)
  const lists = useTaskStore((s) => s.lists)
  const geniuses = useGeniusesStore((s) => s.geniuses)
  const animalId = photo?.animalId ?? ""
  const displayName = photo?.displayName ?? ""
  const genius = geniuses.find((g) => g.animalId === animalId && animalId) ?? null
  const { draft, dirty, savedLamp, patch, applyPreset, revert, save } = useFriendDraft(animalId, displayName)
  const src = useAttachmentSrc(photo?.uri, photo?.sourceUrl)
  const [now, setNow] = useState(() => new Date())
  const [powering, setPowering] = useState(false)
  const [sample, setSample] = useState<FriendSuggestion | null>(null)
  const [hoverLine, setHoverLine] = useState("")
  const [tab, setTab] = useState<FriendTab>("today")
  const [missionId, setMissionId] = useState<string | null>(null)
  const [seenLevel, setSeenLevel] = useState<number | null>(null)
  const [confirmRemove, setConfirmRemove] = useState(false)

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    setSample(null)
    setHoverLine("")
    setTab(readTab(animalId))
    setSeenLevel(null)
    if (!photo) return
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setPowering(false)
      return
    }
    setPowering(true)
    const timer = window.setTimeout(() => setPowering(false), POWER_MS)
    return () => window.clearTimeout(timer)
  }, [photo, animalId])

  const dismissPage = () => {
    if (!confirmDiscard(dirty)) return
    onClose()
  }

  /** Ask from inside the page without losing an unsaved voice draft. */
  const askMission = () => {
    if (!confirmDiscard(dirty)) return
    onAskMission?.()
  }

  const requestClose = () => {
    if (missionId) {
      setMissionId(null)
      return
    }
    dismissPage()
  }

  useEffect(() => {
    if (!closeBridge) return
    closeBridge.current = requestClose
  })

  const levelNow = bondProgress(
    friendPointsTotal(missionsForAnimal(friendMissions, animalId)),
    friendHistory.find((row) => row.animalId === animalId)?.wearCount ?? 0,
  ).level

  useEffect(() => {
    if (!animalId) return
    if (seenLevel == null) {
      setSeenLevel(levelNow)
      return
    }
    if (levelNow <= seenLevel) return
    const timer = window.setTimeout(() => setSeenLevel(levelNow), 1600)
    return () => window.clearTimeout(timer)
  }, [animalId, levelNow, seenLevel])

  if (!photo || !animalId) return null

  const who = (genius?.name || displayName).trim() || "unnamed friend"
  const subtitle = genius
    ? genius.origin === "operation"
      ? "Operation keeper"
      : "Project keeper"
    : "Today\u2019s friend"
  const history = friendHistory.find((row) => row.animalId === animalId)
  const missions = missionsForAnimal(friendMissions, animalId)
  const titles = tasks.filter((task) => !isClearedFromWork(task)).map((task) => itemTitle(task)).filter(Boolean)
  const openMission = missions.find((row) => row.id === missionId) ?? null
  const bond = bondProgress(friendPointsTotal(missions), history?.wearCount ?? 0)
  const levelPulse = seenLevel != null && bond.level > seenLevel

  const chooseTab = (next: FriendTab) => {
    setTab(next)
    window.localStorage.setItem(`${TAB_KEY}:${animalId}`, next)
  }

  const patchTone = (partial: Parameters<typeof patch>[0]) => {
    if (partial.tone) {
      const key = `${TONE_KEY}:${animalId}`
      const current = (() => {
        try {
          const raw = JSON.parse(window.localStorage.getItem(key) || "[]")
          return Array.isArray(raw) ? raw.filter((row) => typeof row === "string") : []
        } catch {
          return []
        }
      })()
      if (!current.includes(partial.tone)) window.localStorage.setItem(key, JSON.stringify([...current, partial.tone]))
    }
    patch(partial)
  }

  const sayIt = () => {
    const items = useTaskStore.getState()
    const habits = useHabitsStore.getState()
    const next = pickFriendTodoNudge(items.tasks, items.folders, null, Math.random, {
      personality: draft,
      habits: habits.tasks,
      weeklyData: habits.weeklyData,
      habitExemptions: habits.habitExemptions,
      flavor: true,
    })
    setSample(next)
  }

  return (
    <div
      className="friend-instrument fm98-dialog"
      data-ui-name="Friend details"
      data-ui-docs="docs/FRIEND_COMPANION.md"
    >
      <FriendDetailsPortrait
        name={who}
        src={src}
        draft={draft}
        wearCount={history?.wearCount ?? 0}
        points={friendPointsTotal(missions)}
        missions={missions}
        now={now}
        powering={powering}
        sample={sample}
        hoverLine={hoverLine}
        onSay={sayIt}
        onOpenMission={setMissionId}
        onDismiss={dismissPage}
        onReplacePicture={onReplacePicture}
        onRemove={onRemove ? () => setConfirmRemove(true) : undefined}
        pictureBusy={pictureBusy}
        firstSeenAt={history?.firstSeenAt}
        lastAssignedAt={history?.lastAssignedAt}
        finished={finishedMissionCount(missions)}
        lamp={todayLamp(missions, now)}
        levelPulse={levelPulse}
        subtitle={subtitle}
        geniusStatus={genius?.status}
        onAskMission={onAskMission ? askMission : undefined}
      />
      <div className="friend-body">
      <div className="friend-tabs b2-keycap-tab" role="tablist" aria-label="Friend pages">
        {(
          [
            ["today", "Today", "sprout"],
            ["personality", "Personality", "heart"],
            ["genius", "Genius", "signpost"],
            ["keepsakes", "Keepsakes", "gem"],
            ["journal", "Journal", "book"],
          ] as const
        ).map(([id, label, icon]) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`friend-tab-${id}`}
            aria-selected={tab === id}
            aria-controls={`friend-panel-${id}`}
            data-state={tab === id ? "active" : "inactive"}
            className={tab === id ? "is-on" : ""}
            onClick={() => chooseTab(id)}
          >
            <PixelIcon name={icon} />
            {label}
          </button>
        ))}
      </div>
      <div className="friend-scroll" role="tabpanel" id={`friend-panel-${tab}`} aria-labelledby={`friend-tab-${tab}`}>
        {openMission ? (
          <FriendMissionDetail
            mission={openMission}
            friendName={who}
            now={now}
            onClose={() => setMissionId(null)}
            onCoverChange={onCoverChange}
          />
        ) : (
          <>
            {tab === "today" ? (
              <FriendDetailsToday
                who={who}
                genius={genius}
                draft={draft}
                missions={missions}
                now={now}
                onOpenMission={setMissionId}
                onChooseTab={chooseTab}
              />
            ) : null}
            {tab === "personality" ? (
              <div id="friend-personality-body">
                <FriendDetailsVoice
                  draft={draft}
                  onChange={patchTone}
                  onPreview={setHoverLine}
                />
                <FriendDetailsEqualizer draft={draft} titles={titles} lists={lists} onChange={patch} onPreset={applyPreset} />
              </div>
            ) : null}
            {tab === "genius" ? <FriendDetailsGenius animalId={animalId} displayName={genius?.name || displayName} /> : null}
            {tab === "keepsakes" ? (
              <FriendDetailsKeepsakes
                missions={missions}
                wearCount={history?.wearCount ?? 0}
                points={friendPointsTotal(missions)}
                tonesTried={tonesTried(animalId)}
                now={now}
              />
            ) : null}
            {tab === "journal" ? <FriendDetailsJournal rows={missions} now={now} onOpen={setMissionId} /> : null}
          </>
        )}
      </div>
      </div>
      <footer className="friend-footer">
        {dirty ? (
          <span className="friend-commit-lamp is-unsaved">Unsaved changes</span>
        ) : savedLamp ? (
          <span className="friend-commit-lamp is-saved">Saved</span>
        ) : (
          <span className="friend-commit-lamp" />
        )}
        {dirty ? (
          <button type="button" className="friend-key" data-no95="" onClick={revert}>
            Revert
          </button>
        ) : null}
        <button type="button" className="friend-key" data-no95="" onClick={dismissPage}>
          Close
        </button>
        {dirty ? (
          <button type="button" className="friend-key is-primary" data-no95="" onClick={save}>
            Save personality
          </button>
        ) : null}
      </footer>
      <Dialog open={confirmRemove} onOpenChange={setConfirmRemove}>
        <DialogContent className="fm98-dialog sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete friend?</DialogTitle>
            <DialogDescription>
              Are you sure you want to delete {who}? They will not come back on shuffle or refresh.
            </DialogDescription>
          </DialogHeader>
          <div className="friend-confirm-actions">
            <button type="button" className="friend-key" data-no95="" onClick={() => setConfirmRemove(false)}>
              Cancel
            </button>
            <button
              type="button"
              className="friend-key"
              data-no95=""
              onClick={() => {
                setConfirmRemove(false)
                onRemove?.()
              }}
            >
              Delete
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
