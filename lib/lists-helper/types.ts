/**
 * lib/lists-helper/types.ts — Shapes shared by the Lists BIMBY's tools, parser, and session
 *
 * The helper is a small set of typed tools over lists and items. A tool never writes: it reads a `World`
 * (a snapshot) and returns either an answer or a `Plan`. A plan is applied only after the person approves it,
 * through a `Port` that reaches the stores. Plan: `components/Lab/ListsHelper/README.md`.
 */

import type { ItemMergePlan } from "@/lib/item-merge"
import type { DueFilter } from "./dates"
import type { AffirmationLogs } from "@/lib/affirmation-type"
import type { Folder, ItemTypeDefinition, List, Task } from "@/lib/types"

/** Everything a tool may read. Never mutated. */
export interface World {
  tasks: Task[]
  lists: List[]
  types: ItemTypeDefinition[]
  /** Folders, for filing a new list. Omitted in a snapshot that has none. */
  folders?: Folder[]
  /** Morning-ritual and said-aloud logs, for the Affirmation type's built-in counts. Omitted in a snapshot that has none. */
  affirmations?: AffirmationLogs
}

export type ToolName =
  | "find-items"
  | "find-duplicates"
  | "merge-items"
  | "exclusive-type"
  | "copy-attributes"
  | "retype-items"
  | "add-items"
  | "paste-items"
  | "collect-items"
  | "merge-lists"
  | "lookup-id"
  | "shopping-list"
  | "view-feature"
  | "doc-update"
  | "list-setup"
  | "add-books"
  | "which-of"
  | "list-link"
  | "lasts"
  | "log-event"

/** One call to one tool, with every name already resolved to an id. */
export type ToolCall =
  | { tool: "find-items"; typeId?: string; listId?: string; text?: string; lacksAttribute?: string }
  | { tool: "find-duplicates"; typeId?: string; listId?: string }
  | { tool: "merge-items"; ids: string[]; survivorId?: string }
  | { tool: "exclusive-type"; keep: string; drop: string }
  | { tool: "copy-attributes"; fromItemId: string; typeId?: string; listId?: string }
  | {
      tool: "retype-items"
      to: string
      from?: string
      listId?: string
      /** Make this item type first, and use it as `to` (which is then ignored). */
      newTypeName?: string
      /** "and NOT be item type Task": if the list pins this type, the pin moves to the new type so its items stop reading as it. */
      dropTypeId?: string
    }
  | { tool: "add-items"; listId: string; titles: string[]; attributes: Record<string, string> }
  | {
      tool: "paste-items"
      listId: string
      /** A pasted block, header by header. An empty `name` is the bullets that came before any header. */
      sections: { name: string; titles: string[] }[]
      /** Give a section's tag to an item already on the list with that name, instead of adding it twice. */
      mergeExisting: boolean
      /** Lines the 500-item cap left out, said back in the plan. */
      dropped?: number
    }
  | { tool: "collect-items"; filter: CollectFilter; dest: CollectDest }
  | { tool: "merge-lists"; listIds: string[]; /** The list that stays. Defaults to the one holding the most items. */ keepId?: string; /** An existing item type every merged item becomes. */ typeId?: string; /** Make this item type first, and use it (then `typeId` is ignored). */ newTypeName?: string }
  | {
      tool: "shopping-list"
      /** The list to fill: made new, or added to when one by that name exists. */
      name: string
      /** Things the list must hold: matched to an item found, or made new on the list. */
      mustHave: string[]
      /** Buy lists the person said to leave out. */
      skipListIds?: string[]
    }
  | {
      tool: "view-feature"
      op: "add"
      listId: string
      /** A prebuilt kind from `lib/list-view-features/catalog.ts`; the request only fills its slots. */
      kind: "semantic-search"
      label: string
      attributeId: string
    }
  | {
      tool: "view-feature"
      op: "add"
      listId: string
      kind: "hide-toggle"
      /** Legend while every row is showing. Pressed, the button reads `showLabel`. */
      label: string
      showLabel: string
      /** Every one must hold for a row to be hidden. */
      matches: { attributeId: string; value: string }[]
    }
  | { tool: "view-feature"; op: "remove"; listId: string; featureId: string }
  | {
      tool: "doc-update"
      listId: string
      /** The pasted document, whole. Read again at apply, so the plan written is the plan approved. */
      doc: string
      /** "rename all": every matched item takes the doc's name, not only long captured titles. */
      renameAll?: boolean
    }
  | { tool: "list-setup"; listId: string; ops: ListSetupOp[] }
  | {
      tool: "add-books"
      listId: string
      /** Books read from a pasted recommendation text: author, title, why, and the section over them. */
      books: { author: string; title: string; note: string; section: string; orWith?: string }[]
      /** Lines of the text that were neither a thing nor a header. */
      skipped?: number
      /** The ask said "that aren't already on it": a thing on the list is not touched, not even with a note. */
      onlyNew?: boolean
      /** What was decided about lines that named more than one thing, for the plan to say. */
      asides?: string[]
    }
  | { tool: "which-of"; listId: string; books: { author: string; title: string; note: string; section: string; orWith?: string }[] }
  | {
      tool: "list-link"
      /** The list whose items are copied. */
      sourceListId: string
      /** The list they join. */
      targetListId: string
      /** now: the items there today, once. future: only items added from here on. both: today's and every later one. */
      when: "now" | "future" | "both"
    }
  /** "How long does a bottle of shampoo usually last me?": paired start and end dates of items with that name. */
  | { tool: "lasts"; words: string }
  /** "Shampoo ran out": a logged date attribute on one item gets today (or a named day). */
  | { tool: "log-event"; itemId: string; attributeId: string; date: string }
  | { tool: "lookup-id"; what: LookupKind; words: string; /** Narrow lists to those in this folder. */ folderId?: string; /** Narrow items to this primary type. */ typeId?: string }

