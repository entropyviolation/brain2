/**
 * lib/onboard-bimby/run.ts — The Setup BIMBY: BIM chat's first-run walk, and page tours any time
 *
 * `trySetup` runs ahead of every lane in BIM chat (`sendToBim`, stage `setup`). While setup is active it owns every
 * line, so a "no" is never read as a correction and an answer is never logged. It returns null otherwise, except
 * for the words that start setup and for tours ("tour habits", "take me to goals").
 *
 * The walk is code: one step at a time from `STEPS`, each answer read by `parse.ts` into a card of rows. Nothing is
 * written until Add (`apply.ts`). Every reply carries page keys (`go`) to where the things went.
 */
"use client"

import { BIM_PAGES, type BimGo } from "@/lib/bim-go"
import { useHomeStore } from "@/lib/bim-flow/web-ask"
import { sameNote, useMeStore } from "@/lib/coach-bimby/me-store"
import { applyRows, hasGoal, hasHabit, hasObjective, hasOpenTodo, undoCreated } from "./apply"
import { capFirst, FOCUS, holdsTask, isGibberish, isSetupStart, parseBeliefs, parseClockTimes, parseFocus, parseGoals, parseHabit, parseHome, parseListAnswer, parseName, readIntent, sentences, splitItems, type FocusId, type HabitFreq } from "./parse"
import { focusPitch, introText, offerText, readTourAsk, STEP_NAME, STEPS, stepChoices, TOTAL_ASKED, tourKeys, tourText, toursFor, type StepDef } from "./script"
import { forgetTrialWrites, inTrial, isTrialPhrase, listIds, noteTrialWrites, startTrial, trialEndAsk, tryTrialEnd } from "./trial"
import { setupId, useSetupStore, type Created, type Proposal, type SetupRow, type TodoWhen } from "./store"

export interface SetupChoice {
  label: string
  text: string
}

export interface SetupReply {
  text: string
  route: string
  /** The card this reply draws (`components/Bim/onboard-card.tsx`). */
  onboardId?: string
  go?: BimGo[]
  /** Go to this page as soon as the reply shows ("take me to goals"). */
  goNow?: BimGo["page"]
  choices?: SetupChoice[]
  status?: "ok" | "needs_clarify"
}

const S = () => useSetupStore.getState()
const route = (what: string) => `SETUP · ${what} · code`
const progress = (i: number) => `${Math.min(i + 1, TOTAL_ASKED)}/${TOTAL_ASKED}`

/** The name BIM already keeps ("my name is Ada"), if any. */
export function knownName(): string | null {
  for (const n of useMeStore.getState().notes) {
    const m = /\bmy name is ([a-z][\w'-]*(?: [a-z][\w'-]*)?)/i.exec(n.text)
    if (m) return m[1]!.split(" ").map(capFirst).join(" ")
  }
  return null
}

function rowId() {
  return setupId("row")
}

/** A card for a step, from an answer. Rows already in Brain2 start unchecked, with why. */
export function rowsFor(step: StepDef, text: string): SetupRow[] {
  const kind = step.row?.kind
  if (!kind) return []
  const base = { kind, checked: true } as const
  switch (kind) {
    case "objective":
      return splitItems(text).map((t) => {
        const title = capFirst(t)
        return hasObjective(title) ? { ...base, id: rowId(), text: title, checked: false, note: "already an Objective" } : { ...base, id: rowId(), text: title }
      })
    case "belief":
      return parseBeliefs(text).map((t) => ({ ...base, id: rowId(), text: capFirst(t) }))
    case "goal":
      return parseGoals(text, (step.row?.when as "year") ?? "year").map((g) =>
        hasGoal(g.title) ? { ...base, id: rowId(), text: g.title, when: g.horizon, checked: false, note: "already a goal" } : { ...base, id: rowId(), text: g.title, when: g.horizon },
      )
    case "habit": {
      const freq = (step.row?.when as HabitFreq) ?? "daily"
      return splitItems(text).map((t) => {
        const name = parseHabit(t).name
        const keep = capFirst(t.trim())
        return hasHabit(name, freq) ? { ...base, id: rowId(), text: keep, when: freq, checked: false, note: "you already have this habit" } : { ...base, id: rowId(), text: keep, when: freq }
      })
    }
    case "todo": {
      const when = (step.row?.when as TodoWhen) ?? "today"
      return splitItems(text).map((t) => {
        const title = capFirst(t)
        return hasOpenTodo(title) ? { ...base, id: rowId(), text: title, when, checked: false, note: "already on your To Do" } : { ...base, id: rowId(), text: title, when }
      })
    }
    case "list-item":
      return parseListAnswer(text, step.row?.list ?? "Someday").map((r) => ({ ...base, id: rowId(), text: r.item, list: r.list }))
    case "person":
      return splitItems(text).map((t) => ({ ...base, id: rowId(), text: capFirst(t) }))
    default:
      return []
  }
}

