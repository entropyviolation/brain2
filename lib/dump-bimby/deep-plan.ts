/**
 * lib/dump-bimby/deep-plan.ts — The card and the reply for a long message, from its checked reading (pure)
 *
 * Every item becomes one change on the Report card, in a named group, with the words it rests on. What was said is
 * swept by Accept all. What was only implied about a person, a place or an event, and every guess, is a question
 * (`ask`): it is saved only on its own Yes. Plans go to the task that already exists when there is one.
 */
import { fmtClock, fmtDateTime } from "@/lib/report-bimby/time"
import type { Effect, ReportPlan } from "@/lib/report-bimby/types"
import type { TalkDial } from "@/lib/filing-bimby/reply"
import { overlap, unread, type DeepItem, type DeepKind, type TimeShare } from "./deep-read"
import { SMALL_SHARE, type SplitRead } from "./deep-split"
import { matchTask, type NamedTask } from "./match"

export interface DeepContext {
  tasks: NamedTask[]
  /** People known by name, with who they are to the person ("sister"). */
  people: { name: string; relation?: string }[]
  /** Location pens that exist, so "home" paints Location only when there is a pen for it. */
  places: string[]
}

export const DEEP_GROUPS = ["Feelings and thoughts", "Right now", "People", "What happened", "Plans", "Ideas", "Food, drink, shopping", "Patterns", "Not sorted"] as const
type Group = (typeof DEEP_GROUPS)[number]

const cap = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) : s)
const pad = (n: number) => String(n).padStart(2, "0")
const TODAY = /\b(?:today|tonight|right now|asap|this (?:morning|afternoon|evening))\b/i

/** "my sister" → the saved person who is the sister; else the words, without "my" and "the", as a name. */
export function whoIs(about: string, people: DeepContext["people"]): { name: string; known: boolean } {
  const said = about.replace(/^(?:my|the|our)\s+/i, "").trim()
  const low = said.toLowerCase()
  const hits = people.filter((p) => p.name.toLowerCase() === low || p.name.toLowerCase().split(/\s+/)[0] === low || p.relation?.toLowerCase() === low)
  return hits.length === 1 ? { name: hits[0]!.name, known: true } : { name: cap(said), known: false }
}

type Draft = Omit<Effect, "id" | "status">

