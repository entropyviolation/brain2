/**
 * lib/onboard-bimby/script.ts — The setup walk: every step BIM asks, and the tours of the pages
 *
 * Pure data and copy. Each step says what it asks, how an answer becomes card rows, and which page the result lives
 * on. Copy is tailored in code from the profile (name, what Brain2 is for), never by a model, so it reads the same
 * every time and never invents a feature. When a page changes what it does, change its tour here too.
 */
import type { BimGo, BimPageId } from "@/lib/bim-go"
import { FOCUS, type FocusId, type GoalHorizon, type HabitFreq } from "./parse"
import type { RowKind, SetupProfile, TodoWhen } from "./store"

export type StepKind = "name" | "focus" | "about" | "rows" | "coach" | "tour"

export interface StepDef {
  id: string
  kind: StepKind
  /** For "rows": what each item becomes, and its default horizon, frequency or day. */
  row?: { kind: RowKind; when?: GoalHorizon | HabitFreq | TodoWhen; list?: string }
  /** The question, tailored. */
  ask: (p: SetupProfile) => string
  /** Example answers, shown as tap keys; tapping one fills nothing, it answers. Kept short. */
  examples?: string[]
  /** The page this step fills, shown as a key after Add. */
  page?: BimPageId
  /** Said after Add, before the next question: where it went and how to use it there. */
  after?: (p: SetupProfile) => string
}

const has = (p: SetupProfile, f: FocusId) => p.focus.includes(f)
const name = (p: SetupProfile) => (p.name ? `, ${p.name}` : "")

const PITCH = [
  "Hi. I'm BIM, the brain inside Brain2.",
  "",
  "Brain2 is one place for your whole life: habits, To Dos, goals, plans, people, notes, time and money. Everything is one kind of thing, an item, so a habit can feed a goal, a To Do can sit on your calendar, and your days turn into data you can actually see. You talk to me like you would text a friend, and I file it in the right place.",
]

/** Opening words: what Brain2 is, before the first question. */
export function introText(existingName?: string, opts: { pitched?: boolean } = {}): string {
  return [
    // Right after the first-run offer the pitch is on screen already; say it once.
    ...(opts.pitched ? [] : [...PITCH, ""]),
    "Let's set it up around you. I'll ask about who you are, what you want, your ideal day, week, month and season, and what you have to do. After each answer I show a card of what I'd add. Nothing is saved until you press Add. Say \"skip\", \"back\", \"undo\" or \"pause setup\" any time. It takes about ten minutes.",
    "",
    existingName ? `I have you down as ${existingName}. Is that what I should call you? Say yes, or type the name you'd like.` : "First: what should I call you?",
  ].join("\n")
}

/** The first-run welcome on a brand-new chat: the pitch and an offer. Nothing starts until they say so. */
export function offerText(): string {
  return [
    ...PITCH,
    "",
    "Want me to set it up around you? I'll ask about you, your goals, your ideal day, week, month and season, and what you have to do, then show you where everything lives. About ten minutes, and nothing is saved until you press Add.",
    "",
    "Say \"let's go\", or just start typing to use me as you like. \"setup\" brings this back any time.",
  ].join("\n")
}

const FOCUS_LINE: Record<FocusId, string> = {
  habits: "Habits: your routines as a grid you tick, with streaks, grades and points.",
  todo: "To Do: today, this week and this month, with steps, estimates and a Just Start key for stuck moments.",
  goals: "Goals: your values as Objectives and measurable goals under them, so small things count toward big ones.",
  tracking: "Tracking: where your time actually went, painted on a time grid and logged from chat.",
  people: "People: who matters, when you last saw them, who you owe a text.",
  notes: "Docs and Lists: notes, writing and every list you keep in your head.",
  projects: "Operations: a small tool for each project, with its work, ideas and progress.",
  health: "Health: food, meds, sleep and workouts logged by just telling me.",
  money: "Money: what you spent and who owes you, said in plain words.",
  data: "Data: charts and stats over everything above, so patterns show.",
}