function focusRows(checked: FocusId[]): SetupRow[] {
  return FOCUS.map((f) => ({ id: `focus-${f.id}`, kind: "focus" as const, text: f.label, checked: checked.includes(f.id) }))
}

const pageKey = (page: StepDef["page"], label?: string): BimGo[] => (page ? [{ page, label: label ?? `Open ${BIM_PAGES[page].label} ⇱` }] : [])

/** BIM's question for step `i`, with its card when the step has one (the focus pick). */
function askStep(i: number, lead: string[] = [], go: BimGo[] = []): SetupReply {
  const step = STEPS[i]!
  const st = S()
  if (step.kind === "tour") return finishTour(lead, go)
  st.set({ step: i, awaiting: "answer", openId: undefined })
  const text = [...lead, ...(lead.length ? [""] : []), step.ask(st.profile)].join("\n")
  if (step.kind === "focus") {
    const p: Proposal = { id: setupId("setup"), step: step.id, rows: focusRows(st.profile.focus), status: "open", created: [] }
    st.putProposal(p)
    st.set({ awaiting: "confirm", openId: p.id })
    return { text, route: route(`${step.id} ${progress(i)}`), onboardId: p.id, go, choices: [{ label: "continue", text: "continue" }, { label: "all of it", text: "all of it" }, { label: "pause setup", text: "pause setup" }] }
  }
  return { text, route: route(`${step.id} ${progress(i)}`), go, choices: stepChoices(step) }
}

/** Move on from the current step, saying what just happened first. */
function advance(lead: string[], go: BimGo[] = []): SetupReply {
  return askStep(S().step + 1, lead, go)
}

function record(step: number, created: Created[], proposalId?: string, listsBefore?: Set<string>) {
  const st = S()
  st.set({ history: [...st.history, { step, created, ...(proposalId ? { proposalId } : {}) }] })
  noteTrialWrites(created, listsBefore)
}

/** The last step: what setup made, and keys to every page in the order that matters to them. */
function finishTour(lead: string[], go: BimGo[]): SetupReply {
  const st = S()
  const tally = new Map<Created["store"], number>()
  for (const h of st.history) for (const c of h.created) tally.set(c.store, (tally.get(c.store) ?? 0) + 1)
  const made = [
    tally.get("habit") ? `${tally.get("habit")} habits` : "",
    tally.get("task") ? `${tally.get("task")} To Dos and list items` : "",
    tally.get("goal") ? `${tally.get("goal")} goals` : "",
    tally.get("objective") ? `${tally.get("objective")} Objectives` : "",
    tally.get("note") ? `${tally.get("note")} things I know about you` : "",
  ].filter(Boolean)
  const tours = toursFor(st.profile)
  const name = st.profile.name ? `, ${st.profile.name}` : ""
  st.set({ status: "done", step: STEPS.length - 1, awaiting: "answer", openId: undefined, finishedAt: Date.now() })
  const text = [
    ...lead,
    ...(lead.length ? [""] : []),
    `That's setup${name}. ${made.length ? `Brain2 now holds ${made.join(", ")}.` : "You can fill it in as you go."}`,
    "",
    "Here's where everything lives, most useful to you first:",
    ...tours.slice(0, 6).map((t) => `• ${t.title}: ${t.what}`),
    "",
    "Tap a key to go there. I fold down into the corner so you can look around; tap me there to come back. Say \"tour\" and a page name (\"tour habits\") for a closer look, \"what should I do now?\" when you're stuck, or \"restart setup\" to do this again.",
  ].join("\n")
  return trialEndAsk({ text, route: route("done"), go: [...go, ...tourKeys(tours.slice(0, 8))], choices: tours.slice(0, 4).map((t) => ({ label: `tour ${t.names[0]}`, text: `tour ${t.names[0]}` })) })
}