/** One edit to a list's own settings, attributes or items' values. Attribute names are resolved when planned. */
export type ListSetupOp =
  | { op: "describe"; text: string }
  | { op: "rename"; name: string }
  | { op: "item-label"; label: string }
  | { op: "flag"; key: "scheduleable" | "sentThisWeek"; on: boolean }
  /** A new attribute column on the list. `defaultValue` fills new items, and existing ones that hold none when `backfill`. */
  | { op: "attribute"; name: string; type: "string" | "number" | "boolean" | "selection" | "datetime"; options?: string[]; display?: "checkbox" | "switch"; defaultValue?: string; backfill?: boolean }
  /** New items on the list start with this value. */
  | { op: "default"; attribute: string; value: string }
  /** Give this value to items on the list: every one, or only those holding none. */
  | { op: "fill"; attribute: string; value: string; onlyEmpty?: boolean }
  /** Checking an item off sets this attribute to this value (a list rule on completion). */
  | { op: "check-sets"; attribute: string; value: string }
  /** A Default-view button that hides items whose attribute holds the value ("Hide found" / "Show found"). */
  | { op: "hide-button"; attribute: string; value: string; label?: string; showLabel?: string }
  /**
   * Checking an item opens a window asking for these, all optional. Each is a few words ("where I got it",
   * "how much it cost"); a missing attribute is made, its kind read from the words (`lifecycle.ts`).
   */
  | { op: "check-prompt"; fields: string[] }
  /** This attribute keeps every dated value (satisfaction over time). */
  | { op: "log"; attribute: string }
  /** "Mark that it ran out": a logged date attribute, and the list learns how long an item lasts (start to it). */
  | { op: "event"; name: string }
  /** Items on this list whose attribute holds the value also join another list, made when missing ("Obtained"). */
  | { op: "auto-list"; listName: string; attribute: string; value: string }

export type LookupKind = "list" | "item" | "folder" | "type"

