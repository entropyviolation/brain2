/**
 * scripts/screenshot-add.mjs — save an ad-hoc screen capture into the reel.
 *
 * A capture an agent or a person already has (Playwright, macOS, the phone)
 * should not die in `/tmp`. This module copies the PNG into
 * `docs/screenshots/`, archives the frame it replaces, writes the same `.txt`
 * sidecar the gallery uses, appends an appearance note to `APPEARANCE.md`, and
 * rebuilds `reel.js` + the missing feature-note fields.
 *
 * CLI (one capture):
 *   npm run screenshot:add -- /tmp/capture.png \
 *     --view "Inventory → Closet" \
 *     --caption "Closet with the coat rail, packing rows, and lookbooks line." \
 *     --area "Inventory" \
 *     --appearance "Coat rail is now a cutout board; packing rows moved under the rail." \
 *     --source components/Inventory/closet-scene.tsx \
 *     --doc components/Inventory/README.md
 *
 * Options:
 *   --name 30-ios-home.png     target basename (default: 90-agent-<caption-slug>.png)
 *   --sources a.ts,b.ts        source files, comma separated, or repeat --source
 *   --move                     delete the source PNG after it is safely copied
 *   --no-index                 skip the reel rebuild (tests, or a batch finished later)
 *
 * The sidecar is the source of truth for the reel. An ad-hoc shot is not added
 * to `scripts/screenshot-manifest.mjs`, so `capture-screenshots` will not
 * overwrite it. Re-uploading the same `--name` makes an evolution frame.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { archiveShot, writeReelIndex } from "./screenshot-archive.mjs"
import { GLOBAL_HEADER } from "./screenshot-manifest.mjs"

const here = path.dirname(fileURLToPath(import.meta.url))
const DEFAULT_OUT = path.join(here, "..", "docs", "screenshots")
const DEFAULT_AREA = "Agent captures"
const LOG_FILE = "APPEARANCE.md"
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

/** Areas that already own a numeric group in the reel. */
const AREA_PREFIX = [
  [/^inventory\b/i, { prefix: "13", slug: "inventory" }],
  [/^agents?\b/i, { prefix: "14", slug: "agents" }],
  [/^(iphone|ios|mobile)\b/i, { prefix: "30", slug: "ios" }],
]

const MOBILE_CHROME = `
iPhone / mobile shell: compact header (BRAIN2 + section name, then Quick Add, Inbox, Bulk Add, From Notes, Phone Notes, Reviews, Mac reload, Log out), a Mac window status line, and seven section keys: Home · Lists · Inventory · BIM · Plan · NFC · Hub. Under 767px the desktop windows give way to the phone layouts. Home keeps the same overview squares and Habits / Plan / To Do / Goals / Tracking sub-tabs.
`.trim()

function namePrefix(area) {
  for (const [pattern, meta] of AREA_PREFIX) {
    if (pattern.test(String(area || "").trim())) return meta
  }
  return { prefix: "90", slug: "agent" }
}

/** @param {string} text */
export function captionSlug(text) {
  const slug = String(text || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
    .replace(/-+$/g, "")
  return slug
}

/** @param {string} name */
function safeName(name) {
  const base = path.basename(String(name || "").trim())
  if (!base || base !== String(name || "").trim() || base.startsWith(".")) return ""
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*\.png$/i.test(base)) return ""
  return base
}

function isPng(file) {
  try {
    const head = readFileSync(file).subarray(0, 8)
    return head.length === 8 && head.equals(PNG_MAGIC)
  } catch {
    return false
  }
}

function oneLine(value) {
  return String(value || "")
    .replace(/\s+/g, " ")
    .trim()
}

