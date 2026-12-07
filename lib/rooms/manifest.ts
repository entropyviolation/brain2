/**
 * A room manifest: the one small object that names a room's parts.
 * A new room composes items, lists, and types first (see docs/MODULE_PLATFORM.md),
 * then lists itself in `lib/rooms/index.ts`. `npm run rooms:check` reads the
 * registry and fails when a named path is missing or a desk tab has no room.
 * Paths are repo-relative. Nothing here is one person's data.
 */
export interface RoomManifest {
  /** Stable id. Lowercase, one word or dashed. */
  id: string
  /** Visible name. */
  label: string
  /** The `APP_TABS` key when the room is a desk tab. */
  tab?: string
  /** Room folder README, read before mapping the code. */
  readme: string
  /** Zustand store files the room reads or writes. Empty when it only reads items. */
  stores: string[]
  /** App routes (folders under `app/`) the room owns. */
  routes: string[]
  /** BIMBY folders under `lib/` that act on this room. */
  bimbies: string[]
}

export function defineRoom(room: RoomManifest): RoomManifest {
  return room
}