/** One possible match for a lookup: a key the person can click to choose it. */
export interface Candidate {
  id: string
  label: string
  /** Small second line: the folder a list is in, the type of an item. */
  detail?: string
  /** The line sent when it is clicked. */
  text: string
  /** The line that opens this one's detail (items, folder, types) so it can be judged before it is picked. */
  peek?: string
  /** The "Other…" key: it opens a search by other words rather than naming one thing. */
  other?: boolean
}

/** Which existing items to gather. Every part given must hold; at least one is required. */
export interface CollectFilter {
  typeId?: string
  /** Items must be on all of these lists. */
  inListIds?: string[]
  /** Items must be on at least one of these lists. */
  inAnyListIds?: string[]
  /** Items must be on none of these lists. */
  notInListIds?: string[]
  due?: DueFilter
  /** Finished items are left out unless this is true. */
  includeDone?: boolean
}

/** Where they go: a list that exists, or a list to make (with its folder and item type, which may be made too). */
export type CollectDest =
  | { listId: string }
  | {
      newList: {
        name: string
        /** An existing folder to file it in. */
        folderId?: string
        /** A folder to make (named by the person), when none by that name exists. */
        newFolderName?: string
        /** An existing item type the list pins. */
        typeId?: string
        /** An item type to make, which the list pins. */
        newTypeName?: string
      }
    }

/** One item edit: the patch to write and the values it replaces, for undo. */
export interface ItemChange {
  id: string
  title: string
  patch: Record<string, unknown>
  before: Record<string, unknown>
  /** One short clause: what happens to this item. */
  note: string
}

/** A line of the impact table: "142 items · primary type Task → Book". */
export interface Impact {
  count: number
  label: string
}

export interface Plan {
  tool: ToolName
  title: string
  /** What will happen, in plain sentences. */
  summary: string[]
  impacts: Impact[]
  /** Up to eight item names, so the person can see real rows. */
  samples: string[]
  /** Things left alone on purpose, and why. */
  warnings: string[]
  /** Short label for the progress bar while a big plan is written: "Rewriting Book items". */
  working?: string
  /** How the tool got there, one line per stage, shown in the chat. */
  trace?: string[]
  /** True when this is not a standing rule: it runs once and new items are not affected. */
  oneTime: boolean
  changes: ItemChange[]
  merge?: ItemMergePlan
  /** Several merges, run in order (`doc-update` only). Patches in `changes` are written against the merged rows. */
  merges?: ItemMergePlan[]
  /** A list's own attributes as they are and as they will be (`doc-update` only): definitions are only added, options only grow. */
  listAttrs?: { before: List; after: List }
  /** The one attribute id a `doc-update` may write a value to: its Status attribute. */
  docStatusId?: string
  creates?: Task[]
  /** A list, folder, or item type made first so the changes have somewhere to land. Undo takes them away again. */
  setup?: { list?: List; folder?: Folder; fileInFolderId?: string; type?: ItemTypeDefinition; /** A list whose pinned types change (`retype-items` only): the list as it will be. */ repin?: List }
  /** Lists folded into another and taken away once their items have moved (`merge-lists` only). Undo puts them back. */
  dropLists?: { list: List; folderId?: string }[]
  /** A list's Default view as it is and as it will be (`view-feature` only). Only `defaultView` may differ. */
  listView?: { before: List; after: List }
  /** A list's own settings as they are and as they will be (`list-setup` only). `keys` names the fields that differ. */
  listEdit?: { before: List; after: List; keys: string[] }
  /**
   * A second list a `list-setup` changes (the list an `auto-list` op fills): only `membershipRules` and
   * `itemAttributes`, and both only grow.
   */
  otherListEdit?: { before: List; after: List; keys: ("membershipRules" | "itemAttributes")[] }
  /** Connected-list links a `list-link` makes (`List.linkedTargetListIds`). Undo takes them off again. */
  links?: { sourceListId: string; targetListId: string }[]
  /** The attribute ids `list-setup` or `add-books` may write values to. */
  setupAttrIds?: string[]
  /** Items touched in all (changes, discards, creates). Over `CONFIRM_COUNT_ABOVE` the person types the number. */
  total: number
  /** Stable text for the exact effect. Apply recomputes the plan and refuses if this differs. */
  signature: string
}

