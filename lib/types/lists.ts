/** Room types: lists. Split from the old lib/types.ts; import from "@/lib/types". */
import type { AttributeDefinition, AttributeValue } from "./attributes"
import type { ItemType, ItemTypeRule } from "./item"
import type { Task } from "./task"

// Custom graph types
export interface GraphNode {
  id: string
  task: Task
  position: {
    x: number
    y: number
  }
  isOnCriticalPath: boolean
  isSelected: boolean
}

export interface GraphEdge {
  id: string
  source: string
  target: string
  isOnCriticalPath: boolean
}

// Custom user lists (shown as "Lists" in the UI). Historically named
// `TaskCategory`; renamed to `List` in the category→list migration.
/** Which date a "within N days" membership condition reads. `attr:<id>` is a datetime attribute. */
export type MembershipDateField = "deadline" | "scheduledDate" | "createdAt" | "completedDate" | `attr:${string}`

/** One test an item must pass to join a rule list (`lib/list-membership-rules.ts`). */
export type MembershipCondition =
  | { kind: "type"; typeIds: string[] }
  | { kind: "onLists"; listIds: string[]; mode: "any" | "all" | "none" }
  | { kind: "dateWithin"; field: MembershipDateField; direction: "next" | "past"; days: number; includeOverdue?: boolean }
  | {
      kind: "attribute"
      attributeId: string
      op: "is" | "isNot" | "contains" | "gt" | "lt" | "isSet" | "isEmpty"
      value?: string | number | boolean
    }
  | { kind: "tag"; tags: string[]; mode: "any" | "all" | "none" }
  | { kind: "done"; done: boolean }
  /**
   * One-hop ego pattern (LINKS_REDESIGN L7.1): has / has not relation R
   * (or any relation under R) to one item, or to any item of these types.
   * Reads both stored directions.
   */
  | { kind: "link"; relation: string; mode: "has" | "hasNot"; targetId?: string; targetTypeIds?: string[] }

/** Items matching all (or any) of the conditions join the list. Empty never matches. */
export interface ListMembershipRule {
  id: string
  /** Missing = on. */
  enabled?: boolean
  match: "all" | "any"
  conditions: MembershipCondition[]
}

