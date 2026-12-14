/**
 * scripts/activation-shadow-report.ts — Is M5 activation ready to leave shadow? (M5 exit criteria)
 *
 *   npm run activation:shadow                      the main vault (`data/`)
 *   npm run activation:shadow -- --user 3          a signed-in account (`data/users/3/`), e.g. testpilot
 *   npm run activation:shadow -- --days 60         replay the last 60 days of chat (default 30)
 *   add --text                                     also print the sentences behind each Told difference
 *
 * Reads the vault (`shared-persist.json`: items, the activation trace and settings) and the hub's chats
 * (`private/bim-chats.json`). Replays every chat line you said in the window through activation with the Told
 * reader on `self`, and prints the exit criteria. With no Told seed sensors in the vault yet, it uses the seeds the
 * Told reader would write. Reads only; writes nothing. Run it locally and never commit its output.
 * Logic: `lib/modas/activation/shadow-report.ts`.
 */
import fs from "node:fs"
import path from "node:path"
import { listModas, type Moda } from "@/lib/modas/moda-type"
import { listSensors, type SensorItemLike } from "@/lib/modas/sensors/sensor-type"
import { chatLineRow, namesFor } from "@/lib/modas/activation/live"
import { resolveActivationSettings } from "@/lib/modas/activation/settings"
import { shadowLines, shadowReport } from "@/lib/modas/activation/shadow-report"
import { DEFAULT_READERS } from "@/lib/modas/activation/readers"
import type { TraceEntry } from "@/lib/modas/activation/trace"
import type { ActivationRow, ActivationSettings } from "@/lib/modas/activation/types"
import { toldPatternsFrom, toldSeeds } from "@/lib/modas/self-image/told-sensors"
import { toldModaReader } from "@/lib/modas/self-image/told-reader"
import { stripSecretsDeep } from "@/lib/secrets"

const arg = (args: string[], flag: string): string | undefined => {
  const i = args.indexOf(flag)
  return i >= 0 ? args[i + 1] : undefined
}

function dataDir(args: string[]): string {
  const user = arg(args, "--user")
  if (user) {
    if (!/^\d+$/.test(user)) throw new Error("--user takes an account number")
    return path.resolve("data", "users", user)
  }
  return path.resolve("data")
}

function readJson(file: string): unknown {
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : null
}

function storeState<T>(vault: { items?: Record<string, unknown> } | null, key: string): T | null {
  const raw = vault?.items?.[key]
  if (raw == null) return null
  const parsed = (typeof raw === "string" ? JSON.parse(raw) : raw) as { state?: T }
  return parsed.state ?? null
}

type HubLine = { id: string; at: string; who: "you" | "bim"; text: string; waiting?: boolean }
type HubFile = { convos?: Record<string, { lines?: Record<string, HubLine> }>; kept?: Record<string, { lines?: Record<string, HubLine> }> }

function chatLines(hub: HubFile | null): HubLine[] {
  const out = new Map<string, HubLine>()
  for (const group of [hub?.convos, hub?.kept]) {
    for (const c of Object.values(group ?? {})) for (const [id, l] of Object.entries(c.lines ?? {})) out.set(id, { ...l, id: l.id ?? id })
  }
  return [...out.values()].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
}

function addDays(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

export function main(args: string[]): number {
  const dir = dataDir(args)
  const vaultFile = path.join(dir, "shared-persist.json")
  if (!fs.existsSync(vaultFile)) {
    console.error(`No vault at ${vaultFile}`)
    return 1
  }
  const vault = readJson(vaultFile) as { items?: Record<string, unknown> }
  const days = Math.max(1, Number(arg(args, "--days") ?? 30) || 30)
  const today = new Date()
  const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`
  const from = addDays(todayKey, -(days - 1))

  const items = storeState<{ tasks?: (SensorItemLike & { title?: string })[] }>(vault, "brain2-task-storage")?.tasks ?? []
  let sensorItems: SensorItemLike[] = items
  let seeded = false
  if (!toldPatternsFrom(items)) {
    sensorItems = [...items, ...toldSeeds(todayKey).map((s) => ({ ...s, type: "sensor" }))]
    seeded = true
  }
  const sensors = listSensors(sensorItems)
  let modas: Moda[] = listModas(items)
  if (!modas.some((m) => m.kind === "self")) modas = [{ id: "self", title: "You", kind: "self", status: "active", by: "seeded", machine: false }, ...modas]

  const set = storeState<{ overrides?: Partial<ActivationSettings>; byModa?: ActivationSettings["byModa"] }>(vault, "brain2-modas-activation-settings")
  const settings = resolveActivationSettings(set?.overrides ?? {}, set?.byModa ?? {})
  const trace = storeState<{ entries?: TraceEntry[] }>(vault, "brain2-modas-activation-trace")?.entries ?? []

  const lines = stripSecretsDeep(chatLines(readJson(path.join(dir, "private", "bim-chats.json")) as HubFile | null))
  const rows = lines.map(chatLineRow).filter((r): r is ActivationRow => !!r && r.day >= from && r.day <= todayKey)

  const report = shadowReport({
    rows,
    sensors,
    modas,
    settings,
    names: namesFor(items, modas, sensors),
    toldReader: toldModaReader(toldPatternsFrom(sensorItems) ?? undefined),
    readers: DEFAULT_READERS,
    trace,
    withText: args.includes("--text"),
  })
  console.log(`activation shadow report · ${path.relative(process.cwd(), dir) || "."} · ${from} to ${todayKey} · switch ${settings.mode}`)
  if (seeded) console.log("no Told seed sensors in the vault yet: replayed with the seeds the Told reader would write")
  for (const line of shadowLines(report)) console.log(line)
  return 0
}