/** Open a card of rows for the current step. */
function proposeRows(step: StepDef, rows: SetupRow[], more = false): SetupReply {
  const st = S()
  const open = st.openId ? st.proposals[st.openId] : undefined
  let id: string
  if (more && open && open.status === "open") {
    st.addRows(open.id, rows)
    id = open.id
  } else {
    const p: Proposal = { id: setupId("setup"), step: step.id, rows, status: "open", created: [] }
    st.putProposal(p)
    id = p.id
  }
  st.set({ awaiting: "confirm", openId: id })
  const fresh = rows.filter((r) => r.checked).length
  const text = more
    ? `Added ${rows.length} more to the card.`
    : [
        `Here's what I'd add${fresh < rows.length ? ` (${rows.length - fresh} you already have are unchecked)` : ""}. Uncheck anything wrong, fix a name${step.row?.kind === "list-item" ? " or a list" : step.row?.kind === "objective" || step.row?.kind === "belief" || step.row?.kind === "person" ? "" : " or when"}, then press Add.`,
        "Type more to put them on this card too.",
      ].join(" ")
  return {
    text,
    route: route(`${step.id} ${progress(st.step)} · card`),
    onboardId: id,
    choices: [
      { label: "add them", text: "add them" },
      { label: "skip these", text: "skip" },
      { label: "back", text: "back" },
      { label: "pause setup", text: "pause setup" },
    ],
  }
}

/** Add the open card's checked rows, then ask the next step. */
function confirmCard(now: Date): SetupReply {
  const st = S()
  const step = STEPS[st.step]!
  const p = st.openId ? st.proposals[st.openId] : undefined
  if (!p) return askStep(st.step, ["That card is gone. Let's do this one again."])
  if (step.kind === "focus") {
    const focus = p.rows.filter((r) => r.checked).map((r) => r.id.replace(/^focus-/, "") as FocusId)
    st.putProposal({ ...p, status: "added" })
    st.set({ profile: { ...st.profile, focus } })
    record(st.step, [], p.id)
    return advance([focusPitch(S().profile)])
  }
  const setupObjectiveIds = st.history.flatMap((h) => h.created.filter((c) => c.store === "objective").map((c) => c.id))
  const before = inTrial() ? listIds() : undefined
  const out = applyRows(p.rows, now, { setupObjectiveIds })
  S().putProposal({ ...p, status: "added", created: out.created })
  record(st.step, out.created, p.id, before)
  const lead = [
    out.said.length ? `Added ${out.said.join(", ")}.` : "Nothing new to add.",
    ...(out.already.length ? [`Already there, left alone: ${out.already.join("; ")}.`] : []),
    ...(out.created.length && step.after ? [step.after(S().profile)] : []),
  ]
  return advance(lead, out.created.length ? pageKey(step.page) : [])
}

function skipStep(why = "Skipped."): SetupReply {
  const st = S()
  const p = st.openId ? st.proposals[st.openId] : undefined
  if (p && p.status === "open") st.putProposal({ ...p, status: "skipped" })
  record(st.step, [])
  return advance([why])
}