export interface List {
  id: string
  name: string
  color: string
  description?: string
  createdAt: Date
  order?: number // for custom ordering
  /** Parent list for nested lists / sublists (Feature 8, Worker H). */
  parentListId?: string
  /**
   * Other lists that receive this list's items (membership, not nesting).
   * A→B is stored only on A; B's settings derives "receives from A".
   * See `components/Lists/LIST_LINKS.md`.
   */
  linkedTargetListIds?: string[]
  /**
   * Auto-add rules: items matching any enabled rule join this list
   * (e.g. every Book, or everything due within 7 days). See
   * `lib/list-membership-rules.ts` and `components/Lists/LIST_RULES.md`.
   */
  membershipRules?: ListMembershipRule[]
  /** Also take items off when they stop matching (only items a rule added). */
  membershipRulesSync?: boolean
  /**
   * Send to Scheduler. Only `true` puts this list's items in the Scheduler.
   * Omitted and false do not. A dated list, such as a trip itinerary, is
   * scheduled on its own and is not sent unless this is on.
   */
  scheduleable?: boolean
  // Optional custom icon (orb path or uploaded data URL) for the Lists view.
  icon?: string
  /**
   * Hide this list from the Lists tab's global All directory / All Items.
   * Undefined inherits: lists under Module Lists (and unfiled module-created
   * lists) are hidden. `false` shows the list in All even inside that tree.
   */
  hiddenFromGlobalAll?: boolean
  /**
   * This list mirrors a store's cart (`"amazon"`). Set by `lib/shopping-cart/`
   * when the Brain2 Chrome extension sends a cart; the next cart from that
   * store updates this list instead of making another.
   */
  cartStore?: string
  /** Workspace module that created this list (auto-filed under Module Lists). */
  createdByModuleId?: string
  /**
   * Slot role from a module package (`lib/module-package.ts`). Set only on a
   * list `installModulePackage` just minted. Lists that already exist omit it.
   */
  moduleSlotId?: string
  /**
   * Default item *type* for new rows in this list (e.g. "book"). Applied by
   * `withListMembership` when the item has no meaningful type yet. Must be on
   * `itemTypeIds` when that allowlist is set (List Settings keeps them in sync).
   */
  itemTypeId?: ItemType
  /**
   * Item types assigned to this list (allowlist). New items use `itemTypeId` as
   * the default; the list schema unions attributes from every allowed type.
   * Undefined with a lone `itemTypeId` means just that type. Empty / missing
   * both = generic items. See `lib/list-item-types.ts`.
   */
  itemTypeIds?: ItemType[]
  // Optional attribute schema applied to items in this list (spec §5). Items
  // belonging to multiple lists get the union of their lists' attributes. When
  // the list has assigned types, those type schemas are layered under
  // list-specific attributes (`itemAttributes`) (e.g. "Recommended by" on a
  // reading list).
  itemAttributes?: AttributeDefinition[]
  /** Default attribute values applied when new items are added to this list. */
  defaultAttributeValues?: Record<string, AttributeValue>
  /** Attribute ids shown in the list table view (defaults to all itemAttributes). */
  displayedAttributes?: string[]
  /**
   * Per-list spreadsheet layout (sort / filter / freeze / widths / visible
   * column ids). Independent of `displayedAttributes` and `detailsColumns`.
   */
  sheetConfig?: import("@/lib/spreadsheet-contract").SheetViewConfig
  /**
   * Ordered Details-table column ids for this list (attribute ids and
   * `__field_*__` built-ins). Independent of `sheetConfig.columnIds`.
   * Undefined = current Details defaults (schema / `displayedAttributes`, plus
   * Next Actions urgency / importance / scheduled). `[]` = Name only.
   */
  detailsColumns?: string[]
  /**
   * Which display modes are *offered* (selectable via the toolbar) for this
   * list. Undefined = all modes offered (backwards-compatible default).
   */
  enabledDisplays?: ListDisplayMode[]
  /**
   * Extra checklist tick columns besides Completed. Undefined = Completed only.
   * `"missed"` adds a Missed opportunity checkbox. List Settings → View mode
   * settings → Checklist view mode settings.
   */
  checklistCheckboxVars?: ChecklistCheckboxVar[]
  /**
   * Default view reading-row chrome for this list. Undefined = built-in layout
   * (pip, 16px orb, name, type, U·I, date, first attribute chips). Custom
   * prefs apply only when `custom === true`. Independent of Details
   * `detailsColumns` and Spreadsheet `sheetConfig`.
   * List Settings → View mode settings → Default view mode settings.
   */
  defaultView?: ListDefaultView
  /**
   * Buttons for selected items on this list ("Mark owned", "Add to Christmas
   * list", "Push"), shown on BIM chat's list card. On `na-smart-daily` they
   * show on every day's To Do card. Made, renamed and removed in plain words
   * by the List Actions BIMBY (`lib/list-actions-bimby/`). A button with
   * `until` hides after that day.
   */
  selectionActions?: ListSelectionAction[]
  /**
   * Next Actions auto-archive list. Set when sync creates or adopts
   * **Completed** / **Missed Opportunities**.
   */
  autoArchive?: "completed" | "missed"
  /**
   * Put away: hidden from filing pickers and the Gardener, kept whole. The Gardener's Retire job proposes it for a
   * list untouched for months (`lib/gardener/retire.ts`); the person accepts. The Inbox BIMBY already skips it; the Lists room still shows it (planned).
   */
  archived?: boolean
  /** ISO time it was put away. */
  archivedAt?: string
  /**
   * List-scoped automation/validation rules. These compose with the item type's
   * rules and apply to an item across *all* its lists (e.g. on a "Books to Buy"
   * list: when purchased = true, set owned = true).
   */
  rules?: ItemTypeRule[]
  /**
   * Sent this week. Off unless `true`. Items can be marked sent on their
   * detail; sent rows hide until Show sent. A previous week's sends leave
   * this list at the week boundary and are not deleted. Missing means off.
   */
  sentThisWeek?: boolean
  /** Singular label for items in this list (e.g. book, habit). Next Actions defaults to "task". */
  itemLabel?: string
  /**
   * Built-in Reminders list. Set when that list is created or adopted.
   * Rename keeps the flag. Delete is refused. See `lib/reminders.ts`.
   */
  reminderList?: boolean
  /**
   * Built-in People I Know list. Set when that list is created or adopted.
   * Rename keeps the flag. Delete is refused. See `lib/people-i-know.ts`.
   */
  peopleList?: boolean
  /**
   * Built-in People I follow on Instagram list. Set when that list is created
   * or adopted by name. Rename keeps the flag. Delete is refused.
   * See `lib/instagram-lists.ts`.
   */
  instagramFollowingList?: boolean
  /**
   * Built-in People who follow me on Instagram list. Set when that list is
   * created or adopted by name. Rename keeps the flag. Delete is refused.
   * One username is one item and may sit on both Instagram lists.
   * See `lib/instagram-lists.ts`.
   */
  instagramFollowersList?: boolean
  /**
   * One of the Instagram analysis lists (mutuals, no follow-back, fans,
   * pending requests, blocked). Set when the summary.json import creates or
   * adopts the list. Rename keeps it. Delete is allowed; the next import
   * makes the list again. A duplicate does not copy this.
   * See `lib/instagram-lists.ts`.
   */
  instagramAnalysisList?: "mutuals" | "nofb" | "fans" | "pending" | "blocked"
  /**
   * Gift ideas list for one person. Set when Close creates or adopts the list.
   * The person's item title is not the identity: a rename updates `name`, and
   * two people with the same title keep two lists. A duplicate does not copy
   * this. Delete is allowed. See `lib/gift-ideas.ts`.
   */
  giftIdeasPersonId?: string
  /**
   * The name Brain2 last wrote on a Gift ideas list. The name follows the
   * person only while `name` still equals this, so a person's rename of the
   * list sticks. Absent on older lists: then a name starting "Gift ideas for "
   * counts as automatic.
   */
  giftIdeasAutoName?: string
  /** Tabs shown in item detail view for items in this list (unioned with the type's panels). */
  detailPanels?: ItemDetailPanel[]
  /** Panels to hide even if the item type (or another list) would show them. */
  hiddenDetailPanels?: ItemDetailPanel[]
  /**
   * Checking an item on this list opens a small window that asks for these attributes, all optional
   * (where it came from, when, what it cost, how happy you are with it). Skip writes nothing.
   * Shown by `components/Lists/CheckPromptHost.tsx`; set by the Lists BIMBY (`list-setup` op `check-prompt`).
   */
  checkPrompt?: ListCheckPrompt
  /**
   * How long one of these lasts: from `startAttributeId` (a date; absent = the day it was checked off) to
   * `endAttributeId` (a logged date such as "Ran out"). The Lists BIMBY answers "how long does X last me"
   * from every item with that name (`lib/lists-helper/lasts.ts`).
   */
  lasts?: { startAttributeId?: string; endAttributeId: string }
}

