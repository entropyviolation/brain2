/** Room types: item. Split from the old lib/types.ts; import from "@/lib/types". */
import type { AttributeDefinition, AttributeValue } from "./attributes"
import type { ItemDetailPanel } from "./lists"

/** Built-in item types. User-defined types are arbitrary ids (kept open). */
export type BuiltinItemType = "task" | "item" | "action" | "habit" | "event" | "goal" | "note"
export type ItemType = BuiltinItemType | (string & {})

/**
 * How a seeded type is treated by the registry.
 * - `system` — re-seeded from code on load; capabilities/panels locked (Task, Note, Operation, Item).
 * - `catalog` — seeded once if missing; user edits persist (Book, Furniture, …).
 * User-created types omit `kind`.
 */
export type ItemTypeKind = "system" | "catalog"

/** How the item-detail surface lays out type-owned fields (hero cover, featured attrs). */
export interface ItemDetailLayout {
  /** Attribute id of an `image` shown as a large cover/photo. */
  heroImageAttrId?: string
  /** Attribute ids rendered as prominent editors above the rest of the schema. */
  featuredAttributeIds?: string[]
  /** Optional titled groups of attributes on the details panel. */
  sections?: { title?: string; attributeIds: string[] }[]
}

/**
 * Stance a (typically source→belief) link expresses, on a five-level spectrum
 * (Brain2 second-brain model). Used to weight belief strength. (Worker E.)
 */
export type LinkStance =
  | "strong-support"
  | "weak-support"
  | "none"
  | "weak-refute"
  | "strong-refute"

export interface ItemLink {
  id: string
  /** Typed relation, e.g. "blocks", "supports", "reviews", "checklist-of". */
  relation: string
  /** Id of the linked item/entity. */
  targetId: string
  /** Optional support/refute stance (second-brain belief graph). */
  stance?: LinkStance
  /**
   * Unused except as a child's share (0–1) when the parent's
   * `dependencyCombine` mode is additive. It is not belief certainty.
   * Stance stays the belief spectrum.
   */
  weight?: number
  /**
   * Local `YYYY-MM-DD` the edge stopped holding. The link stays on the item.
   * Readers that answer for today skip it once `until` is today or earlier.
   */
  until?: string
}

/**
 * How a parent's dependencies combine (KG-DEP2–DEP5). Absent on the task
 * means every open dependency blocks, the same as before this field existed.
 */
export interface DependencyCombine {
  mode: "additive" | "redundant" | "threshold"
  /** Threshold count: how many children must be met ("two of these four"). */
  need?: number
}

/**
 * Defines an item *type* (built-in like "task", or user-created like "Book"):
 * the attributes every item of the type carries, default values, and built-in
 * capability flags. The extensibility seam for the second-brain model — type-
 * level attributes compose with the category (list) attributes an item inherits.
 */
/** Behavioral capabilities a type enables. Built-in flags drive UI/automation. */
export interface ItemTypeCapabilities {
  /**
   * Shows scheduling fields (dates, deadlines, constraints) and the Scheduling tab.
   * Does not send the item to the Scheduler. That is the Send to Scheduler switch.
   */
  scheduleable?: boolean
  /** Participates in the Next Actions workflow. */
  nextActions?: boolean
  /** Awards points on completion. */
  points?: boolean
  /** Carries an estimated/actual duration. */
  duration?: boolean
  /** Carries a deadline/due date. */
  deadline?: boolean
  /** Supports nested subtasks/checklist. */
  subtasks?: boolean
  /** Can be marked complete. */
  completable?: boolean
  /** Supports recurrence/repetition. */
  recurring?: boolean
}

/** When a rule is evaluated against an item. */
export type ItemRuleTrigger = "create" | "update" | "complete" | "schedule" | "validate"

/** Comparison operators for a rule condition (kept serializable + portable). */
export type ItemRuleOperator =
  | "eq"
  | "neq"
  | "gt"
  | "gte"
  | "lt"
  | "lte"
  | "contains"
  | "exists"
  | "empty"
  /** True when the field's value differs from the previous snapshot (update trigger). */
  | "changed"
  /** True when a numeric field increased vs the previous snapshot. */
  | "increased"
  /** True when a numeric field decreased vs the previous snapshot. */
  | "decreased"

/**
 * A condition over an item's attribute (by id) or a built-in field name.
 * Serializable so rules can be authored in the UI and ported across apps.
 */
export interface ItemRuleCondition {
  /** Attribute id, or a built-in field like "title"/"completed". */
  field: string
  operator: ItemRuleOperator
  value?: AttributeValue
}

/**
 * A declarative, serializable action. Adding a new behavior = adding a variant
 * here plus a handler where rules are applied (see lib/item-types.ts).
 */
