/**
 * lib/bim-chat-test/export.ts — Selected lines from the BIM chat test page, as one file to hand an LLM
 *
 * Markdown for reading and pasting, JSON for a script. Each case: the line, its chat and device, the reply then, every
 * rerun (newest last) with its route and steps, and the optimal note when there is one. A short preamble says what
 * the cases are so a model reading it cold knows what to do with them. Pure.
 */
import type { TestNote, TestPair, TestRerun } from "./types"

export type ExportCase = { pair: TestPair; reruns: TestRerun[]; note?: TestNote; tags?: string[] }

const fence = (s: string) => {
  const t = s.replace(/\s+$/, "")
  const ticks = /```/.test(t) ? "````" : "```"
  return `${ticks}\n${t}\n${ticks}`
}

const stamp = (iso: string) => iso.replace("T", " ").slice(0, 16)

const PREAMBLE = [
  "# BIM chat cases",
  "",
  "BIM chat is the chat in Brain2 that files what I tell it (to-dos, logs, lists, tracking) and answers questions from my own data.",
  "Each case below is a line I sent, what BIM replied at the time, any reruns through BIM chat as it is now (in a sandbox: nothing was written), and, when I wrote one, **Optimal**: what BIM should have done.",
  "A thumbs up or down on a reply is my verdict on that output, and a feedback comment is my note on it. Accepting or rejecting a card is not a verdict. Use the cases to find where BIM chat goes wrong and what to change. The route chip names the lane that took the line.",
  "Tags are my own labels for a line (\"simple\", \"food\", \"tracking\"), to group the cases.",
  "Each rerun names its build (a hash of BIM chat's code, and the commit it sat on), so reruns of one line show how a change moved the answer. Some lines were typed on the test page to try BIM chat; they have reruns only.",
].join("\n")

export function exportMarkdown(cases: ExportCase[], at = new Date()): string {
  const out = [PREAMBLE, "", `_${cases.length} case${cases.length === 1 ? "" : "s"} · exported ${stamp(at.toISOString())} UTC_`]
  const counts = new Map<string, number>()
  for (const c of cases) for (const t of c.tags ?? []) counts.set(t, (counts.get(t) ?? 0) + 1)
  if (counts.size) out.push("", `Tags in this export: ${[...counts].map(([t, n]) => `${t} (${n})`).join(", ")}`)
  cases.forEach(({ pair, reruns, note, tags }, i) => {
    out.push("", "---", "", `## ${i + 1}. ${pair.text.split("\n")[0]!.slice(0, 80)}`, "")
    out.push(
      pair.source === "typed"
        ? `- Typed on the test page ${stamp(pair.at)} UTC (never sent to BIM chat itself; reruns only)`
        : `- When: ${stamp(pair.at)} UTC · chat "${pair.chatTitle}"${pair.device ? ` · ${pair.device}` : ""}${pair.source === "deleted" ? " · deleted chat" : ""}`,
    )
    if (tags?.length) out.push(`- Tags: ${tags.join(", ")}`)
    if (pair.aboutCard) out.push(`- In reply to card: ${pair.aboutCard}`)
    if (pair.lastBim) out.push(`- BIM's line before it: ${pair.lastBim.split("\n")[0]!.slice(0, 200)}`)
    out.push("", "**Me:**", fence(pair.text))
    if (!pair.replies.length && pair.source !== "typed") out.push("", "**BIM then:** (no reply kept)")
    for (const r of pair.replies) {
      out.push("", `**BIM then**${r.route ? ` (\`${r.route}\`)` : ""}:`, fence(r.text))
      if (r.cardKind) out.push(`Drew a ${r.cardKind} (card not kept)`)
      if (r.evidence?.length) out.push(`Evidence: ${r.evidence.slice(0, 8).join(" · ")}`)
      if (r.feedback?.mark) out.push(`I marked this reply: ${r.feedback.mark === "up" ? "thumbs up (good output)" : "thumbs down (bad output)"}`)
      for (const c of r.feedback?.comments ?? []) out.push(`My feedback comment: ${c.text}`)
    }
    for (const r of reruns) {
      const build = r.build ? `, build ${r.build.code}${r.build.commit ? ` on ${r.build.commit}` : ""}` : ""
      const head = `**BIM now** (rerun ${stamp(r.at)} UTC${build}, ${r.llm ? "LLM on" : "code only"}, ${(r.ms / 1000).toFixed(1)}s${r.reply?.route ? `, \`${r.reply.route}\`` : ""})`
      if (r.error) {
        out.push("", `${head}: failed: ${r.error}`)
        continue
      }
      out.push("", `${head}:`, fence(r.reply?.text ?? ""))
      for (const m of r.reply?.more ?? []) out.push("", "**BIM now, same turn:**", fence(m))
      if (r.reply?.card) out.push("", `Card (${r.reply.card.kind}):`, fence(r.reply.card.data))
      if (r.reply?.choices?.length) out.push(`Choices: ${r.reply.choices.join(" · ")}`)
      if (r.reply?.writes?.length) out.push(`Would have written: ${r.reply.writes.join(", ")}`)
      const took = (r.steps ?? []).filter((s) => s.depth === 0 && s.status === "ok").map((s) => s.actor)
      if (took.length) out.push(`Steps that took it: ${took.join(" → ")}`)
    }
    if (note?.optimal.trim()) out.push("", "**Optimal:**", fence(note.optimal))
  })
  return `${out.join("\n")}\n`
}

export function exportJson(cases: ExportCase[], at = new Date()): string {
  return JSON.stringify(
    {
      what: "BIM chat cases: my line, BIM's reply then, reruns through BIM chat now (sandboxed), and what BIM should have done (optimal).",
      exportedAt: at.toISOString(),
      cases: cases.map(({ pair, reruns, note, tags }) => ({
        line: pair.text,
        ...(tags?.length ? { tags } : {}),
        at: pair.at,
        chat: pair.chatTitle,
        ...(pair.device ? { device: pair.device } : {}),
        ...(pair.lastBim ? { lastBim: pair.lastBim } : {}),
        then: pair.replies.map((r) => ({ text: r.text, ...(r.route ? { route: r.route } : {}), ...(r.cardKind ? { card: r.cardKind } : {}), ...(r.evidence?.length ? { evidence: r.evidence } : {}), ...(r.feedback?.mark ? { marked: r.feedback.mark === "up" ? "good" : "bad" } : {}), ...(r.feedback?.comments?.length ? { comments: r.feedback.comments.map((c) => c.text) } : {}) })),
        ...(pair.source === "typed" ? { typedOnTestPage: true } : {}),
        now: reruns.map((r) => ({ at: r.at, llm: r.llm, ms: r.ms, ...(r.build ? { build: r.build } : {}), ...(r.error ? { error: r.error } : { text: r.reply?.text ?? "", route: r.reply?.route, more: r.reply?.more, card: r.reply?.card, choices: r.reply?.choices, writes: r.reply?.writes, steps: r.steps?.filter((s) => s.depth === 0).map((s) => `${s.actor}:${s.status}`) }) })),
        ...(note?.optimal.trim() ? { optimal: note.optimal } : {}),
      })),
    },
    null,
    1,
  )
}
