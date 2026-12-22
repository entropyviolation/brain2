/**
 * lib/lists-helper/probe-world.ts — A small made-up World for the probe set and the tool examples
 *
 * Four lists and a handful of items with famous names. `probes.test.ts` and `tool-forms.test.ts` read lines
 * against it; the S4 closest guess can be measured on it too. Test data only: nothing in the app reads it.
 */

import { getBuiltinItemTypes, mergeTypeRegistry } from "@/lib/item-types"
import type { List, Task } from "@/lib/types"
import type { World } from "./types"

const list = (id: string, name: string, extra: Partial<List> = {}): List => ({ id, name, color: "#111", description: "", createdAt: new Date(2026, 0, 1), ...extra })
const task = (id: string, title: string, extra: Partial<Task> = {}): Task => ({
  id,
  description: title,
  title,
  lists: [],
  stage: "list",
  completed: false,
  createdAt: new Date(2026, 0, 1),
  ...extra,
})

export const probeWorld: World = {
  tasks: [
    task("itm_dune01", "Dune", { lists: ["books"], type: "book", attributes: { author: "Frank Herbert" } }),
    task("emma", "Emma", { lists: ["books"], type: "book", attributes: { author: "Jane Austen" } }),
    task("emma2", "emma", { lists: ["books"], type: "book" }),
    task("ulysses", "Ulysses", { lists: ["books"], type: "book", attributes: { author: "James Joyce" } }),
    task("metro", "Metropolis", { lists: ["films"], type: "movie" }),
    task("bread", "Bread", { lists: ["groceries"] }),
    task("milk", "Milk", { lists: ["groceries"] }),
    task("lamp", "Desk lamp", { lists: ["wish"] }),
  ],
  lists: [
    list("books", "Books", { itemTypeId: "book" }),
    list("films", "Film Night", { itemTypeId: "movie" }),
    list("groceries", "Groceries"),
    list("wish", "Wishlist"),
  ],
  types: mergeTypeRegistry(getBuiltinItemTypes()),
  folders: [],
}

/** The clock every probe is read at. */
export const PROBE_NOW = new Date(2026, 10, 2, 12)