/** Above this many touched items, "yes" is not enough: the person types the count back. */
export const CONFIRM_COUNT_ABOVE = 25

export interface DupGroup {
  /** Sorted ids joined; the key a dismissal is remembered by. */
  key: string
  ids: string[]
  /** Why they look alike, short. */
  why: string
}

export type ToolResult =
  | { kind: "answer"; text: string; rows?: string[]; trace?: string[]; candidates?: Candidate[] }
  | { kind: "groups"; groups: DupGroup[]; scope: string }
  | { kind: "plan"; plan: Plan }
  | { kind: "error"; text: string }

/** The doors a plan is applied through. The browser binding is `port.ts`; tests pass a fake. */
export interface Port {
  world(): World
  now(): Date
  commit(id: string, patch: Record<string, unknown>): void
  /**
   * Many item edits as one write: one store update, one History save. Returns how many items were found and
   * changed. This is the door for any plan over a handful of items; `commit` one at a time re-saves the whole
   * store per item and freezes the window on a thousand.
   */
  commitMany(changes: { id: string; patch: Record<string, unknown> }[]): number
  /** Bulk replace, as the Lists merge does. Discards are tombstoned. */
  replaceTasks(next: Task[], tombstoneIds: string[]): void
  addItem(task: Task): void
  /** Make a list, a folder, or an item type, and file a list in a folder. Only `collect-items` calls these. */
  addList(list: List): void
  /** Replace a list's own fields (its pinned item types). Only `retype-items` with `dropTypeId` calls this. */
  updateList(list: List): void
  removeList(id: string): void
  /** Connect two lists (A's items also join B), and take that link off again. Only `list-link` calls these. */
  addListLink(sourceListId: string, targetListId: string): void
  removeListLink(sourceListId: string, targetListId: string): void
  addFolder(folder: Folder): void
  removeFolder(id: string): void
  fileList(folderId: string, listId: string): void
  addType(type: ItemTypeDefinition): void
  removeType(id: string): void
  removeItem(id: string): void
  untombstone(ids: string[]): void
  isDismissed(key: string): boolean
  dismiss(key: string): void
}

/** What undo needs: the old values of every edited item, the pre-merge rows, the ids made. */
export interface Undo {
  label: string
  patches: { id: string; before: Record<string, unknown> }[]
  /** Rows as they were before a merge: the survivor, the discards, and any item whose links were retargeted. */
  rows: Task[]
  created: string[]
  tombstoned: string[]
  /** What a plan made besides items. */
  made?: { listId?: string; folderId?: string; typeId?: string; /** The list fills itself by a rule (`list-setup` auto-list): undo takes it away even with items on it. */ listFills?: boolean }
  /** A list whose pinned types a plan changed, as it was before. */
  repinned?: List
  /** Lists a merge took away, and the folder each was in. */
  removedLists?: { list: List; folderId?: string }[]
  /** A list whose Default view a plan changed, as it was before. */
  relisted?: List
  /** A list's own fields a `list-setup` changed: each key with its old value (null when it was absent). */
  listEdited?: { listId: string; before: Record<string, unknown> }
  /** The second list a `list-setup` changed: each key with its old value (null when it was absent). */
  otherListEdited?: { listId: string; before: Record<string, unknown> }
  /** Links a plan made. */
  linked?: { sourceListId: string; targetListId: string }[]
  /** A list whose attributes a plan changed: its attributes as they were before. */
  reattributed?: { listId: string; itemAttributes: List["itemAttributes"] }
}