export type ItemRuleAction =
  | { kind: "require"; field: string; message?: string }
  | { kind: "block"; message: string }
  | { kind: "setDefault"; field: string; value: AttributeValue }
  | { kind: "setAttribute"; field: string; value: AttributeValue }
  | { kind: "addTag"; tag: string }
  | { kind: "addToNextActions" }
  /**
   * Log a completed activity into Done (Home / To-Do day view). Title templates
   * may use `{title}`, `{delta}`, `{value}`, and `{attrId}` placeholders.
   */
  | { kind: "logAction"; titleTemplate: string; awardPoints?: boolean }
  /**
   * Add to a daily habit's progress. `amount: "delta"` uses the numeric increase
   * of the `when` field; a number is an absolute increment.
   */
  | { kind: "incrementHabit"; habitId: string; amount: "delta" | number }

/** A declarative rule: optionally gated by `when`, runs an `action` on `trigger`. */
export interface ItemTypeRule {
  id: string
  name: string
  trigger: ItemRuleTrigger
  when?: ItemRuleCondition
  action: ItemRuleAction
  enabled?: boolean
}

/**
 * Defines an item *type* — a named category of items with associated attributes,
 * rules, and behaviors. The extensibility seam for the second-brain model:
 * "task" ships built-in; users define their own ("Book", "Friend", …). Designed
 * to be flexible and portable across applications (fully serializable).
 *
 * Composition: an item's *effective* attribute schema is its type's `attributes`
 * unioned with the attributes of every category (list) it belongs to. Defaults
 * compose the same way (type defaults first, then category defaults).
 */
export interface ItemTypeDefinition {
  id: ItemType
  name: string
  /** Plural display label, e.g. "Books". Defaults to `name`. */
  pluralName?: string
  /** Singular label for one item, e.g. "book". Defaults to lowercased `name`. */
  itemLabel?: string
  description?: string
  /** Custom icon (orb path or data URL). */
  icon?: string
  color?: string
  /** Built-in types ship with the app and cannot be deleted. */
  builtin?: boolean
  /** System types are re-seeded and locked; catalog types are seeded then user-editable. */
  kind?: ItemTypeKind
  /** When set, this type inherits attributes, defaults, capabilities, and rules from the parent. */
  parentTypeId?: ItemType
  /** Attribute schema for items of this type (composes with category attrs). */
  attributes?: AttributeDefinition[]
  /** Default attribute values applied to new items of this type. */
  defaultAttributeValues?: Record<string, AttributeValue>
  /** Attribute ids surfaced in compact/table displays (defaults to all). */
  displayedAttributes?: string[]
  /** Tabs shown in the item-detail view for items of this type. */
  detailPanels?: ItemDetailPanel[]
  /** Cover image, featured fields, and attribute sections for the details panel. */
  detailLayout?: ItemDetailLayout
  /** Behavioral capability flags this type enables. */
  capabilities?: ItemTypeCapabilities
  /** Declarative validation/automation rules. */
  rules?: ItemTypeRule[]
}

export interface Item {
  id: string
  /** Type discriminator. Missing type is filled in persist v12 (Next Actions / inbox → `"task"`, else `"item"`). Explicit types are never overwritten. New list items use `"item"`; Next Actions / To-Do create `"task"`. */
  type?: ItemType
  /** Canonical display label. Mirrors `Task.description` during transition. */
  title?: string
  /**
   * When this record was added. Set once. An idea that enters the Inbox
   * (revisit or Monkey brain) keeps that arrival through clarify, file, edit,
   * bulk edit, and Transfer to log. Merge keeps the earliest instant. An item
   * that never passed through the Inbox is stamped when it was created.
   * How it arrived is `Task.captureOrigin`, not this clock.
   */
  createdAt: Date
  /** Free-form tags (spec §5) — e.g. "to schedule". */
  tags?: string[]
  /**
   * Typed relationships to other items (spec §5). This is the graph: edges are
   * `ItemLink`s; backlinks are derived (`getBacklinks`). Distinct from
   * task-kind `Task.dependencies` / `parentTaskId` (scheduler/critical-path) —
   * those arrays are not merged into `links` in this persist era.
   */
  links?: ItemLink[]
  /**
   * Derived link suggestions the person dismissed on the Links tab, by edge
   * key (`${otherId}|${canonicalRelation}`, `lib/link-graph.ts`). Draft
   * field: Save keeps it.
   */
  dismissedLinkSuggestions?: string[]
  /** Flexible, schema-driven attributes keyed by AttributeDefinition.id. */
  attributes?: Record<string, AttributeValue>
  /**
   * Attribute schema that applies only to this item (not shared with its lists).
   * Values live in `attributes`; definitions here drive typed editors and labels.
   */
  itemAttributeDefinitions?: AttributeDefinition[]
  /**
   * Text-list attribute id → Brain2 list id made from that attribute's lines.
   * The list's name and the attribute's name can diverge; only the id joins them.
   */
  textListIds?: Record<string, string>
  /**
   * Display names for attributes on this item only. The definition name stays
   * what other items see. Empty means use the definition name.
   */
  attributeLabels?: Record<string, string>
  /** Detail tabs hidden on this item even when its type or a list would show them. */
  hiddenDetailPanels?: ItemDetailPanel[]
  /** Detail tabs forced on for this item. */
  shownDetailPanels?: ItemDetailPanel[]
  /** Shell tabs (Links, History) hidden on this item. */
  hiddenShellTabs?: ("links" | "history")[]
  /** Attribute ids hidden on this item's Details tab. Missing means shown. */
  hiddenAttributeIds?: string[]
  /** Rich-text / markdown body for document-type items (Feature 4, Worker D). */
  body?: string
  /**
   * Private. A secret item is left out of every search and every LLM context
   * unless secrets are unlocked and switched on for that surface
   * (`lib/secrets.ts`, `lib/secrets-store.ts`).
   */
  secret?: boolean
  /**
   * Hidden stays on this device. Local models and search still read it; a
   * call to any other machine gets a mark in its place, and a shared export
   * leaves it out (`lib/keep-local.ts`).
   */
  keepLocal?: boolean
}

