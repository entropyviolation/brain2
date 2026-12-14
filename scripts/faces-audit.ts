/**
 * scripts/faces-audit.ts — Print face and evidence-family counts for one vault (M1)
 *
 *   npm run faces:audit                       the main vault (`data/shared-persist.json`)
 *   npm run faces:audit -- --user 3           a signed-in account's vault (`data/users/3/`), e.g. testpilot
 *   npm run faces:audit -- --file <path>      any shared-persist JSON file
 *   add --text                                also print what each `whole` claim says
 *
 * Reads only; writes nothing. Counts only, unless `--text`. Run it locally and never commit its output: the counts
 * go in `docs/BRAIN_MODEL_PLAN.md` §6 under a dated note, the content nowhere. Logic: `lib/self-image/faces-audit.ts`.
 */
import fs from "node:fs"
import path from "node:path"
import { auditFaces, auditLines } from "@/lib/self-image/faces-audit"
import type { ClaimItemLike } from "@/lib/self-image/claim"

function vaultFile(args: string[]): string {
  const at = (flag: string) => {
    const i = args.indexOf(flag)
    return i >= 0 ? args[i + 1] : undefined
  }
  const file = at("--file")
  if (file) return path.resolve(file)
  const user = at("--user")
  if (user) {
    if (!/^\d+$/.test(user)) throw new Error("--user takes an account number")
    return path.resolve("data", "users", user, "shared-persist.json")
  }
  return path.resolve("data", "shared-persist.json")
}

function readItems(file: string): ClaimItemLike[] {
  const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as { items?: Record<string, unknown> }
  const raw = parsed.items?.["brain2-task-storage"]
  if (raw == null) return []
  const store = (typeof raw === "string" ? JSON.parse(raw) : raw) as { state?: { tasks?: ClaimItemLike[] } }
  return store.state?.tasks ?? []
}

export function main(args: string[]): number {
  const file = vaultFile(args)
  if (!fs.existsSync(file)) {
    console.error(`No vault at ${file}`)
    return 1
  }
  const items = readItems(file)
  const audit = auditFaces(items, new Date(), { sources: items, withText: args.includes("--text") })
  console.log(`faces audit · ${path.relative(process.cwd(), file)} · ${items.length} items · ${new Date().toISOString().slice(0, 10)}`)
  for (const line of auditLines(audit)) console.log(line)
  return 0
}
