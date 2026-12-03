/**
 * lib/recap-bimby/render.ts — One day, said back in full, every row with a ref
 *
 * `buildRecap` numbers the day: the Day Log's ledger (E1…, `gatherDay`), the daily habits (H1…) and the
 * To Dos (T1…). `recapText` says it all in sections, in code, so every time and count is exact with the
 * model off. Screen Time and texts fold into one line per app and per person; everything else is listed.
 * Pure: no stores, no model.
 */

import { clock, duration, gatherDay, untrackedRuns, MINUTES_PER_DAY } from "@/lib/day-log-bimby/gather"
import type { Evidence, EvidenceSource } from "@/lib/day-log-bimby/types"
import { placeStops } from "./places"
import type { Recap, RecapPlaces, RecapSources, RecapStop } from "./types"

export function buildRecap(src: RecapSources): Recap {
  const evidence = gatherDay(src.day)
  return {
    date: src.day.date,
    evidence,
    places: placeStops(evidence),
    habits: src.habits.map((h, i) => ({ ...h, ref: `H${i + 1}` })),
    todos: src.todos.map((t, i) => ({ ...t, ref: `T${i + 1}` })),
    scopes: src.day.scopes.map((s) => ({ id: s.id, name: s.name, pens: s.pens.map((p) => ({ id: p.id, name: p.name })) })),
    ...(src.brief ? { brief: src.brief } : {}),
  }
}

const PARTS: { name: string; from: number; to: number }[] = [
  { name: "Night", from: 0, to: 360 },
  { name: "Morning", from: 360, to: 720 },
  { name: "Afternoon", from: 720, to: 1020 },
  { name: "Evening", from: 1020, to: 1260 },
  { name: "Late", from: 1260, to: MINUTES_PER_DAY },
]

const span = (e: Evidence): string => (e.startMin === null ? "" : e.endMin !== undefined ? `${clock(e.startMin)}–${clock(e.endMin)}` : clock(e.startMin))
const flag = (e: Evidence): string => (e.estimated ? " (time guessed)" : "")
const cut = (t: string, n: number) => (t.length > n ? `${t.slice(0, n).trimEnd()}…` : t)
const row = (e: Evidence): string => `E${e.n} ${span(e)}${span(e) ? " " : ""}${cut(e.what, 140)}${flag(e)}${e.ownWords ? ` — “${cut(e.ownWords, 160)}”` : ""}`
const of = (ev: Evidence[], ...src: EvidenceSource[]) => ev.filter((e) => src.includes(e.source))
const len = (e: Evidence) => (e.startMin !== null && e.endMin !== undefined ? Math.max(0, e.endMin - e.startMin) : 0)

/** "Yesterday, Monday Nov 30" for a date relative to now. */
export function dayWords(date: string, now: Date): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number]
  const day = new Date(y, m - 1, d)
  const back = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() - day.getTime()) / 86_400_000)
  const named = day.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" })
  return back === 0 ? `Today, ${named}` : back === 1 ? `Yesterday, ${named}` : named
}

/** The rough shape of the day: in each part, the longest Activity blocks and where (named places when known). */
export function outlineLines(ev: Evidence[], named?: RecapPlaces): string[] {
  const out: string[] = []
  for (const p of PARTS) {
    const inPart = (e: Evidence) => e.startMin !== null && e.startMin < p.to && (e.endMin ?? e.startMin + 1) > p.from
    const acts = of(ev, "activity", "sleep").filter(inPart).sort((a, b) => len(b) - len(a)).slice(0, 4)
    const places = named
      ? [...new Set(named.stops.filter((s) => s.kind === "stay" && s.startMin < p.to && (s.endMin ?? s.startMin + 1) > p.from).map((s) => named.places[s.key]?.name).filter((n): n is string => !!n))].slice(0, 4)
      : [...new Set(of(ev, "place").filter(inPart).map((e) => e.what.split(" · ")[0]!))].slice(0, 3)
    const said = of(ev, "bim", "telegram", "log").filter(inPart).length
    if (!acts.length && !places.length && !said) continue
    const bits = acts.map((e) => `${e.what.split(" · ")[0]} ${span(e)}`)
    out.push(`${p.name}: ${bits.join("; ") || "nothing on Activity"}${places.length ? ` · at ${places.join(", ")}` : ""}${said ? ` · ${said} line${said === 1 ? "" : "s"} said` : ""}`)
  }
  return out
}

const refList = (refs: number[]) => (refs.length > 4 ? `${refs.slice(0, 3).map((n) => `E${n}`).join(" ")} +${refs.length - 3}` : refs.map((n) => `E${n}`).join(" "))
const stopSpan = (s: RecapStop) => (s.endMin !== undefined && s.endMin > s.startMin ? `${clock(s.startMin)}–${clock(s.endMin)}` : clock(s.startMin))

/**
 * PLACES VISITED (each place once, with where it is) and WHERE, IN ORDER (stays and legs with their refs).
 * Phone pings are counted, not listed.
 */
