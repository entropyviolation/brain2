/**
 * lib/report-bimby/types.ts — The shapes of a status report and what BIM proposes from it
 *
 * A report is one chat message that says several things at once ("started my period, took 1
 * ibuprofen, only 3 left, been on youtube for hours"). The Report BIMBY turns it into a plan:
 * a thought trace and a list of effects. An effect is one proposed change with the reasons for
 * it, the evidence it rests on, and fields the person can edit. Nothing is written until the
 * person accepts an effect, and an accept reads the fields as they are then.
 */


/** `line`: one command the executor already runs (Stream BIMBY). Accept sends the field to the executor. */
/** `verdict` and `feeling`: a plan-to-outcome link and a feeling on its scales (`lib/follow-through/`). Accept confirms the record. */
/** `person`, `person-note`, `birthday`, `reminder`, `plan-entry`, `intention`: the Social BIMBY (`lib/social-bimby/`). */
/** `amend`: a change to an open task a brain dump names again; `pattern`: a thought pattern to confirm (`lib/dump-bimby/`). */
/** `item-note`, `consider`, `fact`, `place`, `kin`, `relation`, `seen`, `todo`, `step`, `contact`, `group`, `met`, `merge`: the Graph BIMBY (`lib/graph-bimby/`), told about one item or a group from the GRAPH tab. */
/** `entry-edit`, `entry-delete`, `entry-add`, `habit-cell`, `todo-done`, `day-note`: the Recap BIMBY (`lib/recap-bimby/`), a correction to a day said back. `ref` is the row, habit or item id. */
/** `file`: a to-do, item, note, event or check-off from the Filing BIMBY (`lib/filing-bimby/apply.ts`); `as` says which. */
/** `claim`: a correction to self-claims from the Correct BIMBY (`lib/correct/`); `about` lists the claims it matched, `ref` the line said. */
/** `operation-setup`: a hub card from Operation setup (`lib/operation-setup/`). `ref` is the card JSON. Accept applies it; reject records a lesson and writes nothing. */
/** `day`: a change to the live day plan (`lib/plan-bimby/day/update.ts`); `op` says which, `ref` is the plan id. */
export type EffectKind =
  | "inventory"
  | "cycle"
  | "intake"
  | "timeblock"
  | "sleep"
  | "line"
  | "verdict"
  | "feeling"
  | "person"
  | "person-note"
  | "birthday"
  | "reminder"
  | "plan-entry"
  | "intention"
  | "day"
  | "amend"
  | "pattern"
  | "item-note"
  | "consider"
  | "fact"
  | "place"
  | "kin"
  | "relation"
  | "seen"
  | "todo"
  | "step"
  | "contact"
  | "group"
  | "met"
  | "merge"
  | "entry-edit"
  | "entry-delete"
  | "entry-add"
  | "habit-cell"
  | "todo-done"
  | "day-note"
  | "file"
  | "claim"
  | "operation-setup"

export type EffectStatus = "pending" | "working" | "applied" | "rejected" | "failed"

export interface EffectField {
  key: string
  label: string
  type: "text" | "number" | "datetime" | "select"
  /** Always a string, so an input can hold it. `datetime` is `YYYY-MM-DDTHH:mm` local. */
  value: string
  options?: string[]
}

export interface Effect {
  id: string
  kind: EffectKind
  /** One line, as the proposal reads before any edit. */
  title: string
  /** Why BIM proposes this, step by step. */
  reasoning: string[]
  /** Facts it rests on: tracked time, Chrome visits, the current inventory count. */
  evidence: string[]
  fields: EffectField[]
  status: EffectStatus
  /** For a `day` effect: `add`, `done`, `feel` or `first`. */
  op?: string
  /** The record this effect confirms (a step or feeling id in the follow-through ledger). */
  ref?: string
  /** Tidy up: older steps that said the same thing (`sameThread`). Accept or Reject decides them with `ref`. */
  also?: string[]
  /** Graph BIMBY: the item ids this change is about (the node or nodes you told BIM about). */
  about?: string[]
  /** What happened on accept: the writer's reply, or why it failed. */
  result?: string
  /** The heading this change sits under on a long card ("People", "Plans"). */
  group?: string
  /** How far it goes past what was said. Absent: you said it. */
  sure?: "implied" | "guess"
  /** What the plan rules could not place ("Log the rest", a brief). A model's reading replaces it (`lib/dump-bimby/deep-run.ts`). */
  leftover?: true
  /** A question to answer before this is saved. Accept all leaves it alone: only its own Yes saves it. */
  ask?: string
  /** Your notes on this change, left from the Approve or Tidy up board. Kept with the change; nothing reads them yet. */
  comments?: EffectComment[]
}

export interface EffectComment {
  /** ISO. */
  at: string
  text: string
}

export interface ReportPlan {
  id: string
  /** The message as sent. */
  text: string
  /** ISO. When it was sent; "now" for every relative phrase in it. */
  at: string
  /** The reading, in order: what was found in the message and what was looked up. */
  trace: string[]
  effects: Effect[]
  /** Graph BIMBY: the item the words were about (the GRAPH tab draws the waiting changes on it). A group lists every id. */
  about?: string
  aboutIds?: string[]
  /** A Tidy up batch, one per night (`lib/follow-through/tidy.ts`), not a reply to a message. Approve leaves it out. */
  tidy?: boolean
}

export const fieldValue = (effect: Effect, key: string): string => effect.fields.find((f) => f.key === key)?.value ?? ""