/** `List.checkPrompt`: what to ask when an item is checked off. */
export interface ListCheckPrompt {
  /** Attribute ids asked for, in order. A date one starts at today. */
  attributeIds: string[]
  /** Window title. Default "Checked off". */
  title?: string
}

/** One thing a list button does to each selected item, in order. */
export type SelectionEffect =
  | { kind: "complete" }
  | { kind: "reopen" }
  | { kind: "add-to-list"; listId: string }
  /** Off the list the button lives on (and its same-named twins on the card). */
  | { kind: "leave-list" }
  | { kind: "remove-from-list"; listId: string }
  | { kind: "set-attribute"; attributeId: string; value: AttributeValue; name?: string }
  | { kind: "add-tag"; tag: string }
  /** Same push as Home → To Do: next day, week, or month. */
  | { kind: "push-period"; period: "day" | "week" | "month" }

/** A button on a list for selected items (`List.selectionActions`). */
export interface ListSelectionAction {
  id: string
  label: string
  effects: SelectionEffect[]
  /** Last day shown, `YYYY-MM-DD`. After it the button hides; its words stay until removed. */
  until?: string
  /** ISO time it was made. */
  createdAt: string
  /** The words it was made from. */
  said?: string
}

export type ItemDetailPanel =
  | "details"
  | "scheduling"
  | "dependencies"
  | "subtasks"
  | "analysis"
  | "time"
  | "body"
  | "notes"
  | "resources"

/**
 * The presentation modes the Lists "File Manager" can render a list's contents
 * in. Canonical definition lives here so it can be referenced on the data model
 * (`List.enabledDisplays`); `lib/lists-ui-store.ts` re-exports it as
 * `ListDisplay` for its UI-only "active display" preference.
 *
 * Kanban is a Modules workspace view only — not a Lists-tab display mode.
 */
export const LIST_DISPLAY_MODES = ["default", "checklist", "icons", "table", "spreadsheet", "gallery", "documents"] as const
export type ListDisplayMode = (typeof LIST_DISPLAY_MODES)[number]

/** Ticks shown in Lists checklist view. Default is Completed only. */
export const CHECKLIST_CHECKBOX_VARS = ["completed", "missed"] as const
export type ChecklistCheckboxVar = (typeof CHECKLIST_CHECKBOX_VARS)[number]

/** Chrome bits a list can show or hide on Default reading rows. */
export const DEFAULT_VIEW_CHROME_KEYS = [
  "pip",
  "orb",
  "type",
  "priority",
  "date",
  "tags",
  "listNames",
  "estimate",
  "description",
  "attributeChips",
] as const
export type DefaultViewChromeKey = (typeof DEFAULT_VIEW_CHROME_KEYS)[number]
export type DefaultViewDensity = "comfortable" | "compact"

/**
 * Per-list Default display. Undefined / `custom !== true` keeps the built-in
 * reading row. Extra attribute ids are compact meta only — not a column grid.
 */
