/**
 * lib/bim-go.ts — Page keys in BIM chat: one table of Brain2's pages, and a door that takes you there
 *
 * Any BIM line may carry `go` keys (`BimLine.go`, drawn by `components/Bim/go-keys.tsx`). A key names a page here.
 * `goToPage` writes the same navigation pins a tab click writes (`writeStoredTab`), so the screen history records
 * the visit and Back returns to where you were, then fires the restore event the mounted views already listen to
 * (`COGS_NAV_RESTORE_EVENT`), so the shell and the Home tabs re-read without a reload. It also fires
 * `BIM_GO_EVENT`: the BIM key minimizes the console to its dock (`components/Bim/bim-key.tsx`) so the page is in
 * view, and the iPhone shell switches its own tab (`components/Mobile/MobileApp.tsx`).
 *
 * Pages with no phone tab say so (`mobile` unset); on the phone the key still minimizes nothing and says where.
 */
import { APP_NAV_KEYS, writeStoredId, writeStoredTab, type AppTab } from "@/lib/app-navigation"
import { COGS_NAV_RESTORE_EVENT } from "@/lib/screen-location"

export const BIM_GO_EVENT = "brain2-bim-go"

/** The iPhone shell's own tabs (`components/Mobile/MobileApp.tsx`). */
export type MobileGoTab = "home" | "lists" | "inventory" | "plan"

export interface BimPage {
  /** What the key says. */
  label: string
  appTab: AppTab
  /** Extra pins written after the app tab, in order: [nav key, value]. */
  pins?: readonly (readonly [string, string])[]
  /** The phone tab that holds this page, when there is one. */
  mobile?: MobileGoTab
}

const home = (homeTab: string, more: readonly (readonly [string, string])[] = []): readonly (readonly [string, string])[] => [[APP_NAV_KEYS.homeTab, homeTab], ...more]

export const BIM_PAGES = {
  habits: { label: "Habits", appTab: "home", pins: home("habits", [[APP_NAV_KEYS.homeHabitsTab, "daily"]]), mobile: "home" },
  "habits-weekly": { label: "Habits · Week", appTab: "home", pins: home("habits", [[APP_NAV_KEYS.homeHabitsTab, "weekly"]]), mobile: "home" },
  "habits-monthly": { label: "Habits · Month", appTab: "home", pins: home("habits", [[APP_NAV_KEYS.homeHabitsTab, "monthly"]]), mobile: "home" },
  "habits-season": { label: "Habits · Season", appTab: "home", pins: home("habits", [[APP_NAV_KEYS.homeHabitsTab, "quarterly"]]), mobile: "home" },
  todo: { label: "To Do · Today", appTab: "home", pins: home("todo", [[APP_NAV_KEYS.homeTodoTab, "day"]]), mobile: "home" },
  "todo-week": { label: "To Do · Week", appTab: "home", pins: home("todo", [[APP_NAV_KEYS.homeTodoTab, "week"]]), mobile: "home" },
  "todo-month": { label: "To Do · Month", appTab: "home", pins: home("todo", [[APP_NAV_KEYS.homeTodoTab, "month"]]), mobile: "home" },
  plan: { label: "Plan", appTab: "home", pins: home("plan"), mobile: "plan" },
  goals: { label: "Goals", appTab: "home", pins: home("goals"), mobile: "home" },
  tracking: { label: "Tracking", appTab: "home", pins: home("tracking"), mobile: "home" },
  lists: { label: "Lists", appTab: "categories", mobile: "lists" },
  docs: { label: "Docs", appTab: "docs" },
  scheduler: { label: "Scheduler", appTab: "scheduler" },
  operations: { label: "Operations", appTab: "operations" },
  modules: { label: "Modules", appTab: "modules" },
  inventory: { label: "Inventory", appTab: "inventory", mobile: "inventory" },
  data: { label: "Data", appTab: "analytics" },
  agents: { label: "Agents", appTab: "agents" },
} as const satisfies Record<string, BimPage>

export type BimPageId = keyof typeof BIM_PAGES

/** A page key under a BIM line. */
export interface BimGo {
  page: BimPageId
  /** What the key says, when not the page's own label ("See your 4 daily habits"). */
  label?: string
  /** On `operations`: the operation to open in its detail view ("open the brain2 operations page"). */
  opsId?: string
}

export function isBimPage(id: string): id is BimPageId {
  return Object.prototype.hasOwnProperty.call(BIM_PAGES, id)
}

export interface BimGoDetail {
  page?: BimPageId
  mobile?: MobileGoTab
}

/** Fold BIM into the dock without changing the page (an item popup from chat). */
export function foldBim(): void {
  if (typeof window === "undefined") return
  window.dispatchEvent(new CustomEvent<BimGoDetail>(BIM_GO_EVENT, { detail: {} }))
}

/**
 * Take the app to a page. Never throws. Returns false for an unknown page or outside a browser.
 * The pins are written as a tab click writes them, then mounted views re-read them.
 */
export function goToPage(page: string, opts: { opsId?: string } = {}): boolean {
  if (typeof window === "undefined" || !isBimPage(page)) return false
  const def: BimPage = BIM_PAGES[page]
  try {
    // Full-page item detail would cover the page; drop it as a tab click does.
    writeStoredId(APP_NAV_KEYS.appItemId, null)
    writeStoredTab(APP_NAV_KEYS.appTab, def.appTab)
    for (const [key, value] of def.pins ?? []) writeStoredTab(key, value)
    if (page === "operations" && opts.opsId) writeStoredId(APP_NAV_KEYS.opsId, opts.opsId)
    window.dispatchEvent(new CustomEvent(COGS_NAV_RESTORE_EVENT, { detail: { from: "bim-go" } }))
  } catch {
    /* the event below still minimizes BIM and moves the phone tab */
  }
  const detail: BimGoDetail = { page, ...(def.mobile ? { mobile: def.mobile } : {}) }
  window.dispatchEvent(new CustomEvent<BimGoDetail>(BIM_GO_EVENT, { detail }))
  return true
}