/**
 * A subtask / checklist step of a Task. Brain2 "molecular decomposition":
 * `isMolecular` marks an atomic step that cannot be split further; `context`
 * carries the background needed to understand the step out of its list context.
 * Steps nest (`subtasks`) without an order or a dependency on each other.
 */
export interface Subtask {
  id: string
  description: string
  completed: boolean
  /** Task card: this step's own pens. Unset inherits from the nearest parent step, then the task. `[]` means no pen. */
  penLinks?: { scopeId: string; penId: string }[]
  /** Atomic step that should not be decomposed further. */
  isMolecular?: boolean
  /** Self-contained background so the step reads correctly out of context. */
  context?: string
  /** Minutes typed on this step. The time that counts is the greater of this and the sum of nested steps. */
  estimatedDuration?: number
  /** Steps inside this step. Independent of one another. */
  subtasks?: Subtask[]
  /**
   * Ids of other steps in the same task that must be done first. Missing ids
   * do not block. Just Start skips a step until these are done.
   */
  dependsOn?: string[]
  /** Minutes actually spent, written when the step is finished from a timer. */
  actualDuration?: number
  /** When the step was ticked done from a timer. Revived as a Date by the task store. */
  completedAt?: Date
  /**
   * Which level this step belongs to (Phase 10): Bare minimum, Goal or
   * Exceptional. Missing inherits the nearest ancestor's; a top-level step
   * with none is Goal (`lib/step-tiers.ts`).
   */
  tier?: StepTier
  /** Every value this step's estimate has had, oldest first, so the evolution can be learned from (`lib/task-card.ts` `setEstimate`). */
  estimateLog?: { at: string; minutes: number }[]
  /** Spark mark (UI-7): set yourself on a step that pulls you. ISO time. No points, no effect on progress. */
  sparkedAt?: string
  /**
   * Phase 11: the `Task` that holds this step's notes, links, tags and pens
   * (`lib/step-items.ts`). Made the first time the step opens in item detail.
   * The tree stays the source of truth for name, done, estimate and order.
   */
  itemId?: string
  /**
   * Phase 12: points paid when this step is ticked (`step:{taskId}:{stepId}`
   * in the points store), taken back on untick. Extra to the task's own.
   */
  points?: number
  /** Default points for every step inside this one that sets none of its own. Inherited down the tree. */
  stepPoints?: number
  /**
   * Points paid per level reached inside this step (a step with children).
   * When any is set they replace `points`: reaching B pays B, then G, then E
   * (`lib/step-points.ts`). Keys `step:{taskId}:{stepId}:{tier}`.
   */
  tierPoints?: Partial<Record<StepTier, number>>
  /** Other tasks (any item in the task store) that must be done first. */
  needsTaskIds?: string[]
  /** Items or lists (`list:{id}`) holding what this step needs. Reference only; never locks. */
  resourceIds?: string[]
  /** `event` items this step waits on. Locks until each is logged (ticked) or its date has passed. */
  awaitIds?: string[]
}

/** Step tier ids (Phase 10). Labels: Bare minimum / Goal / Exceptional. */
export type StepTier = "min" | "goal" | "exceptional"

/**
 * Tunable weights for the transparent To-Do priority formula (Brain2 #46).
 * Higher weight = more influence on the computed rank.
 */
export interface PriorityWeights {
  urgency: number
  importance: number
  cognitiveLoad: number
  entropy: number
  /** What waits on the task (Phase 14). Missing reads as 1, so older blobs load as-is. */
  unlocks?: number
}