export function buildDeepEffects(text: string, items: readonly DeepItem[], shares: readonly TimeShare[], split: SplitRead | null, ctx: DeepContext, now: Date, covered: readonly string[] = []): Draft[] {
  const at = `${pad(now.getHours())}:${pad(now.getMinutes())}`
  const line = (value: string): Effect["fields"] => [{ key: "line", label: "Saved as", type: "text", value }]
  const out: Draft[] = []
  const put = (i: DeepItem, group: Group, title: string, rest: Pick<Draft, "kind" | "fields"> & Partial<Draft>, ask?: string) => {
    const unsure = i.sure === "guess" || (i.sure === "implied" && (i.kind === "person" || i.kind === "place" || i.kind === "happened"))
    out.push({
      title,
      reasoning: [i.sure === "said" ? "You said it." : i.sure === "implied" ? "Not said outright. It follows from your words." : "A guess from your words."],
      evidence: [`“${i.quote}”`],
      group,
      ...(i.sure !== "said" ? { sure: i.sure } : {}),
      ...(unsure ? { ask: ask ?? `${title}. Is that right?` } : {}),
      ...rest,
    })
  }
  const about = (i: DeepItem) => (i.about && overlap(i.about, i.text) < 0.8 ? ` (about ${i.about})` : "")

  for (const i of items) {
    switch (i.kind) {
      case "feeling":
        put(i, "Feelings and thoughts", cap(i.text) + (about(i) && i.about.length <= 50 ? about(i) : ""), { kind: "line", fields: line(`note: mood: ${i.text}${about(i)} at ${at}`) })
        break
      case "thought":
        put(i, "Feelings and thoughts", cap(i.text), { kind: "line", fields: line(`note: thought: ${i.text}`) })
        break
      case "place": {
        const pen = ctx.places.find((p) => p.toLowerCase() === i.text.toLowerCase())
        const here = i.when === "now"
        put(i, "Right now", here ? `At ${i.text}` : `Was at ${i.text}`, { kind: "line", fields: line(here && pen ? `at: ${pen}` : `note: place: ${here ? "" : "was at "}${i.text}${here ? ` at ${at}` : ""}`) }, here ? `Are you at ${i.text}?` : undefined)
        break
      }
      case "person": {
        const who = whoIs(i.about, ctx.people)
        put(
          i,
          "People",
          `${who.name}: ${i.text}`,
          { kind: "person-note", fields: [{ key: "person", label: "Person", type: "text", value: who.name }, { key: "text", label: "Note", type: "text", value: i.text }, { key: "at", label: "When", type: "datetime", value: fmtDateTime(now.getTime(), true) }] },
        )
        if (!who.known) out[out.length - 1]!.reasoning.push(`${who.name} is not in People yet. Accepting makes the page.`)
        break
      }
      case "doing":
        put(i, "Right now", cap(i.text), { kind: "line", fields: line(`note: doing: ${i.text} at ${at}`) })
        break
      case "happened":
        put(i, "What happened", cap(i.text), { kind: "line", fields: line(`note: ${i.text}`) })
        break
      case "plan": {
        if (covered.some((c) => overlap(i.text, c) >= 0.6)) break
        const task = matchTask(i.text, ctx.tasks)
        const today = TODAY.test(i.quote)
        if (task)
          put(i, "Plans", `${task.name}: said again`, {
            kind: "amend",
            ref: task.id,
            fields: [
              { key: "urgency", label: "Priority (1–5)", type: "select", value: "keep", options: ["keep", "3", "4", "5"] },
              { key: "today", label: "On today's to do", type: "select", value: today ? "yes" : "no", options: ["yes", "no"] },
              { key: "by", label: "Due by", type: "datetime", value: "" },
              { key: "note", label: "Note on the task", type: "text", value: `Said again ${now.toLocaleDateString("en-US", { month: "short", day: "numeric" })}: ${i.quote}` },
            ],
          })
        else put(i, "Plans", `${cap(i.text)}${today ? " (today)" : ""}`, { kind: "line", fields: line(`${today ? "to do today" : "inbox"}: ${i.text}`) })
        break
      }
      case "idea":
        if (!covered.some((c) => overlap(i.text, c) >= 0.6)) put(i, "Ideas", cap(i.text), { kind: "line", fields: line(`inbox: idea: ${i.text}`) })
        break
      case "buy":
        put(i, "Food, drink, shopping", `Buy ${i.text}`, { kind: "line", fields: line(`shopping: ${i.text}`) })
        break
      case "food":
      case "drink":
        put(i, "Food, drink, shopping", cap(i.text), { kind: "line", fields: line(`intake ${i.kind}: ${i.text}`) })
        break
      case "medicine":
        put(i, "Food, drink, shopping", cap(i.text), { kind: "line", fields: line(`intake drug: ${i.text}`) })
        break
    }
  }

  if (shares.length) {
    out.push({
      kind: "line",
      group: "Right now",
      title: shares.map((s) => `${s.percent}% ${s.what}`).join(", "),
      reasoning: ["The split as you said it, kept with its time."],
      evidence: shares.map((s) => `“${s.quote}”`),
      fields: line(`note: time split at ${at}: ${shares.map((s) => `${s.percent}% ${s.what}`).join(", ")}`),
    })
    for (const p of split?.parts ?? []) {
      const fields = (a: number, b: number): Effect["fields"] => [
        { key: "label", label: "Activity", type: "text", value: p.share.what },
        { key: "start", label: "From", type: "datetime", value: fmtDateTime(a, true) },
        { key: "end", label: "To", type: "datetime", value: fmtDateTime(b, true) },
      ]
      const total = split!.window ? split!.window.end - split!.window.start : 0
      for (const b of p.blocks)
        out.push({
          kind: "timeblock",
          group: "Right now",
          title: `${cap(p.share.what)}, ${fmtClock(b.start)} to ${fmtClock(b.end)}`,
          reasoning: [`You said ${p.share.percent}%. This computer saw ${p.minutes} min of it, ${Math.round((p.minutes * 60_000 * 100) / total)}% of the stretch since ${fmtClock(split!.window!.start)}.`],
          evidence: [`Seen: ${b.saw.join(", ")}.`],
          fields: fields(b.start, b.end),
        })
      if (p.guess)
        out.push({
          kind: "timeblock",
          group: "Right now",
          sure: "guess",
          title: `${cap(p.share.what)}, maybe ${fmtClock(p.guess.start)} to ${fmtClock(p.guess.end)}`,
          ask: `When were you on ${p.share.what}? My guess is ${fmtClock(p.guess.start)} to ${fmtClock(p.guess.end)}.`,
          reasoning: [`No app, page or file on this computer matches it. ${p.share.percent}% of the stretch since ${fmtClock(split!.window!.start)} is about ${Math.round((p.guess.end - p.guess.start) / 60_000)} min, and where it falls is a guess.`],
          evidence: [`“${p.share.quote}”`],
          fields: fields(p.guess.start, p.guess.end),
        })
    }
  }

  const rest = unread(text, items, shares).filter((s) => !covered.some((c) => overlap(s, c) >= 0.5))
  if (rest.length)
    out.push({
      kind: "line",
      group: "Not sorted",
      title: rest.length === 1 ? "One sentence I could not sort" : `${rest.length} sentences I could not sort`,
      reasoning: ["Kept in your words, so nothing you said is lost."],
      evidence: rest.map((s) => `“${s}”`),
      fields: line(`note: ${rest.join(" ")}`),
    })
  const order = (d: Draft) => DEEP_GROUPS.indexOf(d.group as Group)
  return out.map((d, n) => ({ d, n })).sort((a, b) => order(a.d) - order(b.d) || a.n - b.n).map((x) => x.d)
}

