/**
 * scripts/lane-nominate-bench.mts — Which prompt makes cheap models nominate the right BIM chat lanes
 *
 *   npx tsx scripts/lane-nominate-bench.mts run    --id screen1 --model qwen2.5:3b-instruct --copies 5 [--variants a,b] [--split dev|held|all] [--conc 4]
 *   npx tsx scripts/lane-nominate-bench.mts report --id screen1
 *
 * `run` asks every labelled lane line (`lane-cases.ts`) `copies` times per prompt variant (`lane-prompts.ts`),
 * temperature spread 0.5 to 1.0, and appends each ballot to `data/swarm-lab/lane-nominate/<id>.jsonl` (resumable:
 * a done (variant, line, copy) is skipped). `report` replays the ballots at shares 0.1 to 0.7 and prints a table
 * per variant. Lines alternate dev and held (even and odd index): pick on dev, confirm on held. OLLAMA sets the base.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { VOTE_POINTS } from "@/lib/swarm-vote/points"
import { LANE_PROMPTS, lanePrompt, scoreNominations } from "@/lib/swarm-vote/lane-prompts"
import { nominate } from "@/lib/swarm-vote/tally"

const [cmd = "run", ...rest] = process.argv.slice(2)
const flag = (k: string, d?: string) => { const i = rest.indexOf(k); return i >= 0 ? rest[i + 1] : d }
const id = flag("--id", "screen")!
const dir = path.join(process.cwd(), "data", "swarm-lab", "lane-nominate")
mkdirSync(dir, { recursive: true })
const file = path.join(dir, `${id}.jsonl`)
const point = VOTE_POINTS.find((p) => p.id === "bim-lane")!
const names = point.actions.map((a) => a.name)
const split = flag("--split", "all")!
const cases = point.cases.map((c, i) => ({ c, i })).filter(({ i }) => split === "all" || (split === "dev" ? i % 2 === 0 : i % 2 === 1))

interface Row { variant: string; line: number; copy: number; model: string; ranking: string[]; ms: number; error?: string }
const load = (): Row[] => (existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [])

/** A restarting daemon or a model swap fails a call for a few seconds: wait and try again before it counts as an error. */
async function askRetry(...a: Parameters<typeof ask>) {
  for (let t = 0; ; t++) {
    try { return await ask(...a) } catch (e) {
      if (t >= 6) throw e
      await new Promise((r) => setTimeout(r, 1500 * 2 ** Math.min(t, 4)))
    }
  }
}

async function ask(base: string, model: string, system: string, schema: unknown, line: string, temperature: number) {
  const res = await fetch(`${base}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model, stream: false, format: schema, think: false, options: { temperature, num_ctx: 4096, num_predict: 120 }, messages: [{ role: "system", content: system }, { role: "user", content: line }] }),
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const j = (await res.json()) as { message?: { content?: string } }
  return JSON.parse(j.message?.content ?? "null") as unknown
}

async function run() {
  const model = flag("--model", "qwen2.5:3b-instruct")!
  const copies = Number(flag("--copies", "5"))
  const conc = Number(flag("--conc", "4"))
  const base = process.env.OLLAMA ?? process.env.BRAIN2_OLLAMA_URL ?? "http://127.0.0.1:11434"
  const variants = (flag("--variants")?.split(",") ?? LANE_PROMPTS.map((p) => p.id)).map((v) => lanePrompt(v)!).filter(Boolean)
  const done = new Set(load().map((r) => `${r.model}|${r.variant}|${r.line}|${r.copy}`))
  const jobs: { v: (typeof variants)[number]; i: number; copy: number }[] = []
  for (let copy = 0; copy < copies; copy++) for (const v of variants) for (const { i } of cases) if (!done.has(`${model}|${v.id}|${i}|${copy}`)) jobs.push({ v, i, copy })
  process.stderr.write(`${id}: ${jobs.length} calls, ${variants.length} variants, ${model}\n`)
  const t0 = Date.now()
  let n = 0, errs = 0
  const next = async () => {
    for (let j = jobs.shift(); j; j = jobs.shift()) {
      const temperature = Math.round((0.5 + (copies > 1 ? (0.5 * j.copy) / (copies - 1) : 0.25)) * 100) / 100
      const t = Date.now()
      const row: Row = { variant: j.v.id, line: j.i, copy: j.copy, model, ranking: [], ms: 0 }
      try {
        row.ranking = j.v.read(await askRetry(base, model, j.v.system(point.actions), j.v.schema(names), point.cases[j.i]!.line, temperature), names)
      } catch (e) { row.error = String(e).slice(0, 80); errs++ }
      row.ms = Date.now() - t
      appendFileSync(file, `${JSON.stringify(row)}\n`)
      if (++n % 100 === 0) process.stderr.write(`  ${n} done, ${errs} errors, ${(n / ((Date.now() - t0) / 1000)).toFixed(1)}/s, ${jobs.length} left\n`)
    }
  }
  await Promise.all(Array.from({ length: conc }, next))
  process.stderr.write(`${id}: done, ${n} calls, ${errs} errors\n`)
}

function report() {
  const rows = load()
  const pct = (x: number) => `${Math.round(x * 100)}`.padStart(3)
  for (const half of ["dev", "held"] as const) {
    console.log(`\n== ${half} lines ==`)
    for (const v of [...new Set(rows.map((r) => `${r.model} ${r.variant}`))]) {
      const [model, variant] = v.split(" ") as [string, string]
      const mine = rows.filter((r) => r.model === model && r.variant === variant)
      const lines = [...new Set(mine.map((r) => r.line))].filter((i) => (half === "dev" ? i % 2 === 0 : i % 2 === 1))
      const data = lines.map((i) => ({ right: [point.cases[i]!.expected, ...(point.cases[i]!.also ?? [])], ballots: mine.filter((r) => r.line === i).map((r) => r.ranking) }))
      const lost = mine.filter((r) => r.error || !r.ranking.length).length / (mine.length || 1)
      const top1 = data.reduce((s, d) => s + d.ballots.filter((b) => b[0] && d.right.includes(b[0])).length / (d.ballots.length || 1), 0) / (data.length || 1)
      console.log(`${variant.padEnd(24)} lines ${lines.length} ballots/line ${(mine.length / (lines.length || 1)).toFixed(1)} lost ${pct(lost)}% top1 ${pct(top1)}%  avg ${(mine.reduce((s, r) => s + r.ms, 0) / (mine.length || 1) / 1000).toFixed(1)}s`)
      for (const share of [0.3, 0.4, 0.5, 0.6, 0.7, 0.8]) {
        const s = scoreNominations(data, share, nominate as never)
        console.log(`   share ${share.toFixed(1)}  exact ${pct(s.exact)}  single ${pct(s.exactSingle)}  multi ${pct(s.exactMulti)}  falseFan ${pct(s.falseFan)}  P ${pct(s.precision)} R ${pct(s.recall)} F1 ${pct(s.f1)}`)
      }
    }
  }
}

if (cmd === "report") report()
else await run()
