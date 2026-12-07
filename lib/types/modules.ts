/** Room types: modules. Split from the old lib/types.ts; import from "@/lib/types". */
import type { ModuleInstance, ModuleView } from "@/lib/modules-store"
import type { AttributeDefinition, AttributeValue } from "./attributes"
import type { ItemRuleAction, ItemRuleCondition, ItemRuleTrigger, ItemType } from "./item"

// ===========================================================================
// Module platform — declarative module + workflow contract (Phase 0 seam)
// ===========================================================================
//
// The shared, serializable type contract for the flexible "Module platform":
// a `ModuleDefinition` binds one or more **lists** (categories) to **views**
// and **workflows**. These types are additive and forward-looking — the
// workflow engine, builder UI, and example modules are later workstreams. They
// deliberately reuse the existing item-rule primitives (`ItemRuleTrigger`,
// `ItemRuleCondition`, `ItemRuleAction`) and module view / plan-sync shapes so
// downstream agents build on one set of names.

/**
 * Binds a single list (category) into a module under a named `role` (e.g.
 * "items", "phases"), optionally pinning an item type and extending the list's
 * attribute schema with module-specific attributes.
 */
export interface ModuleListBinding {
  /** Logical role of this list within the module, e.g. "items" / "resources". */
  role: string
  /** Category (list) id this binding targets. */
  categoryId: string
  /** Optional item type pinned for items created in this list. */
  itemTypeId?: ItemType
  /** Module-specific attributes layered onto the list's schema (additive). */
  attributeExtensions?: AttributeDefinition[]
}

/** Plan-sync config (reuses the existing `ModuleInstance.planSync` shape). */
export type ModulePlanSync = NonNullable<ModuleInstance["planSync"]>

/**
 * A serializable definition of a composable module: bound lists, presentation
 * views, and declarative workflows. `views` reuses `ModuleView` and `planSync`
 * reuses the existing module plan-sync shape (both from `lib/modules-store.ts`,
 * imported type-only to avoid an import cycle).
 */
export interface ModuleDefinition {
  id: string
  name: string
  description?: string
  /** Custom icon (orb path or data URL). */
  icon?: string
  lists: ModuleListBinding[]
  /** Presentation views (reuses the existing `ModuleView` shape). */
  views: ModuleView[]
  workflows: WorkflowDefinition[]
  /** Push finalized, dated items from a source list into the Plan. */
  planSync?: ModulePlanSync
  /** Show a print/export action in the module workspace header. */
  enablePrint?: boolean
}

/**
 * When a workflow fires. Builds on the item-rule trigger (`ItemRuleTrigger`)
 * for item lifecycle events, and adds attribute-change, manual-button, and
 * schedule (interval) triggers.
 */
export type WorkflowTrigger =
  | { kind: "item"; event: ItemRuleTrigger }
  | { kind: "attribute"; attrId: string; event: "change" }
  | { kind: "manual"; buttonLabel?: string }
  | { kind: "schedule"; intervalMinutes?: number }

/**
 * A declarative workflow action. The existing item-rule actions
 * (`ItemRuleAction`) remain usable, unioned with new module-level variants
 * (create/link items, set schedule, sync plan, chain workflows, etc.).
 */
export type WorkflowAction =
  | ItemRuleAction
  | { kind: "createItem"; categoryId: string; defaults?: Record<string, AttributeValue>; titleFrom?: string }
  | { kind: "link"; relation: string; targetId?: string; targetFromAttr?: string }
  | { kind: "setSchedule"; dateAttrId: string; timeAttrId?: string; fromAttrs?: boolean }
  | { kind: "syncPlan" }
  | { kind: "runWorkflow"; workflowId: string }
  | { kind: "throw"; message: string }
  | { kind: "pickRandom"; storeInAttr: string; fromCategoryId: string; count: number }

/**
 * A declarative, serializable workflow: a `trigger`, optional gating
 * `conditions` (reusing `ItemRuleCondition`), and an ordered list of `actions`.
 * Optionally scoped to specific lists / item types.
 */
export interface WorkflowDefinition {
  id: string
  name: string
  moduleId?: string
  scope?: { listIds?: string[]; itemTypeIds?: string[] }
  trigger: WorkflowTrigger
  conditions?: ItemRuleCondition[]
  actions: WorkflowAction[]
  enabled?: boolean
}