/** Start (or restart) the walk. */
export function startSetup(now: Date, opts: { restart?: boolean; pitched?: boolean } = {}): SetupReply {
  const st = S()
  if (opts.restart || st.status === "done" || st.status === "new") {
    const trial = st.trial
    st.reset()
    if (trial) S().set({ trial: { ...trial, ending: false } })
  }
  S().set({ status: "active", step: 0, awaiting: "answer", startedAt: now.getTime(), openId: undefined })
  const existing = knownName()
  return { text: introText(existing ?? undefined, { pitched: opts.pitched }), route: route(`name ${progress(0)}`), choices: existing ? [{ label: `yes, ${existing}`, text: "yes" }, { label: "pause setup", text: "pause setup" }] : [{ label: "pause setup", text: "pause setup" }] }
}

/** Resume a paused or interrupted walk where it stopped, the open card again if there was one. */
function resume(lead: string): SetupReply {
  const st = S()
  st.set({ status: "active" })
  const p = st.openId ? st.proposals[st.openId] : undefined
  if (st.awaiting === "confirm" && p && p.status === "open") {
    const step = STEPS[st.step]!
    if (step.kind === "focus") return askStep(st.step, [lead])
    return {
      text: `${lead}\n\n${step.ask(st.profile)}\n\nThis card was waiting for you. Press Add, or say "skip".`,
      route: route(`${step.id} ${progress(st.step)} · card`),
      onboardId: p.id,
      choices: [
        { label: "add them", text: "add them" },
        { label: "skip these", text: "skip" },
        { label: "pause setup", text: "pause setup" },
      ],
    }
  }
  return askStep(st.step, [lead])
}

function answerName(text: string, intent: ReturnType<typeof readIntent>): SetupReply {
  const st = S()
  const existing = knownName()
  let name: string | null = null
  if (intent === "yes" && existing) name = existing
  else if (intent === "yes" || (intent === "skip" && existing && /^(no|nope|nah)$/i.test(text.trim().replace(/[.!]+$/, "")))) {
    return { text: "What should I call you, then?", route: route(`name ${progress(0)}`), status: "needs_clarify", choices: [{ label: "skip", text: "skip" }] }
  } else if (intent === "skip") {
    record(st.step, [])
    return advance(["No problem."])
  } else name = parseName(text)
  if (!name) return { text: "I didn't catch a name there. Just the name you'd like me to use, like \"Ada\". (Say \"pause setup\" to talk to me normally.)", route: route(`name ${progress(0)}`), status: "needs_clarify", choices: [{ label: "skip", text: "skip" }] }
  const created: Created[] = []
  if (inTrial() && existing) {
    // A test run never touches the name you already have; the new one is only for the test's copy.
  } else if (!existing || existing.toLowerCase() !== name.toLowerCase()) {
    // A new name replaces the old one, so "what is my name?" has one answer.
    for (const n of useMeStore.getState().notes) if (/\bmy name is\b/i.test(n.text)) useMeStore.getState().removeNote(n.id)
    const note = useMeStore.getState().addNote({ kind: "who", text: `My name is ${name}`, source: "said" })
    if (note) created.push({ store: "note", id: note.id })
  }
  st.set({ profile: { ...st.profile, name } })
  record(st.step, created)
  return advance([])
}

function answerAbout(text: string): SetupReply {
  const st = S()
  const created: Created[] = []
  const notes = useMeStore.getState().notes
  for (const s of sentences(text)) {
    if (notes.some((n) => sameNote(n.text, s))) continue
    const note = useMeStore.getState().addNote({ kind: "who", text: s, source: "said" })
    if (note) created.push({ store: "note", id: note.id })
  }
  const found = parseHome(text)
  // A test run fills an empty home but never replaces one.
  const home = found && inTrial() && useHomeStore.getState().home ? null : found
  if (home) useHomeStore.getState().setHome(home)
  st.set({ profile: { ...st.profile, about: text.trim().slice(0, 1200), ...(home ? { home } : {}) } })
  record(st.step, created)
  const said = created.length ? `Kept ${created.length} ${created.length === 1 ? "thing" : "things"} about you.` : "Got it."
  return advance([`${said}${home ? ` Home is ${home}, for questions like "what's open near me?".` : ""}`])
}