/** After the focus pick: the pitch, tailored to what they chose. */
export function focusPitch(p: SetupProfile): string {
  const picked = p.focus.length ? p.focus : (FOCUS.map((f) => f.id) as FocusId[])
  const lines = picked.slice(0, 5).map((f) => `• ${FOCUS_LINE[f]}`)
  const why =
    has(p, "todo") && has(p, "habits")
      ? "You want the days to run themselves and the work to get done. The trick in Brain2 is that both live in one place: your habits shape the day, and your To Dos fill it."
      : has(p, "goals")
        ? "You care about where you're going. Brain2 ties every habit and To Do back to a goal, so you can see a small day add up."
        : has(p, "tracking") || has(p, "data")
          ? "You want to see your life clearly. Everything you tell me becomes data, and the Data tab turns it into patterns you can prove."
          : "Everything you tell me lands somewhere useful, and you can see it all in one place."
  return [`Good${name(p)}. Here's what Brain2 will do for you first:`, ...lines, "", why].join("\n")
}

export const STEPS: StepDef[] = [
  { id: "name", kind: "name", ask: () => "What should I call you?" },
  {
    id: "focus",
    kind: "focus",
    ask: (p) =>
      `Nice to meet you${name(p)}. What do you most want Brain2 for? Check everything that fits on the card and press Continue, or type it ("habits, goals and my time").`,
  },
  {
    id: "about",
    kind: "about",
    ask: () =>
      "Tell me about yourself, in a few sentences: what you do, where you live, who you live with, what a normal day looks like right now, and what feels hard. I keep it so every answer I give later fits your life.",
    page: undefined,
  },
  {
    id: "values",
    kind: "rows",
    row: { kind: "objective" },
    ask: (p) =>
      `What do you value most${name(p)}? A few words each, separated by commas: things like health, creativity, family, freedom, learning. These become your Objectives, the all-time directions every goal serves.`,
    examples: ["health, creativity, family", "freedom, learning, honesty"],
    page: "goals",
    after: () => "They are on Home → Goals → Objectives. Each one can be prioritized for a week, month or season, and actions that serve it earn more points while it is.",
  },
  {
    id: "beliefs",
    kind: "rows",
    row: { kind: "belief" },
    ask: () =>
      "What do you believe about yourself, or about how life works, that drives you? Things like \"small steps compound\" or \"I do my best work at night\". One per line, a comma, or numbered (1. 2. 3.). Skip if nothing comes to mind.",
    after: () => "I'll keep these in mind when I coach you. \"What do you know about me?\" lists everything I keep, and \"forget …\" drops one.",
  },
  {
    id: "goals",
    kind: "rows",
    row: { kind: "goal", when: "year" },
    ask: (p) =>
      [
        has(p, "goals") ? "This is the big one for you. What are your goals?" : "What are your goals, big and small?",
        "Label them by when, like this:",
        "this year: run a half marathon, launch my shop",
        "this month: finish the portfolio",
        "someday: live in Tokyo",
        "Anything with no label counts as this year. You can change each one on the card.",
      ].join("\n"),
    page: "goals",
    after: () => "They're on Home → Goals, each under the Objective it serves. Tick progress there, or tell me (\"finished the portfolio\").",
  },
  {
    id: "habits-day",
    kind: "rows",
    row: { kind: "habit", when: "daily" },
    ask: (p) =>
      [
        has(p, "habits") ? `Now your ideal day${name(p)}, the heart of it.` : "Now your ideal day.",
        "If a day went right, what would you do every single day? Wake time, meds, water, movement, reading, skincare, a walk, no phone in bed. A number makes it a goal habit (\"read 10 pages\", \"drink 8 glasses of water\").",
      ].join(" "),
    examples: ["make bed, take meds, read 10 pages, walk 20 min"],
    page: "habits",
    after: (p) =>
      `Your daily habits are on Home → Habits → Daily. Tick a cell when it's done, or just tell me: "did skincare, stretched, drank water". ${has(p, "data") ? "Every tick feeds your grades and the Data tab." : "Your day gets a grade from them."}`,
  },
  {
    id: "habits-week",
    kind: "rows",
    row: { kind: "habit", when: "weekly" },
    ask: () => "Your ideal week: what should happen at least once a week? Calls, a deep clean, the gym 3x, laundry, a date night, a weekly review.",
    examples: ["gym 3x, call mom, laundry, weekly review"],
    page: "habits-weekly",
    after: () => "Weekly habits are on Habits → Week. A count like \"gym 3x\" fills as the week goes.",
  },
  {
    id: "habits-month",
    kind: "rows",
    row: { kind: "habit", when: "monthly" },
    ask: () => "Your ideal month: what should happen once a month? Pay bills, a haircut, budgeting, a day trip, backing up photos.",
    page: "habits-monthly",
  },
  {
    id: "habits-season",
    kind: "rows",
    row: { kind: "habit", when: "quarterly" },
    ask: () => "And each season (every three months): a big clean, a doctor or dentist visit, a trip, rereading your goals?",
    page: "habits-season",
    after: () => "Monthly and season habits live in their own tabs on Habits, so the slow rhythms don't get lost behind the daily ones.",
  },
  {
    id: "todo-today",
    kind: "rows",
    row: { kind: "todo", when: "today" },
    ask: (p) =>
      `Now what you actually have to do. What's on your plate today${name(p)}? Everything, big or small, separated by commas.`,
    page: "todo",
    after: (p) =>
      `They're on Home → To Do. Open one for steps and an estimate. ${has(p, "todo") ? "When you're stuck, press Start on a task and I pick the smallest step for you." : "Check them off there, or tell me \"done with the laundry\"."}`,
  },
  {
    id: "todo-tomorrow",
    kind: "rows",
    row: { kind: "todo", when: "tomorrow" },
    ask: () => "Tomorrow?",
    page: "todo",
  },
  {
    id: "todo-week",
    kind: "rows",
    row: { kind: "todo", when: "week" },
    ask: () => "This week, not tied to a day yet?",
    page: "todo-week",
  },
  {
    id: "todo-month",
    kind: "rows",
    row: { kind: "todo", when: "month" },
    ask: () => "And this month?",
    page: "todo-month",
    after: () => "The week and month lists are on To Do's Week and Month keys. The Scheduler sorts them down into days when you're ready.",
  },
  {
    id: "lists",
    kind: "rows",
    row: { kind: "list-item", list: "Someday" },
    ask: (p) =>
      [
        has(p, "notes") ? "You keep a lot in your head. Let's get it out." : "What lists do you keep in your head?",
        "Books to read, gift ideas, groceries, places to go, things to buy. Give each list a name and a colon:",
        "Books to read: Piranesi, Dune",
        "Groceries: eggs, oat milk",
      ].join("\n"),
    page: "lists",
    after: () => "Your lists are on the Lists tab. Add to one any time by telling me \"books to read: Circe\".",
  },
  {
    id: "people",
    kind: "rows",
    row: { kind: "person" },
    ask: (p) =>
      `${has(p, "people") ? "People matter most to you, so tell me about them." : "Who are the important people in your life?"} One per line or comma, with who they are to you: "Marilyn - best friend, Carl - partner, Mom".`,
    after: () => "I'll know who you mean. Try \"the last time I saw Marilyn was July 5th\" or \"when did I last see Marilyn?\" later.",
  },
  {
    id: "coach",
    kind: "coach",
    ask: () =>
      "Last question. Do you want a morning brief (today's plan and one next step) and an evening check-in, texted to you on Telegram? Say the times, like \"8am and 10pm\", or \"no\".",
    examples: ["yes, 9am and 9:30pm", "morning only", "no texts"],
  },
  { id: "tour", kind: "tour", ask: () => "" },
]

