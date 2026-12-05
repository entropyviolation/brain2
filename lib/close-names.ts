/**
 * lib/close-names.ts — the names of the signed-in person's closest people, read from their own vault.
 *
 * A few readers need to know a name is a person, not food or a thing to buy ("pick up Carl at 5"). Those names
 * come from the active user's People rows: every Person item with Close on (`Task.personProfile.close`). The
 * first word of its title and of its full name, and each one-word nickname, count. Each user on one Mac has
 * their own task store (`lib/user-scope.ts`), so each gets their own names.
 *
 * Folder and app rules ("files in Foxtide mean Foxtide work", "a pen named Instagram is scrolling") are the
 * person's own settings (`lib/user-settings-store.ts`: `folderActivities`, `appActivities`), in the same
 * `key=Activity;key=Activity` form.
 *
 * Env stays as a fallback for the install's owner only, and only for a part the vault leaves empty:
 *
 *   NEXT_PUBLIC_BRAIN2_CLOSE_NAMES=carl,lynn
 *   NEXT_PUBLIC_BRAIN2_FOLDER_ACTIVITIES=carl/foxtide=Foxtide work
 *   NEXT_PUBLIC_BRAIN2_APP_ACTIVITIES=instagram=scrolling;photoshop=Foxtide work
 *
 * A build bakes `NEXT_PUBLIC_` values in, so another user of the same build never falls back to them.
 *
 * The stores bind their getters here when they load (`bindCloseNamesVault`, `bindActivityRules`). This file
 * imports no store, so the pure parsers that read it stay pure. Readers call the functions on every line; each
 * result is cached on the source array's identity, so a parse costs one comparison until the vault changes.
 *
 * Tests set stand-ins from the approved example list in `vitest.config.ts`. Examples in code and docs use that
 * list too (`.cursor/rules/example-people.mdc`).
 */

/** The fields of a People row this file reads. */
export type ClosePersonRow = {
  title?: string
  description?: string
  deleted?: boolean
  personProfile?: { close?: boolean; self?: true; fullName?: string; nicknames?: string[] }
}

export type ActivityRuleSettings = { folderActivities?: string; appActivities?: string }

export type FolderActivity = { label: string; needle: string; activity: string }
export type AppActivity = { needle: string; activity: string }

const split = (raw: string | undefined, sep: string) =>
  (raw ?? "").split(sep).map((s) => s.trim()).filter(Boolean)

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

const NEVER = /(?!)/

let readPeople: (() => readonly ClosePersonRow[]) | null = null
let readRules: (() => ActivityRuleSettings) | null = null

/** `lib/task-store.ts` binds its tasks here once it loads. */
export function bindCloseNamesVault(get: () => readonly ClosePersonRow[]): void {
  readPeople = get
}

/** `lib/user-settings-store.ts` binds its folder and app rules here once it loads. */
export function bindActivityRules(get: () => ActivityRuleSettings): void {
  readRules = get
}

/**
 * The install's owner keeps the original keys; any other user is scoped (`lib/user-scope.ts`). Outside a
 * browser (tests, scripts) there is one person, so env applies.
 */
function ownerScope(): boolean {
  if (typeof window === "undefined") return true
  const scope = (window as { __brain2UserScope?: { owner?: boolean } }).__brain2UserScope
  return scope?.owner !== false
}

/** First word, lowercased, letters only at the ends. "Carl Jung" → "carl". */
function firstWord(raw: string | undefined): string | undefined {
  const word = (raw ?? "").trim().split(/\s+/)[0]?.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "").toLowerCase()
  return word && word.length >= 2 ? word : undefined
}

/** Lowercase first names of everyone marked Close, without duplicates. Pure; exported for tests. */
export function closeNamesFromPeople(rows: readonly ClosePersonRow[]): string[] {
  const out = new Set<string>()
  for (const row of rows) {
    const profile = row.personProfile
    if (!profile || profile.close !== true || profile.self || row.deleted) continue
    for (const name of [row.title || row.description, profile.fullName]) {
      const word = firstWord(name)
      if (word) out.add(word)
    }
    for (const nick of profile.nicknames ?? []) {
      const trimmed = nick.trim()
      if (trimmed && !/\s/.test(trimmed)) {
        const word = firstWord(trimmed)
        if (word) out.add(word)
      }
    }
  }
  return [...out]
}