const COUNT: readonly (readonly [readonly DeepKind[], string, string])[] = [
  [["feeling"], "feeling", "feelings"],
  [["thought"], "thought", "thoughts"],
  [["place"], "place", "places"],
  [["person"], "fact about people", "facts about people"],
  [["happened"], "event", "events"],
  [["doing"], "activity", "activities"],
  [["plan"], "plan", "plans"],
  [["idea"], "idea", "ideas"],
  [["buy", "food", "drink", "medicine"], "thing eaten, drunk or to buy", "things eaten, drunk or to buy"],
]

const list = (xs: string[]) => (xs.length < 2 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`)

/** The questions still open on a card, in order. */
export const openAsks = (plan: Pick<ReportPlan, "effects">): Effect[] => plan.effects.filter((e) => e.ask && e.status === "pending")

/**
 * What BIM says over the card. Log: counts only, no question in words. Balanced: what it understood and one question.
 * Chat (with no model to write it, `deep-run.ts`): the same, with up to three questions.
 */
export function deepReply(items: readonly DeepItem[], shares: readonly TimeShare[], split: SplitRead | null, plan: Pick<ReportPlan, "effects">, dial: TalkDial): string {
  const asks = openAsks(plan)
  const counts = COUNT.map(([kinds, one, many]) => [items.filter((i) => kinds.includes(i.kind)).length, one, many] as const).filter(([n]) => n > 0)
  if (dial === "log") {
    const total = plan.effects.length
    return `${total} read${asks.length ? `, ${asks.length} to check` : ""}. ${counts.map(([n, one, many]) => `${n} ${n === 1 ? one : many}`).join(" · ")}${shares.length ? `${counts.length ? " · " : ""}split in ${shares.length}` : ""}`.trim()
  }
  const said: string[] = []
  const feel = items.filter((i) => i.kind === "feeling").map((i) => i.text.toLowerCase())
  if (feel.length) said.push(`I hear ${list([...new Set(feel)].slice(0, 4))}.`)
  const main = shares.length ? [...shares].sort((a, b) => b.percent - a.percent)[0]! : null
  if (main) {
    const p = split?.parts.find((x) => x.share === main)
    said.push(p?.minutes ? `Mostly ${main.what} right now: you said ${main.percent}%, and this computer saw ${p.minutes} min of it.` : `Mostly ${main.what} right now (${main.percent}%).`)
  }
  const other = counts.filter(([, one]) => one !== "feeling").map(([n, one, many]) => `${n} ${n === 1 ? one : many}`)
  if (other.length) said.push(`Also on the card: ${list(other)}.`)
  const small = shares.filter((s) => s.percent < SMALL_SHARE)
  if (dial === "chat" && small.length) said.push(`${cap(small[0]!.what)} is a small part, so I gave it no time block.`)
  const qs = asks.slice(0, dial === "chat" ? 3 : 1).map((e) => e.ask!)
  return [said.join(" ") || "I read all of it. It is on the card.", qs.join(" ")].filter(Boolean).join("\n\n")
}