function answerCoach(text: string, intent: ReturnType<typeof readIntent>): SetupReply {
  if (inTrial()) {
    record(S().step, [])
    return advance(["Test run: your coach text times were left as they are."])
  }
  const me = useMeStore.getState()
  const s = text.toLowerCase()
  const times = parseClockTimes(text)
  let said: string
  if (intent === "skip" || /\b(no texts?|don'?t text|no thanks|neither|none)\b/.test(s)) {
    me.setPrefs({ on: false })
    said = "No texts. Say \"turn on coach texts\" if you change your mind."
  } else {
    const morningOnly = /\bmorning only\b|\bjust (the )?morning\b|\bonly (the )?morning\b/.test(s)
    const eveningOnly = /\b(evening|night) only\b|\bjust (the )?(evening|night)\b|\bonly (the )?(evening|night)\b/.test(s)
    const patch: Parameters<typeof me.setPrefs>[0] = { on: true, morningOn: !eveningOnly, eveningOn: !morningOnly }
    if (times.length >= 2) Object.assign(patch, { morning: times[0], evening: times[1] })
    else if (times.length === 1) Object.assign(patch, eveningOnly || /\b(evening|night|check-?in)\b/.test(s) ? { evening: times[0] } : { morning: times[0] })
    me.setPrefs(patch)
    const p = useMeStore.getState().prefs
    const parts = [p.morningOn ? `a morning brief at ${p.morning}` : "", p.eveningOn ? `an evening check-in at ${p.evening}` : ""].filter(Boolean)
    said = `Set: ${parts.join(" and ")}, on Telegram once your phone is paired with BIM. Change it any time ("morning brief at 8am").`
  }
  record(S().step, [])
  return advance([said])
}

function undoLast(): SetupReply {
  const st = S()
  // An open card is dropped first; nothing was written for it.
  const open = st.openId ? st.proposals[st.openId] : undefined
  if (st.awaiting === "confirm" && open && open.status === "open" && STEPS[st.step]!.kind !== "focus") {
    st.putProposal({ ...open, status: "skipped" })
    return askStep(st.step, ["Dropped that card. Nothing was added from it."])
  }
  const last = [...st.history].reverse().find((h) => h.created.length)
  if (!last) return askStep(st.step, ["Nothing from setup to undo yet."])
  const n = undoCreated(last.created)
  forgetTrialWrites(last.created)
  S().set({ history: st.history.filter((h) => h !== last) })
  if (last.proposalId) {
    const p = S().proposals[last.proposalId]
    if (p) S().putProposal({ ...p, status: "skipped" })
  }
  return askStep(last.step, [`Took back ${n} ${n === 1 ? "thing" : "things"} from ${STEP_NAME[STEPS[last.step]!.id] ?? STEPS[last.step]!.id}. Let's do that one again.`])
}

/** A tour of one page, or all of them, with keys. Works during setup and after. */
function tourReply(ask: NonNullable<ReturnType<typeof readTourAsk>>, elsewhere = false): SetupReply {
  const st = S()
  const back = st.status === "active" && !elsewhere ? ["", `Back to setup when you're ready: ${STEPS[st.step]!.ask(st.profile).split("\n")[0]}`] : []
  if (ask.all || !ask.tour) {
    const tours = toursFor(st.profile)
    return {
      text: ["Brain2's pages, most useful to you first:", ...tours.map((t) => `• ${t.title}: ${t.what}`), "", "Tap one to go there, or say \"tour\" and its name.", ...back].join("\n"),
      route: route("tour"),
      go: tourKeys(tours),
    }
  }
  return { text: [tourText(ask.tour, st.profile), ...back].join("\n"), route: route(`tour ${ask.tour.names[0]}`), go: [{ page: ask.tour.page, label: `Open ${ask.tour.title} ⇱` }] }
}

/** True while setup holds the chat. */
export function setupActive(): boolean {
  return S().status === "active"
}

/**
 * One line of BIM chat. Null when setup is not running and the line neither starts it nor asks for a tour.
 * Never throws: a failure says so and keeps the step.
 */
export function trySetup(text: string, now: Date, chatId?: string): SetupReply | null {
  const said = text.trim()
  if (!said) return null
  const st = S()
  const intent = readIntent(said)
  // The walk lives in one chat (`SetupState.chatId`). In any other chat it owns nothing: a line there is answered as
  // usual, unless it starts or resumes setup, which moves the walk to that chat.
  const elsewhere = st.chatId !== chatId
  const here = <T,>(reply: T): T => {
    S().set({ chatId })
    return reply
  }

  // The test run (`trial.ts`): its phrase starts it on this account; keep or take back ends it.
  if (isTrialPhrase(said)) return here(startTrial(now))
  const ended = elsewhere ? null : tryTrialEnd(said)
  if (ended) return ended

  if (isSetupStart(said)) {
    if (/restart|start over/i.test(said)) return here(startSetup(now, { restart: true }))
    if (st.status === "paused" && !st.startedAt) return here(startSetup(now))
    if (st.status === "paused" || (st.status === "active" && st.startedAt)) return here(resume(st.status === "paused" || elsewhere ? "Welcome back. Picking up where we stopped." : `We're on step ${progress(st.step)}.`))
    return here(startSetup(now))
  }
  const resumeWords = said.replace(/[.!]+$/, "")
  if (st.status === "paused" && /^(resume|resume setup|continue setup|keep going|back to setup)$/i.test(resumeWords)) return here(resume("Welcome back. Picking up where we stopped."))
  // A walk left open in another chat comes here only when named ("keep going" alone is too common).
  if (st.status === "active" && elsewhere && /^(resume setup|continue setup|back to setup)$/i.test(resumeWords)) return here(resume("Welcome back. Picking up where we stopped."))

  // The first-run offer: a yes starts setup; anything else steps it aside and is answered as usual.
  if (st.status === "offered" && !elsewhere) {
    if (intent === "yes" && !holdsTask(said) || /^(let'?s go|let'?s do it|let'?s start|start|begin|sure,? let'?s go|ok let'?s go|yes please)$/i.test(said.replace(/[.!]+$/, ""))) return startSetup(now, { pitched: true })
    st.set({ status: "paused" })
    if (intent === "skip" || intent === "pause") return { text: "No problem. Say \"setup\" whenever you want it, or \"tour\" to see the pages.", route: route("not now") }
  }

  const tour = readTourAsk(said)
  if (tour) {
    const reply = tourReply(tour, elsewhere)
    return tour.go && tour.tour ? { ...reply, text: `Taking you to ${tour.tour.title}.\n\n${reply.text}`, goNow: tour.tour.page } : reply
  }
  if (st.status !== "active" || elsewhere) return null

  try {
    const step = STEPS[st.step] ?? STEPS[0]!
    switch (intent) {
      case "pause":
        st.set({ status: "paused" })
        return { text: `Paused at step ${progress(st.step)}. Everything you added is saved. Say "resume setup" any time.`, route: route("pause"), choices: [{ label: "resume setup", text: "resume setup" }] }
      case "stop":
        st.set({ status: "done", awaiting: "answer", openId: undefined, finishedAt: now.getTime() })
        return trialEndAsk({ text: "Setup stopped. What you added stays. Say \"setup\" to start again, or \"tour\" to see the pages.", route: route("stop") })
      case "where":
        return { ...askStep(st.step, [`Step ${progress(st.step)}.`]) }
      case "undo":
        return undoLast()
      case "back": {
        const open = st.openId ? st.proposals[st.openId] : undefined
        if (st.awaiting === "confirm" && open?.status === "open" && step.kind !== "focus") {
          st.putProposal({ ...open, status: "skipped" })
          return askStep(st.step, ["Dropped that card. Try this one again."])
        }
        if (st.step === 0) return askStep(0, ["This is the first question."])
        return askStep(st.step - 1, ["Back one. What you added there stays; say \"undo\" to take it back."])
      }
      case "finish":
        return finishTour([], [])
    }

    // A line holding a task is not an answer, except at a To Do or list step: it runs as usual and the walk waits.
    // A keyboard mash is never an answer: the step is asked again (`holdsTask`, `isGibberish`, Patch 3).
    const takesTasks = step.kind === "rows" && (step.row?.kind === "todo" || step.row?.kind === "list-item")
    if (!intent && !takesTasks && holdsTask(said)) return null
    if (!intent && isGibberish(said)) return { ...askStep(st.step, ["I didn't catch that."]), status: "needs_clarify" }

    if (st.awaiting === "confirm") {
      if (intent === "yes") return confirmCard(now)
      if (intent === "skip") return skipStep(step.kind === "focus" ? "Fine. I'll show you everything." : "Skipped.")
      if (step.kind === "focus") {
        const focus = parseFocus(said)
        if (!focus.length) return { text: "Tick what fits on the card and press Continue, or name a few (\"habits and goals\").", route: route(`focus ${progress(st.step)}`), status: "needs_clarify", ...(st.openId ? { onboardId: st.openId } : {}) }
        const p = st.openId ? st.proposals[st.openId] : undefined
        if (p) st.putProposal({ ...p, rows: focusRows(focus), status: "added" })
        st.set({ profile: { ...st.profile, focus } })
        record(st.step, [], p?.id)
        return advance([focusPitch(S().profile)])
      }
      const more = rowsFor(step, said)
      if (!more.length) return { text: "I didn't find anything to add in that. Press Add, say \"skip\", or type more.", route: route(`${step.id} ${progress(st.step)}`), status: "needs_clarify" }
      return proposeRows(step, more, true)
    }

    switch (step.kind) {
      case "name":
        return answerName(said, intent)
      case "about":
        if (intent === "skip") return skipStep("Fine. You can tell me about yourself any time (\"about me: …\").")
        return answerAbout(said)
      case "coach":
        return answerCoach(said, intent)
      case "rows": {
        if (intent === "skip") return skipStep()
        if (intent === "yes") return { text: "Tell me the things themselves, separated by commas. Or say \"skip\".", route: route(`${step.id} ${progress(st.step)}`), status: "needs_clarify", choices: stepChoices(step) }
        const rows = rowsFor(step, said)
        if (!rows.length) return { text: "I couldn't find anything to add in that. Separate them with commas, or say \"skip\".", route: route(`${step.id} ${progress(st.step)}`), status: "needs_clarify", choices: stepChoices(step) }
        return proposeRows(step, rows)
      }
      case "tour":
        return finishTour([], [])
      default:
        return askStep(st.step)
    }
  } catch (error) {
    return { text: `Something went wrong in setup: ${error instanceof Error ? error.message : String(error)}. Nothing was lost; say "where am i" to see the step.`, route: route("error") }
  }
}

/** The first BIM line on a brand-new chat, when setup has never run: the pitch and an offer. Null otherwise. */
export function firstRunIntro(_now: Date, chatId?: string): SetupReply | null {
  if (S().status !== "new") return null
  S().set({ status: "offered", chatId })
  return {
    text: offerText(),
    route: route("welcome"),
    choices: [
      { label: "let's go", text: "let's go" },
      { label: "tour the app", text: "tour" },
      { label: "not now", text: "not now" },
    ],
  }
}
