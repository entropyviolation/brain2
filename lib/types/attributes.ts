/** Room types: attributes. Split from the old lib/types.ts; import from "@/lib/types". */

/**
 * Flexible per-item attributes (spec §5: unified Item model). A list can define
 * an attribute schema (`List.itemAttributes`); items store concrete
 * values in `Task.attributes` keyed by the attribute id. Values are kept as
 * primitives so they serialize cleanly alongside the rest of the task store.
 */
export type AttributeType =
  | "string"
  | "boolean"
  | "color"
  | "datetime"
  | "list"
  | "multistring"
  | "number"
  | "selection"
  | "image"
  | "multiimage"
  | "file" // a single attached file (FileValue); uri is idb:<id> or a legacy data URL
  | "multifile" // multiple attached files (FileValue[])
  | "item"
  | "link"
  | "phone" // phone numbers (string[]), stored as +<digits>; People I Know links texts and calls by them
  | "goal" // an x / y progress value with custom labels (e.g. actual / goal)
  | "formula" // computed cell from an expression over other attributes (Feature 5, Worker E)

export type BooleanDisplay = "checkbox" | "switch"

export interface AttributeDefinition {
  id: string
  name: string
  type: AttributeType
  /** Manual options for selection-type attributes. */
  options?: string[]
  unit?: string // optional display unit/suffix (e.g. "$", "min")
  labels?: { current?: string; target?: string } // for goal
  /** For formula attributes (Feature 5): the expression, e.g. "=price*qty". */
  formula?: string
  /** For formula attributes: how to format the computed result. */
  formatAs?: "number" | "currency" | "percent"
  /** For list/item: optional category scope for references. */
  refListId?: string
  /** boolean: render as checkbox or toggle switch. */
  booleanDisplay?: BooleanDisplay
  /** number: allow decimal values when true. */
  allowFloat?: boolean
  /** selection / multistring: allow picking or storing multiple values. */
  allowMultiple?: boolean
  /** selection: where option choices come from. */
  optionSource?: "manual" | "list"
  /** selection with optionSource "list": category id whose items supply options. */
  optionListId?: string
  /** datetime: date-only, time-only, or full datetime input. */
  datetimeMode?: "date" | "time" | "datetime"
  /** ISO time this definition was created. Older definitions omit it. */
  createdAt?: string
  /**
   * Keep every value this attribute has held, dated, on `Task.attributeLog` (a satisfaction that changes over
   * time, each "ran out" day). The current value stays in `attributes`; the task store appends on each change
   * through `updateTask` (`lib/attribute-log.ts`). Bulk writes through `setTasks` do not append.
   */
  keepLog?: boolean
}

/** One dated value of a logged attribute (`AttributeDefinition.keepLog`). */
export interface AttributeLogEntry {
  /** ISO time the value was set. */
  at: string
  value: AttributeValue
}

/** A folder whose file changes count as work on the item (`Task.watchedFolders`). */
export interface WatchedFolder {
  /** Absolute POSIX path on the Mac. */
  path: string
  /** ISO time: changes before this are not counted. */
  since: string
  /** Activity pen to paint sittings with. None: time logs only. */
  penId?: string
}

/** One dated entry in an item's Notes log (`Task.noteLog`). */
export interface ItemNoteEntry {
  id: string
  /** Local day YYYY-MM-DD. */
  date: string
  /** Optional local clock HH:MM. */
  time?: string
  text: string
  /** ISO time the entry was last edited, when it was edited after being added. */
  editedAt?: string
  /** `notice`: an answer to the To Do notice dot (`lib/notice-dot.ts`). */
  tag?: "notice"
  /** The step this note was written on (a To Do card's log). Absent: the task itself. */
  nodeId?: string
  /** Total pushes on the task when a `notice` entry was written. The dot stays quiet until the next push. */
  pushCount?: number
}

/** A file, file reference, or web link attached to an item as a resource. */
export interface ItemResource extends FileValue {
  /** ISO time it was attached. */
  addedAt: string
  /** Optional caption: what this file is for. */
  caption?: string
  /**
   * What this resource is for on the item that holds it. On an operation,
   * that is the use in this operation. Same list as Item Detail → Resources.
   */
  useNote?: string
  /**
   * Set when the file stays where it is on the computer instead of being
   * copied (`uri` is then `link:<id>`). Desktop only. `docs/RESOURCE_LINKS.md`.
   */
  link?: ResourceLink
  /**
   * Web address. `uri` is `url:<id>`, so attachment storage never treats it
   * as a copied file.
   */
  url?: string
}

/** Where a linked resource lives on disk, and how to find it after a move. */
export interface ResourceLink {
  /** Absolute path on the computer that linked it. */
  path: string
  isDir: boolean
  /** `dev:ino` at link time; finds the file again after a move on the same disk. */
  fileId?: string
  mtimeMs?: number
  /** macOS bookmark (Finder alias data), base64. Follows moves and renames. */
  bookmark?: string
  /** Folders: files counted (VCS and build folders skipped). */
  fileCount?: number
  /** Folders: the count stopped at the walk cap. */
  truncated?: boolean
}

export interface GoalValue {
  current: number
  target: number
}

/**
 * An attached file value for `"file"` / `"multifile"` attributes.
 *
 * `uri` is a blob reference: `idb:<id>` for bytes in IndexedDB (`lib/attachments.ts`),
 * or a legacy `data:` URL. The field is intentionally generic so an Electron
 * file-store path can reuse it later — only how `uri` is resolved changes.
 * `extractedText` is optional indexed/searchable text.
 */
export interface FileValue {
  id: string
  name: string
  mime: string
  /** `idb:<id>` blob ref (or legacy data URL). Same field for a future file-store path. */
  uri: string
  size?: number
  extractedText?: string
}

export type AttributeValue =
  | string
  | number
  | boolean
  | string[]
  | GoalValue
  | FileValue
  | FileValue[]
  | null
  | undefined