export const TOTAL_ASKED = STEPS.length - 1

/** The keys a step's question carries in the compose well. */
export function stepChoices(step: StepDef): { label: string; text: string }[] {
  // A tap answers. Only the coach step's examples are real answers; elsewhere a tapped example would file the
  // example as your habits, so examples stay in the question's words.
  const out = step.kind === "coach" ? (step.examples ?? []).map((e) => ({ label: e, text: e })) : []
  if (step.kind !== "name") out.push({ label: "skip", text: "skip" })
  if (step.kind !== "name" && step.kind !== "focus") out.push({ label: "back", text: "back" })
  out.push({ label: "pause setup", text: "pause setup" })
  return out
}

/** A step as said in a sentence ("Took back 3 things from your daily habits"). */
export const STEP_NAME: Record<string, string> = {
  name: "your name",
  focus: "what Brain2 is for",
  about: "about you",
  values: "your values",
  beliefs: "your beliefs",
  goals: "your goals",
  "habits-day": "your daily habits",
  "habits-week": "your weekly habits",
  "habits-month": "your monthly habits",
  "habits-season": "your season habits",
  "todo-today": "today's To Do",
  "todo-tomorrow": "tomorrow's To Do",
  "todo-week": "this week's To Do",
  "todo-month": "this month's To Do",
  lists: "your lists",
  people: "your people",
  coach: "coach texts",
}

