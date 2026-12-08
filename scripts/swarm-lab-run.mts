/**
 * scripts/swarm-lab-run.mts — Run a swarm plan against an Ollama daemon and keep every sample for the lab
 *
 *   npx tsx scripts/swarm-lab-run.mts plan.json [--id name] [--title "…"] [--where "this Mac"]
 *
 * The plan is a `SwarmPlan` (`lib/swarm-lab/types.ts`). The base comes from `OLLAMA` (default the local daemon),
 * so a rented GPU is an SSH tunnel away. Writes `data/swarm-lab/<id>.json` every 100 samples, so a stopped run
 * keeps what landed. The lab (`/lab/swarm`) lists it.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { runPlan } from "@/lib/swarm-lab/call"
import { jobsOf } from "@/lib/swarm-lab/plan"
import type { SwarmDataset, SwarmPlan, SwarmSample } from "@/lib/swarm-lab/types"

const args = process.argv.slice(2)
const flag = (k: string) => {
  const i = args.indexOf(k)
  return i >= 0 ? args[i + 1] : undefined
}
const plan = JSON.parse(readFileSync(args[0]!, "utf8")) as SwarmPlan
const id = (flag("--id") ?? `run-${new Date().toISOString().slice(0, 16)}`).replace(/[^A-Za-z0-9._-]/g, "-")
const dir = path.join(process.cwd(), "data", "swarm-lab")
mkdirSync(dir, { recursive: true })
const file = path.join(dir, `${id}.json`)
const samples: SwarmSample[] = []
const save = () => {
  const ds: SwarmDataset = { id, title: flag("--title") ?? id, at: new Date().toISOString(), origin: "script", where: flag("--where") ?? "this Mac", plan, samples }
  writeFileSync(file, JSON.stringify(ds))
}
const total = jobsOf(plan).length
const t0 = Date.now()
process.stderr.write(`${id}: ${total} calls\n`)
await runPlan(plan, { base: process.env.OLLAMA ?? process.env.BRAIN2_OLLAMA_URL ?? "http://127.0.0.1:11434" }, {
  onSample: (s, done) => {
    samples.push(s)
    if (done % 100 === 0) {
      save()
      const rate = done / ((Date.now() - t0) / 1000)
      process.stderr.write(`  ${done}/${total}  ${rate.toFixed(1)}/s  eta ${Math.round((total - done) / rate / 60)} min\n`)
    }
  },
})
save()
process.stderr.write(`${id}: done, ${samples.length} samples, ${samples.filter((s) => s.error).length} errors → ${file}\n`)
