/**
 * lib/persist-keep.ts — The default `migrate` for a persisted Zustand store
 *
 * Without a `migrate`, Zustand persist meets a saved `version` that differs
 * from the store's own by loading defaults, and the next save writes those
 * defaults over the user's data. `keepPersisted` passes the saved state through
 * instead, so a version bump with no real migration keeps every saved field and
 * the store's `merge` fills anything new from defaults.
 *
 * Every store that sets `version` must set `migrate` (`lib/persist-migrate-coverage.test.ts`).
 * Write a real migration when a field changes meaning or shape; this is the floor.
 */
export function keepPersisted<S>(persisted: unknown): S {
  return (persisted && typeof persisted === "object" ? persisted : {}) as S
}