/** @param {Date} date */
function localDay(date) {
  const pad = (n) => String(n).padStart(2, "0")
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/**
 * @param {{
 *   src: string,
 *   outDir?: string,
 *   view?: string,
 *   area?: string,
 *   caption: string,
 *   appearance?: string,
 *   sources?: string[],
 *   docPath?: string,
 *   name?: string,
 *   move?: boolean,
 *   index?: boolean,
 *   now?: Date,
 *   chrome?: string,
 * }} options
 */
export function addScreenshot(options) {
  if (!options || typeof options !== "object") throw new Error("screenshot:add needs options")
  const outDir = path.resolve(options.outDir || DEFAULT_OUT)
  const src = path.resolve(String(options.src || ""))
  const caption = oneLine(options.caption)
  const view = oneLine(options.view || caption)
  const area = oneLine(options.area || DEFAULT_AREA)
  const appearance = oneLine(options.appearance || "First capture of this surface; nothing to compare yet.")
  const sources = (Array.isArray(options.sources) ? options.sources : [])
    .map(oneLine)
    .filter(Boolean)
  const now = options.now instanceof Date ? options.now : new Date()

  if (!options.src) throw new Error("screenshot:add needs a source PNG")
  if (!caption) throw new Error("screenshot:add needs --caption")
  if (!existsSync(src) || !statSync(src).isFile()) throw new Error(`source not found: ${src}`)
  if (path.extname(src).toLowerCase() !== ".png") throw new Error(`source must be a .png: ${src}`)
  if (!isPng(src)) throw new Error(`source is not a PNG: ${src}`)
  mkdirSync(outDir, { recursive: true })

  const requested = options.name ? safeName(options.name) : ""
  if (options.name && !requested) throw new Error(`bad target name: ${options.name}`)
  const prefix = namePrefix(area)
  const name =
    requested ||
    safeName(`${prefix.prefix}-${prefix.slug}-${captionSlug(caption) || "capture"}.png`)
  if (!name) throw new Error(`bad target name: ${options.name || ""}`)
  const target = path.join(outDir, name)

  let archived = null
  if (existsSync(target) && path.resolve(target) !== src) {
    archived = archiveShot(outDir, name, now)
  }
  if (path.resolve(target) !== src) {
    copyFileSync(src, target)
  }
  if (options.move && path.resolve(target) !== src) {
    unlinkSync(src)
  }

  const sidecar = path.join(outDir, name.replace(/\.png$/i, ".txt"))
  writeFileSync(sidecar, buildSidecar({ name, view, area, caption, appearance, sources, now, globalChrome: options.chrome }), "utf8")
  const log = appendAppearanceEntry({ outDir, name, view, area, caption, appearance, src, docPath: options.docPath, now })

  let reel = null
  if (options.index !== false) {
    reel = writeReelIndex(outDir)
  }
  return {
    file: name,
    path: target,
    sidecar,
    archived,
    log: log.path,
    reel,
  }
}

export function buildSidecar({ name, view, area, caption, appearance, sources = [], now = new Date(), globalChrome }) {
  const chrome = globalChrome || (/^(iphone|ios|mobile)\b/i.test(area) ? MOBILE_CHROME : GLOBAL_HEADER)
  const sourceLines = sources.length
    ? sources.map((source) => `  - ${source}`).join("\n")
    : "  - (ad-hoc capture; add the component paths that drew this screen)"
  return `================================================================================
SCREENSHOT: ${name}
VIEW: ${view}
AREA: ${area}
CAPTURED: ${localDay(now)} by screenshot:add
APPEARANCE: ${appearance}
SOURCE FILES:
${sourceLines}
================================================================================

GLOBAL CHROME (all screens)
${String(chrome || GLOBAL_HEADER)
  .split("\n")
  .map((line) => `  ${line}`)
  .join("\n")}

VIEW-SPECIFIC
${caption}
`
}

const LOG_HEADER = `# Appearance log

Every ad-hoc capture saved by \`npm run screenshot:add\`. Newest first. Each entry
names the reel file, the caption, and what changed on screen. The PNG and its
\`.txt\` sidecar live in this folder and are indexed by \`npm run screenshot-reel\`.
Re-uploading the same name adds a second entry; the previous frame moves to
\`history/<name>/\` and the reel keeps both.

`

/**
 * Add one entry under the header, newest first. Keeps the file readable and
 * never rewrites an older note.
 */
export function appendAppearanceEntry({ outDir, name, view, area, caption, appearance, src, docPath, now = new Date() }) {
  const file = path.join(outDir, LOG_FILE)
  const existing = existsSync(file) ? readFileSync(file, "utf8") : LOG_HEADER
  const heading = `## ${localDay(now)} · \`${name}\``
  const body = [
    `**${area}** — ${view}`,
    "",
    caption,
    "",
    `- Appearance: ${appearance}`,
    `- Source: ${src}`,
    docPath ? `- Doc: \`${docPath}\`` : "",
    "",
  ]
    .filter((line, index) => line !== "" || index === 0)
    .join("\n")
  const entry = `${heading}\n${body}\n`
  const at = existing.indexOf("\n## ")
  const next = at >= 0 ? `${existing.slice(0, at).trimEnd()}\n\n${entry}${existing.slice(at + 1)}` : `${existing.trimEnd()}\n\n${entry}`
  const tmp = `${file}.tmp`
  writeFileSync(tmp, next, "utf8")
  renameSync(tmp, file)
  return { path: file }
}

function usage() {
  return `Save a screen capture into docs/screenshots and the screenshot reel.

Usage:
  npm run screenshot:add -- <capture.png> --caption "..." [options]

Required:
  --caption "..."      relevant caption; also the reel description

Options:
  --view "..."         reel view label (default: the caption)
  --area "..."         reel group (default: ${DEFAULT_AREA})
  --appearance "..."   what changed visually; logged in APPEARANCE.md and the reel
  --name "..."         target basename, e.g. 30-ios-home.png
  --source path        a source file that drew the screen (repeatable)
  --sources a,b        same, comma separated
  --doc path.md        documentation path for the reel
  --chrome "..."       replace the GLOBAL CHROME block (phone shells default to a mobile blurb)
  --move               delete the source after the copy
  --no-index           skip the reel rebuild

Examples:
  npm run screenshot:add -- /tmp/inventory-closet.png --view "Inventory → Closet" \\
    --caption "Closet with the coat rail and packing rows." --area "Inventory" \\
    --appearance "Coat rail is now a cutout board." \\
    --source components/Inventory/closet-scene.tsx --move
`
}

/**
 * @param {string[]} argv
 */
export function parseArgs(argv) {
  const options = { sources: [] }
  const positional = []
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === "--help" || arg === "-h") {
      options.help = true
      continue
    }
    if (arg === "--move") {
      options.move = true
      continue
    }
    if (arg === "--no-index") {
      options.index = false
      continue
    }
    if (!arg.startsWith("--")) {
      positional.push(arg)
      continue
    }
    const eq = arg.indexOf("=")
    const key = eq >= 0 ? arg.slice(2, eq) : arg.slice(2)
    const value = eq >= 0 ? arg.slice(eq + 1) : argv[++i]
    if (value == null) throw new Error(`missing value for --${key}`)
    if (key === "source") options.sources.push(value)
    else if (key === "sources") options.sources.push(...String(value).split(",").map((item) => item.trim()).filter(Boolean))
    else if (key === "name") options.name = value
    else if (key === "view") options.view = value
    else if (key === "area") options.area = value
    else if (key === "caption") options.caption = value
    else if (key === "appearance") options.appearance = value
    else if (key === "doc") options.docPath = value
    else if (key === "chrome") options.chrome = value
    else if (key === "out") options.outDir = value
    else throw new Error(`unknown option --${key}`)
  }
  if (positional[0]) options.src = positional[0]
  if (positional[1]) throw new Error(`unexpected argument: ${positional[1]}`)
  return options
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  try {
    const options = parseArgs(process.argv.slice(2))
    if (options.help) {
      console.log(usage())
    } else {
      const saved = addScreenshot(options)
      console.log(`Saved ${saved.file}`)
      console.log(`  png    ${saved.path}`)
      console.log(`  sidecar ${saved.sidecar}`)
      if (saved.archived) console.log(`  archived previous frame ${saved.archived}`)
      console.log(`  log    ${saved.log}`)
      if (saved.reel) console.log(`  reel   ${saved.reel.shotCount} shots, ${saved.reel.frameCount} frames`)
      console.log(`See it: npm run screenshot-reel`)
    }
  } catch (error) {
    console.error(`screenshot:add — ${error.message}`)
    process.exit(1)
  }
}
