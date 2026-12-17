/**
 * @vitest-environment jsdom
 */
/**
 * A full digest against a local Ollama model (minutes). Opt in:
 * `DOC_LIVE=1 npx vitest run lib/doc-ask-bimby/live.scratch.test.ts`
 */
import { it } from "vitest"
import { RESIDENT_MODEL } from "@/lib/bim-flow/ollama"
import { DOC_ASK_SCHEMA, docAskPrompt, docFacts, checkReply } from "./ask"
import { digestTree } from "./digest"
import { runDigest } from "./digest-run"

const topics = [
  ["Ada Lovelace", "argued the Analytical Engine could act on symbols, not only numbers, so it might compose music from rules for harmony."],
  ["Carl Jung", "held that a symbol carries meaning in levels: a personal layer on top, a shared layer of archetypes beneath, each level built from the one below."],
  ["Marilyn Monroe", "read Rilke between takes and wrote that a line of verse means more when you hear the whole poem behind it."],
  ["Albert Einstein", "compared a theory to a building: the floors rest on axioms, and a crack low down shows up everywhere above."],
]
const parts: string[] = []
for (let c = 0; c < 60; c++) {
  const [who, idea] = topics[c % 4]
  parts.push(`<h2>Part ${c + 1}: ${who}</h2>`)
  parts.push(`<p>${who} ${idea}</p>`)
  for (let i = 0; i < 40; i++) parts.push(`<p>Aside ${c}.${i}: the walk home was long, the tea was cold, and the notebook filled with small sketches of the day's work.</p>`)
  if (c === 33) parts.push("<p>Jung put it plainly: words build phrases, phrases build stories, stories build myths, and a myth means something no single word can. Meaning lives in the hierarchy, not in the letters.</p>")
  if (c === 50) parts.push("<p>Einstein ended the notebook by saying the four of them had been describing the same thing: rules that stack, where each floor means something only because of the floors beneath it.</p>")
}
const facts = docFacts(parts.join(""))

async function chat(system: string, user: string, schema: Record<string, unknown>, maxTokens: number, temperature: number) {
  const r = await fetch("http://localhost:11434/api/chat", {
    method: "POST",
    body: JSON.stringify({ model: RESIDENT_MODEL, stream: false, format: schema, think: false, options: { temperature, num_ctx: 4096, num_predict: maxTokens }, messages: [{ role: "system", content: system }, { role: "user", content: user }] }),
  })
  return JSON.parse((await r.json()).message.content)
}

it.skipIf(process.env.DOC_LIVE !== "1")("live digest", async () => {
  const tree = digestTree(facts)
  console.log(`paragraphs ${facts.length}, levels ${tree.map((l) => l.length).join(" > ")}`)
  const t = Date.now()
  const r = await runDigest({
    docId: "live", title: "Notebook of minds", facts,
    model: { name: "qwen", call: async (q) => chat(q.system, q.user, q.schema, q.maxTokens ?? 260, q.temperature ?? 0.2) },
    onStep: (s) => { if (s.done % 10 === 0) console.log(`step ${s.done}/${s.total} ${Math.round((s.msPerCall ?? 0) / 1000)}s/call`) },
  })
  console.log(`END ${r.end} ${r.error ?? ""} in ${Math.round((Date.now() - t) / 1000)}s`)
  const { loadDigest } = await import("./digest-run")
  const notes = loadDigest("live").notes
  for (const n of tree[tree.length - 1]) console.log(`TOP ${facts[n.from].id}-${facts[n.to].id}: ${notes[n.key]}`)
  const p = docAskPrompt("Notebook of minds", facts, [], "Sum this up in a few lines.", notes)
  const raw = await chat(p.system, p.user, DOC_ASK_SCHEMA, 900, 0.3)
  const c = checkReply(raw, facts)
  console.log(`READ: ${p.read}\nANSWER: ${c.ok ? c.value.answer : "BAD"}\nCITES: ${c.ok ? c.value.cites.join(" ") : ""}`)
}, 1_500_000)