export function placeLines(r: Recap): { visited: string[]; order: string[] } {
  const p = r.places
  if (!p) return { visited: [], order: [] }
  const nameOf = (key?: string) => (key ? p.places[key]?.name : undefined)
  const walks = of(r.evidence, "activity").filter((e) => e.endMin !== undefined)
  const order = p.stops.map((s) => {
    if (s.kind === "leg") {
      const ends = s.from || s.to ? `${nameOf(s.from) ?? "?"} → ${nameOf(s.to) ?? "?"}` : (s.said ?? "").split(" · ").slice(-1)[0]
      const pen = s.pen && !/^transit$/i.test(s.pen) ? ` (${s.pen} pen)` : ""
      return `${refList(s.refs)} ${stopSpan(s)} in transit${pen}: ${ends}`
    }
    const name = nameOf(s.key) ?? s.pen
    const during = s.key === "home" ? undefined : walks.find((w) => w.startMin! <= s.startMin && w.endMin! >= (s.endMin ?? s.startMin))
    const bits = [s.endMin === undefined ? "arrived, no leave time" : "", during ? `during ${during.what.split(" · ")[0]} E${during.n}` : ""].filter(Boolean)
    return `${refList(s.refs)} ${stopSpan(s)} ${name}${bits.length ? ` (${bits.join("; ")})` : ""}`
  })
  if (p.pings.length) order.push(`${p.pings.length} phone ping${p.pings.length === 1 ? "" : "s"} (“moved ±N m”) left out: ${refList(p.pings)}`)
  const keys = [...new Set(p.stops.filter((s) => s.kind === "stay").map((s) => s.key))]
  const visited = keys.map((key) => {
    const place = p.places[key]
    const stays = p.stops.filter((s) => s.kind === "stay" && s.key === key)
    const mins = stays.reduce((n, s) => n + Math.max(0, (s.endMin ?? s.startMin) - s.startMin), 0)
    const when = stays.length > 3 ? `${stays.length} times` : stays.map(stopSpan).join(", ")
    return `${place?.name ?? key}${place?.where ? ` — ${place.where}` : ""} · ${when}${mins ? ` (${duration(mins)})` : ""}`
  })
  return { visited, order }
}

/** Lines said twice in one breath (told BIM, then logged, the same words) are one line with both refs. */
function saidLines(ev: Evidence[]): string[] {
  const rows = of(ev, "bim", "telegram", "log", "day-note")
  const same = (a: Evidence, b: Evidence) =>
    !!a.ownWords && a.ownWords.toLowerCase() === b.ownWords?.toLowerCase() && (a.startMin === null || b.startMin === null || Math.abs(a.startMin - b.startMin) <= 5)
  const out: string[] = []
  const used = new Set<number>()
  for (const e of rows) {
    if (used.has(e.n)) continue
    const twins = rows.filter((o) => o !== e && !used.has(o.n) && same(e, o))
    for (const t of twins) used.add(t.n)
    out.push(twins.length ? `${row(e)} (also ${twins.map((t) => `${t.what.toLowerCase()} E${t.n}`).join(", ")})` : row(e))
  }
  return out
}

function screenLines(ev: Evidence[], source: EvidenceSource): string[] {
  const by = new Map<string, number>()
  for (const e of of(ev, source)) {
    const app = e.what.split(" · ")[0]!.trim() || "(no app name)"
    by.set(app, (by.get(app) ?? 0) + len(e))
  }
  return [...by].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([app, m]) => `${app} ${duration(m)}`)
}

function peopleLines(ev: Evidence[]): string[] {
  const by = new Map<string, { in: number; out: number; calls: number; callMin: number }>()
  for (const e of of(ev, "text", "call")) {
    const who = e.person ?? "a service"
    const p = by.get(who) ?? { in: 0, out: 0, calls: 0, callMin: 0 }
    if (e.source === "call") (p.calls++, (p.callMin += len(e)))
    else if (e.dir === "out") p.out++
    else p.in++
    by.set(who, p)
  }
  return [...by]
    .sort((a, b) => b[1].in + b[1].out + b[1].calls - (a[1].in + a[1].out + a[1].calls))
    .map(([who, p]) => {
      const bits = [p.out ? `${p.out} sent` : "", p.in ? `${p.in} received` : "", p.calls ? `${p.calls} call${p.calls === 1 ? "" : "s"}${p.callMin ? ` (${duration(p.callMin)})` : ""}` : ""].filter(Boolean)
      return `${who}: ${bits.join(", ")}`
    })
}