/** What a card's step is called, for its head. */
export const ROW_HEAD: Record<RowKind, string> = {
  focus: "WHAT BRAIN2 IS FOR",
  objective: "VALUES → OBJECTIVES",
  belief: "BELIEFS → WHAT BIM KNOWS",
  goal: "GOALS",
  habit: "HABITS",
  todo: "TO DO",
  "list-item": "LISTS",
  person: "PEOPLE → WHAT BIM KNOWS",
}

export const WHEN_OPTIONS: Partial<Record<RowKind, { value: string; label: string }[]>> = {
  goal: [
    { value: "week", label: "this week" },
    { value: "month", label: "this month" },
    { value: "quarter", label: "this season" },
    { value: "year", label: "this year" },
    { value: "life", label: "someday" },
  ],
  habit: [
    { value: "daily", label: "daily" },
    { value: "weekly", label: "weekly" },
    { value: "monthly", label: "monthly" },
    { value: "quarterly", label: "season" },
  ],
  todo: [
    { value: "today", label: "today" },
    { value: "tomorrow", label: "tomorrow" },
    { value: "week", label: "this week" },
    { value: "month", label: "this month" },
  ],
}

// ---------------------------------------------------------------------------------------------------------------
// Tours: one per page, tailored. "tour habits", "how do I use lists?", "take me to goals" and the last setup step.

export interface TourDef {
  page: BimPageId
  /** Words that name the page in "tour …" / "how do I use …". */
  names: string[]
  title: string
  what: string
  how: string[]
  /** What to say to BIM to fill it. */
  say: string
  focus: FocusId[]
}

