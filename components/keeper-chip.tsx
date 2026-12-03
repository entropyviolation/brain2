/**
 * components/keeper-chip.tsx — "Give this a keeper": pick a friend card to keep an operation or a project
 *
 * The bridge from the work to the friends. Sits on a thing you run or build: an Operation's home, a list's properties
 * sheet, a goal row, an objective's detail, a project item's detail (`ItemKeeperChip`). Each host passes its own key
 * class so the chip looks like that room's keys; the popover keys are this file's own silver keys. Shows who keeps
 * it, or offers to pick a friend card from the gallery. A card that is already a genius takes on one more keep; any
 * other card becomes a keeper named after itself (`makeKeeper`, `lib/geniuses/keeper.ts`). One keeper per thing: picking
 * another moves the keep. "Wear" makes the keeper today's friend, so its missions come from here. Writes only the
 * geniuses store, and the worn card when you press Wear.
 */
"use client"

import { useState } from "react"
import { useBabyAnimalsStore } from "@/lib/baby-animals-store"
import { isOperation } from "@/lib/operations"
import { isSecret } from "@/lib/secrets"
import { useTaskStore } from "@/lib/task-store"
import type { Task } from "@/lib/types"
import type { BabyAnimalPhoto } from "@/lib/baby-animal-photos"
import { keeperOf, type KeepTarget } from "@/lib/geniuses/keeper"
import { useGeniusesStore } from "@/lib/geniuses/store"
import { useAttachmentSrc } from "@/components/use-attachment-src"
import "./keeper-chip.css"

function CardFace({ photo }: { photo: BabyAnimalPhoto }) {
  const src = useAttachmentSrc(photo.uri, photo.sourceUrl)
  return src ? <img className="keeper-face" src={src} alt="" /> : <span className="keeper-face" aria-hidden />
}

export function KeeperChip({
  target,
  title,
  keyClassName = "keeper-key",
  align = "left",
}: {
  target: KeepTarget
  title: string
  /** The host room's key class, so the chip matches its neighbours. */
  keyClassName?: string
  /** Which edge of the chip the popover lines up with. */
  align?: "left" | "right"
}) {
  const geniuses = useGeniusesStore((s) => s.geniuses)
  const photos = useBabyAnimalsStore((s) => s.photos)
  const wornId = useBabyAnimalsStore((s) => s.animalId)
  const [open, setOpen] = useState(false)
  const [note, setNote] = useState("")
  const keeper = keeperOf(geniuses, target)
  const keeperPhoto = keeper ? photos.find((p) => p.animalId === keeper.animalId) : undefined
  // Pack cards start unnamed; an unnamed card can still keep, as "Keeper" until you name it.
  const cards = photos.filter((p) => p.animalId)

  const pick = (p: BabyAnimalPhoto) => {
    const r = useGeniusesStore.getState().makeKeeper({ animalId: p.animalId, faceName: p.displayName, target, title })
    const name = useGeniusesStore.getState().geniuses.find((g) => g.id === r.geniusId)?.name ?? (p.displayName.trim() || "Keeper")
    setNote(`${name} keeps ${title} now.${r.resting ? ` ${name} is resting: wake it on its Genius page (seven keepers at most).` : ""}`)
  }

  return (
    <div className="keeper-chip">
      <button type="button" className={`${keyClassName} keeper-chip-key`} data-no95="" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        {keeperPhoto ? <CardFace photo={keeperPhoto} /> : null}
        {keeper ? `Kept by ${keeper.name}` : "Give this a keeper"}
      </button>
      {open ? (
        <div className={`keeper-pop is-${align}`} role="dialog" aria-label={`Keeper of ${title}`}>
          <p className="keeper-pop-note">
            {keeper
              ? `${keeper.name} keeps ${title}: it asks for steps from here, talks with you about it on its Genius page, and remembers. Pick another friend to hand it over.`
              : `Pick a friend to keep ${title}. It will ask for steps from here, talk with you about it, and remember what you say.`}
          </p>
          {cards.length ? (
            <ul className="keeper-cards">
              {cards.map((p) => {
                const g = geniuses.find((x) => x.animalId === p.animalId)
                const isKeeper = !!keeper && keeper.animalId === p.animalId
                return (
                  <li key={p.id}>
                    <button type="button" className={`keeper-card${isKeeper ? " is-on" : ""}`} disabled={isKeeper} onClick={() => pick(p)} title={g ? `${g.name} keeps ${g.area || "nothing yet"}` : "Not a keeper yet"}>
                      <CardFace photo={p} />
                      <span className="keeper-card-name">{p.displayName.trim() || "Unnamed friend"}</span>
                      {g ? <span className="keeper-card-area">{g.area || "keeper"}</span> : null}
                    </button>
                  </li>
                )
              })}
            </ul>
          ) : (
            <p className="keeper-pop-note">No friend cards yet. Open the friend gallery from the header to add one.</p>
          )}
          <div className="keeper-pop-keys">
            {keeper && keeperPhoto && keeper.animalId !== wornId ? (
              <button
                type="button"
                className="keeper-key"
                data-no95=""
                onClick={() => {
                  useBabyAnimalsStore.getState().wearPhoto(keeperPhoto.id)
                  setNote(`${keeper.name} is today's friend. Its missions come from what it keeps.`)
                }}
              >
                Wear {keeper.name}
              </button>
            ) : null}
            {keeper ? (
              <button
                type="button"
                className="keeper-key"
                data-no95=""
                onClick={() => {
                  useGeniusesStore.getState().dropKeep(keeper.id, target)
                  setNote(`${keeper.name} let go of ${title}. It keeps its memory.`)
                }}
              >
                {keeper.name} lets go
              </button>
            ) : null}
            <button type="button" className="keeper-key" data-no95="" onClick={() => setOpen(false)}>
              Close
            </button>
          </div>
          {note ? <p className="keeper-pop-note is-said" role="status">{note}</p> : null}
        </div>
      ) : null}
    </div>
  )
}

/**
 * The chip on a project item's detail: only for an open, top-level item that has steps (a project), or an Operation.
 * Plain items stay quiet, so the fascia does not grow a key on every task.
 */
export function ItemKeeperChip({ task, keyClassName }: { task: Task; keyClassName?: string }) {
  const hasSteps = useTaskStore((s) => s.tasks.some((t) => t.parentTaskId === task.id))
  if (task.completed || task.parentTaskId || isSecret(task) || !(hasSteps || isOperation(task))) return null
  return <KeeperChip target={{ kind: isOperation(task) ? "operation" : "item", id: task.id }} title={task.title || "this project"} keyClassName={keyClassName} />
}