const envCloseNames = () => split(process.env.NEXT_PUBLIC_BRAIN2_CLOSE_NAMES, ",").map((s) => s.toLowerCase())

type NameCache = { rows: readonly ClosePersonRow[] | null; owner: boolean; names: string[]; word: RegExp; lead: RegExp; all: RegExp | null }
let nameCache: NameCache | null = null

function names(): NameCache {
  const rows = readPeople?.() ?? null
  const owner = ownerScope()
  if (nameCache && nameCache.rows === rows && nameCache.owner === owner) return nameCache
  const fromVault = rows ? closeNamesFromPeople(rows) : []
  const list = fromVault.length ? fromVault : owner ? envCloseNames() : []
  const key = list.join("\u0000")
  if (nameCache && nameCache.names.join("\u0000") === key) {
    nameCache = { ...nameCache, rows, owner }
    return nameCache
  }
  const alt = list.map(escape).join("|")
  nameCache = {
    rows,
    owner,
    names: list,
    word: list.length ? new RegExp(`\\b(?:${alt})\\b`, "i") : NEVER,
    lead: list.length ? new RegExp(`^(?:${alt})\\b`, "i") : NEVER,
    all: list.length ? new RegExp(`\\b(?:${alt})\\b`, "gi") : null,
  }
  return nameCache
}

/** Lowercase first names, e.g. `["carl"]`. Empty when the vault has none and env does not apply. */
export function closeNames(): readonly string[] {
  return names().names
}

/** Matches any close name as a whole word, or nothing when there are none. */
export function closeNameWord(): RegExp {
  return names().word
}

/** Matches a line that starts with a close name. */
export function closeNameLead(): RegExp {
  return names().lead
}

/** "carl" → "Carl" for every close name in the text. */
export function capitalizeCloseNames(text: string): string {
  const all = names().all
  if (!all) return text
  return text.replace(all, (w) => w[0]!.toUpperCase() + w.slice(1).toLowerCase())
}

/** `path=Activity` pairs joined by ";". Pure; exported for tests. */
export function parseFolderActivities(raw: string | undefined): FolderActivity[] {
  return split(raw, ";").flatMap((pair) => {
    const [path, activity] = pair.split("=").map((s) => s.trim())
    return path && activity ? [{ label: path, needle: path.toLowerCase(), activity }] : []
  })
}

/**
 * `needle=Activity` pairs joined by ";". `needle` is matched inside the pen name, so `photoshop` hits
 * "Adobe Photoshop 2026". Needles under four letters are dropped. Pure; exported for tests.
 */
export function parseAppActivities(raw: string | undefined): AppActivity[] {
  return split(raw, ";").flatMap((pair) => {
    const eq = pair.indexOf("=")
    if (eq <= 0) return []
    const needle = pair.slice(0, eq).trim().toLowerCase()
    const activity = pair.slice(eq + 1).trim()
    return needle.length >= 4 && activity ? [{ needle, activity }] : []
  })
}

type RuleCache<T> = { raw: string | undefined; owner: boolean; rules: T[] }
let folderCache: RuleCache<FolderActivity> | null = null
let appCache: RuleCache<AppActivity> | null = null

function ruleSource(own: string | undefined, env: string | undefined, owner: boolean): string | undefined {
  return own?.trim() ? own : owner ? env : undefined
}

/** Folders that always mean one activity, from this person's settings (env for the owner when unset). */
export function folderActivities(): readonly FolderActivity[] {
  const owner = ownerScope()
  const raw = ruleSource(readRules?.().folderActivities, process.env.NEXT_PUBLIC_BRAIN2_FOLDER_ACTIVITIES, owner)
  if (folderCache && folderCache.raw === raw && folderCache.owner === owner) return folderCache.rules
  folderCache = { raw, owner, rules: parseFolderActivities(raw) }
  return folderCache.rules
}

/** App names that always mean one activity, from this person's settings (env for the owner when unset). */
export function appActivities(): readonly AppActivity[] {
  const owner = ownerScope()
  const raw = ruleSource(readRules?.().appActivities, process.env.NEXT_PUBLIC_BRAIN2_APP_ACTIVITIES, owner)
  if (appCache && appCache.raw === raw && appCache.owner === owner) return appCache.rules
  appCache = { raw, owner, rules: parseAppActivities(raw) }
  return appCache.rules
}