export const TOURS: TourDef[] = [
  {
    page: "habits",
    names: ["habits", "habit", "habit tracker", "routines"],
    title: "Habits",
    what: "Your routines as a grid: daily, weekly, monthly and season tabs. Each habit is a yes/no or a number to reach.",
    how: [
      "Tick a cell when it's done; a goal habit takes a number.",
      "The far right shows your grade for the day or week; streaks show as marks.",
      "Open a habit to pause it, change its goal, or link it to Tracking so it fills itself.",
    ],
    say: "\"did skincare, stretched, drank water\" or \"habit: read 12\"",
    focus: ["habits", "health"],
  },
  {
    page: "todo",
    names: ["to do", "todo", "to-do", "todos", "tasks", "to do list"],
    title: "To Do",
    what: "What you have to do, by day, week and month, ranked so the important things rise.",
    how: [
      "Click a task to open its drawer: steps, an estimate, needs (what must come first).",
      "Start opens Just Start, which picks the smallest ready step and times it.",
      "Unfinished tasks push to the next day and remember how many times they moved.",
    ],
    say: "\"todo today: call the dentist\" or \"don't forget to cancel instacart\"",
    focus: ["todo", "projects"],
  },
  {
    page: "plan",
    names: ["plan", "calendar", "planner", "schedule my day"],
    title: "Plan",
    what: "Your calendar of intentions: events, planned blocks and written plans for a day, week, month or season.",
    how: [
      "Drag a To Do or a habit onto the day to plan when you'll do it.",
      "Click an empty slot to add an event.",
      "Season view shows the whole quarter at once.",
    ],
    say: "\"Carl comes home on Nov 18th\" or \"help me plan the rest of my day\"",
    focus: ["todo", "projects"],
  },
  {
    page: "goals",
    names: ["goals", "goal", "objectives", "values"],
    title: "Goals",
    what: "Objectives are your all-time directions; Goals are measurable steps that serve them.",
    how: [
      "Prioritize an Objective for this week or month to multiply its points.",
      "Tick or type progress on a goal; it fills its bar.",
      "Write a short review at the end of a period.",
    ],
    say: "\"my main goal this year is …\" or \"am I on track with my goals?\"",
    focus: ["goals"],
  },
  {
    page: "tracking",
    names: ["tracking", "track", "time grid", "time tracking", "activity log"],
    title: "Tracking",
    what: "Where your time actually went: a time grid you paint, plus logs of food, mood, meds and more.",
    how: [
      "Drag on the grid to paint a block with a pen (an activity).",
      "The now-clock keeps what you're doing running until you stop it.",
      "Each day gets a written summary you can read back later.",
    ],
    say: "\"walking since 4:46\", \"done with shower\" or \"log: called mom\"",
    focus: ["tracking", "data", "health"],
  },
  {
    page: "lists",
    names: ["lists", "list", "folders", "files"],
    title: "Lists",
    what: "The file manager of your brain: folders, lists and items. Every row is an item the rest of Brain2 can open.",
    how: [
      "Open a list to see its items as icons, a list or a spreadsheet.",
      "Drag items between lists; one item can be on many lists.",
      "People I Know, Inbox and your Tracking logs are lists too.",
    ],
    say: "\"books to read: Circe\" or \"groc oat milk eggs\"",
    focus: ["notes", "people", "projects"],
  },
  {
    page: "docs",
    names: ["docs", "doc", "documents", "notes", "writing"],
    title: "Docs",
    what: "A full writing editor for notes, journals and long thoughts, with day and week logs I build for you.",
    how: ["Make a doc from the menu; it saves as you type.", "Select text to send it to me or link it to an item.", "Log Docs holds your Day Logs."],
    say: "\"day log\" to build today's log, or select text and Add to BIM chat",
    focus: ["notes", "tracking"],
  },
  {
    page: "scheduler",
    names: ["scheduler", "scheduling", "funnel"],
    title: "Scheduler",
    what: "A funnel that sorts To Dos from Always → Year → Month → Week → Day.",
    how: ["Drag a task down a level when it's time to commit to it.", "Gantt and graph views show what depends on what."],
    say: "\"what should I do now?\"",
    focus: ["todo", "projects"],
  },
  {
    page: "operations",
    names: ["operations", "operation", "projects", "project"],
    title: "Operations",
    what: "A small graphic tool for any project: a trip, a job, cleaning the house. Its work, ideas, data and progress in one view.",
    how: ["Make an operation and add its parts.", "Link To Dos and notes to it.", "Its progress shows as you finish parts."],
    say: "\"have to do before leaving for New York:\" then one thing per line",
    focus: ["projects"],
  },
  {
    page: "modules",
    names: ["modules", "module", "workspaces", "widgets"],
    title: "Modules",
    what: "Build your own mini-apps from your lists: spreadsheets, agendas, rollups and widgets.",
    how: ["Make a workspace and add views bound to a list.", "Countdown and other widgets live here."],
    say: "\"create a countdown widget to when Carl comes home\"",
    focus: ["data", "projects"],
  },
  {
    page: "inventory",
    names: ["inventory", "bookshelf", "shopping", "pharmacy"],
    title: "Inventory",
    what: "Your things: a bookshelf, shopping lists, a pharmacy that counts pills down as you take them.",
    how: ["Switch scenes at the top.", "A bottle in Pharmacy tells you the days left."],
    say: "\"groc eggs\" or \"took my meds\"",
    focus: ["health", "money"],
  },
  {
    page: "data",
    names: ["data", "analytics", "stats", "charts"],
    title: "Data",
    what: "Analysis over everything: habit grades, time spent, points, and every source you've brought in.",
    how: ["Pick a view on the left.", "Click a number to see the rows behind it."],
    say: "\"how many hours of computer work this week?\"",
    focus: ["data", "tracking", "money"],
  },
  {
    page: "agents",
    names: ["agents", "bimbies", "bimby", "agent"],
    title: "Agents",
    what: "Every BIMBY, the small single-job helpers I hand things to: Tracking, Habits, Lists, Plan, Food, Money and more.",
    how: ["Pick one to see what it does and its pipeline.", "Open its lab to try it on your own words."],
    say: "\"send this to tracking bimby: …\"",
    focus: ["data"],
  },
]

