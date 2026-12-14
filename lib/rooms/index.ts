import { defineRoom, type RoomManifest } from "./manifest"

export type { RoomManifest } from "./manifest"
export { defineRoom } from "./manifest"

/** Every room, one line each. Add a room here and `rooms:check` holds it to its paths. */
export const ROOMS: RoomManifest[] = [
  defineRoom({ id: "home", label: "Home", tab: "home", readme: "components/Home/README.md", stores: ["lib/home-widgets-store.ts"], routes: [], bimbies: [] }),
  defineRoom({ id: "lists", label: "Lists", tab: "categories", readme: "components/Lists/README.md", stores: ["lib/task-store.ts", "lib/lists-ui-store.ts"], routes: ["app/lab/lists-helper"], bimbies: ["lib/list-show-bimby", "lib/list-add-bimby", "lib/list-build-bimby", "lib/list-actions-bimby"] }),
  defineRoom({ id: "docs", label: "Docs", tab: "docs", readme: "components/Docs/README.md", stores: [], routes: [], bimbies: ["lib/doc-ask-bimby"] }),
  defineRoom({ id: "scheduler", label: "Scheduler", tab: "scheduler", readme: "components/Scheduler/README.md", stores: ["lib/session-plan-store.ts", "lib/planned-action-store.ts"], routes: [], bimbies: ["lib/plan-bimby"] }),
  defineRoom({ id: "operations", label: "Operations", tab: "operations", readme: "components/Operations/README.md", stores: ["lib/time-tracking-store.ts", "lib/work-session-store.ts"], routes: [], bimbies: ["lib/ops-bimby", "lib/operation-bimby", "lib/head-list-bimby"] }),
  defineRoom({ id: "modules", label: "Modules", tab: "modules", readme: "components/Modules/README.md", stores: ["lib/modules-store.ts", "lib/module-html-store.ts"], routes: [], bimbies: [] }),
  defineRoom({ id: "inventory", label: "Inventory", tab: "inventory", readme: "components/Inventory/README.md", stores: [], routes: [], bimbies: [] }),
  defineRoom({ id: "analytics", label: "Data", tab: "analytics", readme: "components/Analytics/README.md", stores: [], routes: [], bimbies: ["lib/stats-bimby"] }),
  defineRoom({ id: "agents", label: "Agents", tab: "agents", readme: "lib/agents/README.md", stores: [], routes: ["app/lab/agents"], bimbies: [] }),
  defineRoom({ id: "habits", label: "Habits", readme: "lib/README.md", stores: ["lib/habits-store.ts"], routes: ["app/lab/habit-helper"], bimbies: [] }),
]