export interface ListDefaultView {
  custom?: boolean
  show?: Partial<Record<DefaultViewChromeKey, boolean>>
  extraAttributeIds?: string[]
  density?: DefaultViewDensity
  /**
   * Default-view row order. Independent of `custom` (a list can sort without
   * customizing its row chrome). Unset = `custom` (stored order). See
   * `lib/list-item-sort.ts`.
   */
  sort?: ListItemSort
  /**
   * Prebuilt view features hooked onto this list's Default display (a labelled
   * semantic search bar, a hide/show button, …). Independent of `custom`. The
   * Lists BIMBY adds them by filling the slots of a kind from `lib/list-view-features/`.
   */
  features?: ListViewFeature[]
}

/** Kinds of prebuilt Default-view feature. The catalog is `lib/list-view-features/catalog.ts`. */
export const LIST_VIEW_FEATURE_KINDS = ["semantic-search", "hide-toggle"] as const
export type ListViewFeatureKind = (typeof LIST_VIEW_FEATURE_KINDS)[number]

/** One attribute value a hide button matches. Every match on a button must hold. */
export interface ListViewFeatureMatch {
  attributeId: string
  /** Compared without case. A multi-value hits when any entry equals it. */
  value: string
}

/**
 * One prebuilt feature on a list's Default display.
 *
 * `semantic-search`: a bar labelled `label`; typing ranks the rows by how closely
 * the terms of `attributeId` mean the words typed (`lib/list-view-features/semantic-search.ts`).
 *
 * `hide-toggle`: a button labelled `label`. Pressed, it reads `showLabel` and hides
 * rows that match every entry of `matches` (`lib/list-view-features/hide-toggle.ts`).
 * `attributeId` is the first match's attribute.
 */
export interface ListViewFeature {
  id: string
  kind: ListViewFeatureKind
  label: string
  attributeId: string
  matches?: ListViewFeatureMatch[]
  showLabel?: string
}

/** Built-in sort keys. Attribute sorts are `attr:<AttributeDefinition.id>`. */
export const LIST_ITEM_SORT_BUILTIN_KEYS = [
  "custom",
  "added",
  "created",
  "title",
  "type",
  "scheduled",
  "deadline",
  "urgency",
  "importance",
  "estimate",
] as const
export type ListItemSortBuiltinKey = (typeof LIST_ITEM_SORT_BUILTIN_KEYS)[number]
export type ListItemSortKey = ListItemSortBuiltinKey | `attr:${string}`
export type ListItemSortDir = "asc" | "desc"
export interface ListItemSort {
  key: ListItemSortKey
  dir: ListItemSortDir
}

export function isListDisplayMode(value: unknown): value is ListDisplayMode {
  return typeof value === "string" && (LIST_DISPLAY_MODES as readonly string[]).includes(value)
}

/** Drop unknown/removed modes (e.g. legacy `"kanban"`). Undefined = all modes. */
export function sanitizeEnabledDisplays(displays: unknown): ListDisplayMode[] | undefined {
  if (!Array.isArray(displays) || displays.length === 0) return undefined
  const next = displays.filter(isListDisplayMode)
  return next.length > 0 ? next : undefined
}

// Folders that nest "Lists" in the UI. Historically named `CategoryFolder`;
// renamed to `Folder` in the category→list migration.
// Folders carry default settings that new lists created inside them inherit.
export interface Folder {
  id: string
  name: string
  createdAt: Date
  listIds: string[] // ids of the lists in this folder
  /** Nested folder support (subfolder of another folder). */
  parentFolderId?: string
  /**
   * Sibling order among folders that share a parent, including root folders.
   * Lower comes first. Omitted keeps the built-in sort (scheduled chronology,
   * Next Actions, Module Lists, then name). Lists settings writes this when
   * you arrange the library.
   */
  order?: number
  /**
   * Visual order of this folder's child folders and filed lists, mixed.
   * Tokens are `folder:<id>` and `list:<id>`. Omitted = child folders, then
   * lists in `listIds` order. See `lib/lists-navigator.ts`.
   */
  contentsOrder?: string[]
  color?: string
  description?: string
  /**
   * When true, new lists in this folder start sent to the Scheduler. Omitted
   * and false do not. New folders start off. Dates on a list do not do this.
   */
  scheduleable?: boolean
  // Optional custom icon (orb path or uploaded data URL) for the Lists view.
  icon?: string
  /**
   * Hide this folder from the Lists tab's global All directory. Undefined
   * inherits: folders under Module Lists are hidden. `false` shows it in All.
   */
  hiddenFromGlobalAll?: boolean
  /** Workspace module that owns this auto-created `{ModuleName} Lists` folder. */
  createdByModuleId?: string
  /**
   * The one Gift ideas folder. Set when that folder is created or adopted by
   * the name Gift ideas. Rename keeps the flag. Delete is allowed: this is an
   * ordinary folder, not a protected singleton. See `lib/gift-ideas.ts`.
   */
  giftIdeasFolder?: boolean
}