/** The whole day as chat text. */
export function recapText(r: Recap, now: Date): string {
  const ev = r.evidence
  const out: string[] = []
  const section = (title: string, lines: string[]) => {
    if (lines.length) out.push("", title, ...lines)
  }
  const sources = new Set(ev.map((e) => e.source)).size + (r.habits.length ? 1 : 0) + (r.todos.length ? 1 : 0)
  out.push(`${dayWords(r.date, now)}: ${ev.length} rows from ${sources} source${sources === 1 ? "" : "s"}, ${r.habits.length} habits, ${r.todos.length} To Dos.`)
  if (r.brief) out.push(`In short: ${r.brief}`)

  section("OUTLINE", outlineLines(ev, r.places))
  section("SLEEP", of(ev, "sleep").map(row))
  section("APPLE HEALTH", of(ev, "health").map((e) => e.what))
  // The iPhone writes a ping for every move and arrival; the visits and drives say where, the pings only fold.
  const named = placeLines(r)
  section(`PLACES VISITED (${named.visited.length})`, named.visited)
  section("WHERE, IN ORDER", named.order)
  const places = r.places ? [] : of(ev, "place")
  const pings = places.filter((e) => e.endMin === undefined)
  section("LOCATION", [...places.filter((e) => e.endMin !== undefined).map(row), ...(pings.length ? [`${pings.length} iPhone ping${pings.length === 1 ? "" : "s"} (moves and arrivals) folded: ${pings.slice(0, 8).map((e) => `E${e.n}`).join(", ")}${pings.length > 8 ? ", …" : ""}`] : [])])
  section("ACTIVITY", of(ev, "activity").map(row))
  const tracked = ev.filter((e) => e.source === "activity" || e.source === "sleep").reduce((n, e) => n + len(e), 0)
  const last = Math.max(0, ...ev.filter((e) => e.startMin !== null).map((e) => e.endMin ?? e.startMin!))
  const gaps = untrackedRuns(ev, Math.min(MINUTES_PER_DAY, last || MINUTES_PER_DAY), 60)
  if (tracked) out.push(`Activity covers ${duration(tracked)}${gaps.length ? `; untracked: ${gaps.map(([a, b]) => `${clock(a)}–${clock(b)}`).join(", ")}` : ""}.`)
  section("COMPANY", of(ev, "company").map(row))
  section("MOOD", of(ev, "mood").map(row))
  section("FOOD AND INTAKE", of(ev, "food", "intake").map(row))
  const kcal = of(ev, "food").reduce((n, e) => n + (e.kcal ?? 0), 0)
  if (kcal) out.push(`Food with plates: ${Math.round(kcal)} kcal.`)
  section("OTHER TRACKING", of(ev, "tracking").map(row))

  const met = r.habits.filter((h) => h.met)
  section(
    `HABITS (${met.length} of ${r.habits.length} done)`,
    r.habits.map((h) => {
      const amount = h.kind === "goal" && h.value !== undefined ? ` ${h.value}${h.goal ? `/${h.goal}` : ""}${h.unit ? ` ${h.unit}` : ""}` : h.kind === "text" && h.text ? ` “${h.text}”` : ""
      return `${h.ref} ${h.met ? "done" : h.missed ? "missed" : "not done"}: ${h.name}${amount}${h.reason ? ` (why: ${h.reason})` : ""}`
    }),
  )
  if (!r.todos.length) out.push("", "TO DO", "Nothing was planned for this day, due on it, or finished on it.")
  const doneTodos = r.todos.filter((t) => t.done)
  section(
    `TO DO (${doneTodos.length} of ${r.todos.length} finished)`,
    r.todos.map((t) => `${t.ref} ${t.done ? `finished${t.doneAt ? ` ${clock(new Date(t.doneAt).getHours() * 60 + new Date(t.doneAt).getMinutes())}` : ""}` : "open"}: ${t.title}${t.why === "deadline" ? " (due this day)" : t.why === "scheduled" ? " (planned for this day)" : ""}`),
  )
  section("PLANS MADE", of(ev, "plan").map(row))
  section("CALENDAR", of(ev, "event").map(row))
  section("SCREEN TIME, MAC", screenLines(ev, "screen-mac"))
  section("SCREEN TIME, IPHONE", screenLines(ev, "screen-phone"))
  section("CALLS AND TEXTS", peopleLines(ev))
  section("SAID TO BIM, TELEGRAM, LOGS", saidLines(ev))
  section("DOCS", of(ev, "doc").map((e) => `E${e.n} ${span(e)} ${e.what}`))
  section("PHOTOS", of(ev, "photo").map((e) => e.what))
  section("YOUR EARLIER CORRECTIONS", of(ev, "amendment").map(row))

  if (!ev.length && !r.habits.length && !r.todos.length) out.push("", "Nothing is recorded for this day.")
  out.push(
    "",
    "Anything wrong or missing? Say it any way you like: “E12 was 3 to 5”, “remove E4”, “I didn't do skincare”, “I also went to the gym 6 to 7”, “T2 was done at 4”. I'll show every change as a card, ask when I'm not sure, and nothing changes until you accept.",
  )
  return out.join("\n")
}

/** One-line evidence list for the line's fold: the ref and what it is, for every row with a ref. */
export function recapEvidence(r: Recap): string[] {
  return [...r.evidence.map((e) => `E${e.n} · ${e.source} · ${span(e)} ${e.what}`), ...r.habits.map((h) => `${h.ref} · habit · ${h.name}`), ...r.todos.map((t) => `${t.ref} · to do · ${t.title}`)]
}
