/**
 * lib/types.ts — Shared data-model types
 *
 * The single source of TypeScript interfaces/enums used across Brain2: tasks,
 * to-do items, calendar events, plans, categories/folders, weekly-habit types,
 * scheduling, and review records.
 *
 * Spec: this is where the unified "Item" model (spec §5) converges. Ontology:
 * every row is an Item. Runtime: the persisted document interface is still named
 * `Task` (v1); prefer `ItemRecord` on new signatures. Task-the-kind is
 * `type: "task"` plus Next Actions membership — not a second storage shape.
 * Kept distinctions: `title` vs `description`, `stage` vs `lists`, `entropy` vs
 * `cognitiveLoad`. Types map to MongoDB document shapes (flexible `attributes`,
 * `links`, embedded subdocs). See docs/CANONICAL_FIELDS.md and docs/SPEC_MAPPING.md §5.
 */
/**
 * Unified Item model (spec §5). Every domain entity is an `Item` with a `type`
 * discriminator and the second-brain primitives `tags` + `links`. `attributes`
 * carry flexible, schema-driven fields. `Task` is the persisted document of an
 * Item (v1 name) and also the built-in completable/scheduleable *kind*. Prefer
 * `ItemRecord` when the function means "a row in the brain."
 *
 * Design notes (per project owner):
 *   - `type` is the foundational concept. Built-in types ship today ("task");
 *     users will define their own ("Book", "Friend", …) via `ItemTypeDefinition`,
 *     each with its own attributes/defaults/capabilities. This is what makes Brain2
 *     behave like a second brain.
 *   - An item also *belongs to* one or more **categories** (lists) and inherits
 *     that list's attribute schema + default values (see `List`).
 *     Type-level and category-level attributes compose.
 *   - There is intentionally NO core `status` field. A task's lifecycle bucket
 *     stays on `Task.stage` (built-in task behavior). A generalized status,
 *     if ever needed, is modeled as a per-type attribute — not a core Item field.
 *   - `entropy` (0-1, display) and `cognitiveLoad` (1-3, feeds the priority
 *     formula) are distinct fields and are intentionally NOT merged.
 *
 * During the v1→v2 migration the new base fields are optional so existing data
 * and literals keep compiling; the store migration backfills them. See
 * docs/SPEC_MAPPING.md §5.
 */

// Each room's types live beside this file. Import from "@/lib/types" as before.
export * from "./attributes"
export * from "./goals"
export * from "./habits"
export * from "./item"
export * from "./lists"
export * from "./modules"
export * from "./planning"
export * from "./review"
export * from "./schedule"
export * from "./task"