/** One page's tour, tailored: why it matters to them, how to use it, what to say. */
export function tourText(t: TourDef, p: SetupProfile, counts?: string): string {
  const mine = t.focus.some((f) => p.focus.includes(f))
  const lead = mine ? `${t.title} is one of yours${name(p)}.` : `${t.title}.`
  return [lead, t.what, "", ...t.how.map((h) => `• ${h}`), "", `Tell me: ${t.say}.`, ...(counts ? ["", counts] : [])].join("\n")
}

/** Pages in the order that matters to this person: their focus first, the rest after. */
export function toursFor(p: SetupProfile): TourDef[] {
  const score = (t: TourDef) => {
    const i = t.focus.map((f) => p.focus.indexOf(f)).filter((n) => n >= 0)
    return i.length ? Math.min(...i) : 99
  }
  return [...TOURS].sort((a, b) => score(a) - score(b) || TOURS.indexOf(a) - TOURS.indexOf(b))
}

/** "tour habits", "how do I use lists?", "take me to goals", "show me the to do page" → the tour. "tour" alone → all. */
export function readTourAsk(text: string): { tour: TourDef | null; all: boolean; go: boolean } | null {
  const s = text.toLowerCase().replace(/[’']/g, "'").replace(/[?!.]+$/, "").replace(/\s+/g, " ").trim()
  if (/^(give me a tour|tour|app tour|tour the app|tour brain ?2|show me around|show me the app|what can brain ?2 do|what pages are there|what's in brain ?2|walk me through the app)$/.test(s)) return { tour: null, all: true, go: false }
  // "what's the plan?" and "show me my habits" keep their old meaning; only "… page" / "… tab" makes them a tour.
  const m =
    /^(?:tour|tour of|give me a tour of|show me how to use|how do i use|how does|explain|teach me)\s+(?:the\s+|my\s+)?(.+?)(?:\s+(?:page|tab|room|work))?$/.exec(s) ??
    /^(?:what is|what's|what does)\s+(?:the\s+)?(.+?)\s+(?:page|tab|room)(?:\s+do| for)?$/.exec(s)
  const g = m ? null : /^(?:take me to|go to|bring me to|navigate to|open)\s+(?:the\s+|my\s+)?(.+?)(?:\s+(?:page|tab|room))?$/.exec(s) ?? /^show me\s+(?:the\s+|my\s+)?(.+?)\s+(?:page|tab|room)$/.exec(s)
  const hit = m ?? g
  if (!hit) return null
  const target = (hit[1] ?? "").trim()
  const tour = TOURS.find((t) => t.names.includes(target)) ?? null
  if (!tour) return null
  // "open" alone is a nav only for a page name said whole ("open goals"), never "open the countdown".
  return { tour, all: false, go: !!g }
}

/** Keys for a list of tours. */
export function tourKeys(tours: TourDef[]): BimGo[] {
  return tours.map((t) => ({ page: t.page, label: `${t.title} ⇱` }))
}
