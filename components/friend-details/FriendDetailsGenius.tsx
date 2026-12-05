/**
 * components/friend-details/FriendDetailsGenius.tsx — The Genius page of one friend card
 *
 * A card can be the face of one genius (`lib/geniuses/`). Not a genius yet: make it the keeper of an operation or a
 * project (`keeper.ts`), be one of the geniuses you have, or start a new one named after this friend. A genius: a visit
 * chat first (`components/genius-visit.tsx`), then what it keeps (add or let go), what kind of keeper it is, its name,
 * area, charter, status, and what it sees. Edits save as you make them, into the geniuses store, not the personality
 * draft. The lab (`/lab/geniuses`) has its talks, councils, memory and prompts.
 */
"use client"

import { useMemo, useState } from "react"
import { useGoalsStore } from "@/lib/goals-store"
import { useHabitsStore } from "@/lib/habits-store"
import { useTaskStore } from "@/lib/task-store"
import { liveVault } from "@/lib/geniuses/live"
import { areaLines, readArea } from "@/lib/geniuses/read"
import { CHARTER_MAX, MAX_ACTIVE } from "@/lib/geniuses/sanitize"
import { useGeniusesStore } from "@/lib/geniuses/store"
import { useBabyAnimalsStore } from "@/lib/baby-animals-store"
import { KEEP_KIND_LABEL, KEEP_KINDS, keepChoices, keepsOf, type KeepChoice } from "@/lib/geniuses/keeper"
import { GENIUS_STATUSES, type Genius } from "@/lib/geniuses/types"
import { GeniusVisit } from "@/components/genius-visit"
import { PixelIcon } from "@/components/friend-details/PixelIcon"

/** Pick one thing to keep, grouped by kind. Things this genius already keeps are left out. */
function KeepPicker({ label, except, onPick }: { label: string; except: KeepChoice[]; onPick: (c: KeepChoice) => void }) {
  const tasks = useTaskStore((s) => s.tasks)
  const lists = useTaskStore((s) => s.lists)
  const goals = useGoalsStore((s) => s.goals)
  const objectives = useGoalsStore((s) => s.objectives)
  const habits = useHabitsStore((s) => s.tasks)
  const choices = useMemo(() => {
    const have = new Set(except.map((k) => `${k.kind}:${k.id}`))
    return keepChoices({ tasks, lists, goals, objectives, habits }).filter((c) => !have.has(`${c.kind}:${c.id}`))
  }, [tasks, lists, goals, objectives, habits, except])
  if (!choices.length) return null
  return (
    <select
      className="native-select friend-bead-input"
      value=""
      aria-label={label}
      onChange={(e) => {
        const c = choices.find((x) => `${x.kind}:${x.id}` === e.target.value)
        if (c) onPick(c)
      }}
    >
      <option value="">{label}</option>
      {KEEP_KINDS.map((kind) => {
        const rows = choices.filter((c) => c.kind === kind)
        return rows.length ? (
          <optgroup key={kind} label={`${KEEP_KIND_LABEL[kind]}s`}>
            {rows.map((c) => (
              <option key={c.id} value={`${c.kind}:${c.id}`}>{c.title}</option>
            ))}
          </optgroup>
        ) : null
      })}
    </select>
  )
}

