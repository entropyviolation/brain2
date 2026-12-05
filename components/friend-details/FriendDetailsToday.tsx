/**
 * components/friend-details/FriendDetailsToday.tsx — The Today page of one friend
 *
 * The first page answers the small questions without another click: is this a
 * friend or a genius, what does it want, what does it keep, and what happened
 * last. A genius gets its area, keeper kind and keeps; a plain friend gets its
 * voice in three words. The two newest missions sit under it, as before.
 *
 * Nothing here writes. The keys only switch pages, so this page stays a read.
 */
"use client"

import { useMemo } from "react"
import type { FriendPersonality } from "@/lib/baby-animal-personality"
import type { FriendMission } from "@/lib/friend-mission"
import { useGoalsStore } from "@/lib/goals-store"
import { useHabitsStore } from "@/lib/habits-store"
import { useTaskStore } from "@/lib/task-store"
import { KEEP_KIND_LABEL, keepsOf } from "@/lib/geniuses/keeper"
import type { Genius } from "@/lib/geniuses/types"
import { FriendDetailsJournal } from "@/components/friend-details/FriendDetailsJournal"
import { PixelIcon } from "@/components/friend-details/PixelIcon"

const TONE_LABEL: Record<FriendPersonality["tone"], string> = {
  gentle: "gentle",
  playful: "playful",
  direct: "direct",
  coach: "coaching",
}

const CADENCE_LABEL: Record<FriendPersonality["cadence"], string> = {
  quiet: "quiet",
  occasional: "occasional",
  chatty: "chatty",
  eager: "eager",
}

const PUSH_LABEL: Record<FriendPersonality["pushiness"], string> = {
  never: "waits to be asked",
  nudge: "nudges",
  insist: "presses",
  celebrate: "celebrates",
}

const EFFECT_LABEL: Record<FriendPersonality["dialogEffect"], string> = {
  plain: "plain bubbles",
  heart: "heart bubbles",
  sparkle: "sparkle bubbles",
  stamp: "stamp bubbles",
  whisper: "whisper bubbles",
  bounce: "bouncy bubbles",
}

export function FriendDetailsToday({
  who,
  genius,
  draft,
  missions,
  now,
  onOpenMission,
  onChooseTab,
}: {
  who: string
  genius: Genius | null
  draft: FriendPersonality
  missions: FriendMission[]
  now: Date
  onOpenMission: (id: string) => void
  onChooseTab: (tab: "today" | "personality" | "genius" | "keepsakes" | "journal") => void
}) {
  const tasks = useTaskStore((s) => s.tasks)
  const lists = useTaskStore((s) => s.lists)
  const goals = useGoalsStore((s) => s.goals)
  const objectives = useGoalsStore((s) => s.objectives)
  const habits = useHabitsStore((s) => s.tasks)
  const kept = useMemo(
    () => (genius ? keepsOf(genius, { tasks, lists, goals, objectives, habits }) : []),
    [genius, tasks, lists, goals, objectives, habits],
  )
  const recent = missions.slice(-2).reverse()
  const area = genius?.area.trim() ?? ""
  const charter = genius?.charter.trim() ?? ""

  return (
    <div className="friend-today">
      <section className={`friend-brief${genius ? " is-genius" : ""}`} aria-label={genius ? "Genius" : "Today's friend"}>
        <div className="friend-brief-head">
          <span className="friend-brief-kicker">
            <PixelIcon name={genius ? "signpost" : "heart"} size={15} />
            {genius ? "Genius" : "Today’s friend"}
          </span>
          {genius ? (
            <span className="friend-count">
              {kept.length ? `${kept.length} ${kept.length === 1 ? "keep" : "keeps"}` : "No keeps yet"}
            </span>
          ) : null}
        </div>
        <h3 className="friend-brief-title">
          {genius
            ? area
              ? `Genius of ${area}`
              : "An area still taking shape"
            : `A ${TONE_LABEL[draft.tone]} friend`}
        </h3>
        {genius ? (
          charter ? (
            <p className="friend-brief-line is-charter">{charter}</p>
          ) : (
            <p className="friend-brief-line">No charter yet. Its area and charter live on the Genius page.</p>
          )
        ) : (
          <p className="friend-brief-line">
            {CADENCE_LABEL[draft.cadence]} · {PUSH_LABEL[draft.pushiness]} · {EFFECT_LABEL[draft.dialogEffect]}
          </p>
        )}
        {genius && kept.length ? (
          <div className="friend-keeps-line">
            <span className="friend-field-label">Keeps</span>
            <ul className="friend-chip-row">
              {kept.slice(0, 4).map((k) => (
                <li key={`${k.kind}:${k.id}`} className="friend-chip" title={k.title}>
                  <span>{KEEP_KIND_LABEL[k.kind]}</span>
                  {k.title}
                </li>
              ))}
              {kept.length > 4 ? <li className="friend-chip is-count">+{kept.length - 4}</li> : null}
            </ul>
          </div>
        ) : null}
        <div className="friend-brief-actions">
          {genius ? (
            <button type="button" className="friend-key is-primary" data-no95="" onClick={() => onChooseTab("genius")}>
              Visit {who}
            </button>
          ) : (
            <button type="button" className="friend-key is-primary" data-no95="" onClick={() => onChooseTab("personality")}>
              Voice and weights
            </button>
          )}
          <button type="button" className="friend-key" data-no95="" onClick={() => onChooseTab("journal")}>
            <PixelIcon name="book" />
            Journal
          </button>
        </div>
      </section>
      <section className="friend-recent" aria-label="Recent">
        <div className="friend-section-head">
          <h3>
            <PixelIcon name="letter" size={14} />
            Recent
          </h3>
          <button type="button" className="friend-link-key" data-no95="" onClick={() => onChooseTab("journal")}>
            All missions
          </button>
        </div>
        {recent.length ? (
          <FriendDetailsJournal rows={recent} now={now} onOpen={onOpenMission} compact />
        ) : (
          <p className="friend-empty">No missions yet. Chat previews a line; the header chat asks for a real mission.</p>
        )}
      </section>
    </div>
  )
}