function GeniusEditor({ g, faceName }: { g: Genius; faceName: string }) {
  const tasks = useTaskStore((s) => s.tasks)
  const lists = useTaskStore((s) => s.lists)
  const goals = useGoalsStore((s) => s.goals)
  const objectives = useGoalsStore((s) => s.objectives)
  const habits = useHabitsStore((s) => s.tasks)
  const [refused, setRefused] = useState(false)
  const store = useGeniusesStore.getState
  const kept = useMemo(() => keepsOf(g, { tasks, lists, goals, objectives, habits }), [g, tasks, lists, goals, objectives, habits])
  const sees = useMemo(() => areaLines(readArea(g, liveVault())), [g, tasks, habits, goals]) // eslint-disable-line react-hooks/exhaustive-deps
  const keeperKind = g.origin === "operation" ? "operation" : "project"

  return (
    <div className="friend-genius">
      <section className="friend-genius-block is-visit">
        <div className="friend-section-head">
          <h3>
            <PixelIcon name="signpost" size={14} />
            Drop by
          </h3>
          <span className="friend-count">No task on the table</span>
        </div>
        <GeniusVisit genius={g} />
      </section>

      <section className="friend-genius-block">
        <div className="friend-section-head">
          <h3>
            <PixelIcon name="gem" size={14} />
            What {g.name} keeps
          </h3>
          <span className="friend-count">{kept.length}</span>
        </div>
        <ul className="friend-beads">
          {kept.length ? (
            kept.map((k) => (
              <li key={`${k.kind}:${k.id}`} className="friend-bead">
                <span className="friend-keep-kind">{KEEP_KIND_LABEL[k.kind]}</span> {k.title}
                <button type="button" className="friend-bead-x" aria-label={`${g.name} lets go of ${k.title}`} onClick={() => store().dropKeep(g.id, k)}>
                  ×
                </button>
              </li>
            ))
          ) : (
            <li className="friend-tray-note">Nothing yet. Give {g.name} an operation or a project to keep.</li>
          )}
        </ul>
        <KeepPicker label="Keep another…" except={kept} onPick={(c) => store().makeKeeper({ animalId: g.animalId, faceName: faceName || g.name, target: c, title: c.title })} />
      </section>

      <section className="friend-genius-block">
        <div className="friend-section-head">
          <h3>
            <PixelIcon name="heart" size={14} />
            Its charter
          </h3>
          <span className="friend-count">Saves as you type</span>
        </div>
        <div className="friend-genius-fields">
          <label className="friend-genius-field">
            <span className="friend-tray-label">Keeper of</span>
            <select className="native-select friend-bead-input" value={keeperKind} onChange={(e) => store().updateGenius(g.id, { origin: e.target.value as Genius["origin"] })}>
              <option value="project">A project: it has a finish line</option>
              <option value="operation">An operation: it keeps running</option>
            </select>
          </label>
          <label className="friend-genius-field">
            <span className="friend-tray-label">Name</span>
            <input className="friend-bead-input" value={g.name} maxLength={40} onChange={(e) => e.target.value.trim() && store().updateGenius(g.id, { name: e.target.value })} />
          </label>
          <label className="friend-genius-field">
            <span className="friend-tray-label">Area</span>
            <input className="friend-bead-input" value={g.area} maxLength={80} placeholder="Budget and making money" onChange={(e) => store().updateGenius(g.id, { area: e.target.value })} />
          </label>
          <label className="friend-genius-field">
            <span className="friend-tray-label">Status</span>
            <select className="native-select friend-bead-input" value={g.status} onChange={(e) => setRefused(!store().setStatus(g.id, e.target.value as Genius["status"]))}>
              {GENIUS_STATUSES.map((s) => (
                <option key={s} value={s}>{s[0].toUpperCase() + s.slice(1)}</option>
              ))}
            </select>
          </label>
          <label className="friend-genius-field is-wide">
            <span className="friend-tray-label">
              What it wants for you, in your words · {g.charter.length}/{CHARTER_MAX}
            </span>
            <textarea className="friend-bead-input" rows={2} maxLength={CHARTER_MAX} value={g.charter} onChange={(e) => store().updateGenius(g.id, { charter: e.target.value })} />
          </label>
        </div>
        {refused ? <p className="friend-tray-note">At most {MAX_ACTIVE} geniuses are active. Rest or retire one first.</p> : null}
      </section>

      <section className="friend-genius-block">
        <div className="friend-section-head">
          <h3>
            <PixelIcon name="book" size={14} />
            Memory
          </h3>
          <span className="friend-count">{g.notes.length} notes</span>
        </div>
        <details className="friend-genius-sees">
          <summary className="friend-tray-label">What {g.name} sees</summary>
          <pre>{sees}</pre>
        </details>
        <p className="friend-tray-note">
          Talks, councils, memory and prompts: <a href="/lab/geniuses">the geniuses lab</a>.
        </p>
      </section>

      <div className="friend-genius-foot">
        <button type="button" className="friend-key" data-no95="" onClick={() => store().updateGenius(g.id, { animalId: "" })}>
          Stop being {g.name}
        </button>
      </div>
    </div>
  )
}

export function FriendDetailsGenius({ animalId, displayName }: { animalId: string; displayName: string }) {
  const geniuses = useGeniusesStore((s) => s.geniuses)
  const photos = useBabyAnimalsStore((s) => s.photos)
  const store = useGeniusesStore.getState
  const mine = geniuses.find((g) => g.animalId === animalId && animalId)
  const name = displayName.trim()
  const wornElsewhere = (g: Genius) => !!g.animalId && photos.some((p) => p.animalId === g.animalId)
  if (mine) return <GeniusEditor g={mine} faceName={name} />
  return (
    <div className="friend-genius">
      <section className="friend-genius-intro">
        <PixelIcon name="signpost" size={30} />
        <div>
          <span className="friend-brief-kicker">Not a genius yet</span>
          <h3>{name || "This card"} is a friend.</h3>
          <p>
            A genius is a friend who cares about one area of your life. It gives assignments only from that area,
            answers your reasons, and remembers what you said.
          </p>
        </div>
      </section>

      <section className="friend-genius-block">
        <div className="friend-section-head">
          <h3>
            <PixelIcon name="signpost" size={14} />
            Make {name || "this card"} a keeper
          </h3>
        </div>
        <p className="friend-tray-note">Point it at one operation or project. It takes the thing&rsquo;s name, and you can write its charter next.</p>
        <KeepPicker
          label="Pick an operation or a project…"
          except={[]}
          onPick={(c) => store().makeKeeper({ animalId, faceName: name || "Keeper", target: c, title: c.title })}
        />
      </section>

      <section className="friend-genius-block">
        <div className="friend-section-head">
          <h3>
            <PixelIcon name="heart" size={14} />
            Or take a genius you have
          </h3>
        </div>
        <div className="friend-genius-keys">
          {geniuses.map((g) => (
            <button key={g.id} type="button" className="friend-key" data-no95="" onClick={() => store().updateGenius(g.id, { animalId })} title={g.area}>
              Be {g.name}{wornElsewhere(g) ? " (moves from its other card)" : ""}
            </button>
          ))}
          <button
            type="button"
            className="friend-key is-primary"
            data-no95=""
            disabled={!animalId}
            onClick={() => store().addGenius({ name: displayName.trim().slice(0, 40) || "New genius", animalId, area: "", charter: "", origin: "goal" })}
          >
            New genius
          </button>
        </div>
      </section>
    </div>
  )
}
