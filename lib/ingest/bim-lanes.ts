/**
 * lib/ingest/bim-lanes.ts — BIM chat's lanes, as a list
 *
 * A line typed in BIM chat is offered to each lane in this order. The first lane that answers takes it; the
 * last lane (`ladder`) always does. The order and the guards are data here, so a new BIMBY in chat is one row
 * plus its body in `bim-chat.ts`, and the same table is what the Agents desk and a Trace show.
 *
 * Pure: no stores, no models. `bim-chat.ts` binds a body to every id (the compiler refuses a missing one) and
 * says what each guard means right now. Each lane tried is one event on the turn's Trace (`lib/agents/trace.ts`).
 */

import type { TraceRecorder } from "@/lib/agents/trace"

/**
 * Why a lane is kept out of a turn. Read at the moment the lane comes up, not at the start of the turn: an
 * earlier lane may have closed the question it guards on.
 * - `tell-open`: BIM asked about a told fact and waits for the answer.
 * - `question-open`: the executor holds a ritual or a clarify question for this chat. A photo waiting on journal / outfit / log / inbox only counts when the line is that answer.
 * - `verb`: the line starts with one of BIM's own commands (`log:`, `groc`), which the executor owns.
 */
export type LaneGuard = "tell-open" | "question-open" | "verb"

export interface LaneDef<Id extends string = string> {
  id: Id
  /** The Blueprint that does the work, when one is registered (`lib/agents/registry.ts`). */
  agent?: string
  /** What the lane does, in one sentence. */
  does: string
  /** Whether the lane may ask a model. `code` lanes work with LLM off. */
  cost: "code" | "local-model"
  skipWhen?: readonly LaneGuard[]
}

const OPEN = ["tell-open", "question-open"] as const
const OWNED = ["question-open", "verb"] as const
const PLAIN = ["tell-open", "question-open", "verb"] as const

/** The lanes, in the order a line meets them. The reason for each place is beside it. */
export const CHAT_LANES = [
  // First: "hi" alone is an empty hello, said often. It was the habit board's alias, then a logged line; now it is neither.
  { id: "hello", cost: "code", skipWhen: ["question-open"], does: "A line that is only a hello (“hi”, “hey bim”) gets a hello back, and nothing is filed." },
  // Right after: "rename this conversation "grocery and cooking"" was logged as a line.
  { id: "rename", cost: "code", does: "“Rename this conversation “grocery and cooking”” names the chat it was said in, as if you had renamed it in the list." },
  // Right after rename, before list-actions: "add a groc button" and "remove the habits button" change the quick keys
  // under BIM chat's box. A line that names a list ("add an owned button to books") is not read here.
  { id: "quick-keys", cost: "code", does: "“Add a groc button”, “add a button for gm” or “remove the habits button” changes the quick keys under the message box, on the Mac and the iPhone alike." },
  { id: "handoff", cost: "code", does: "“Send this to tracking bimby: …” hands the words, unread, to that BIMBY's own chat." },
  // Right after handoff and before every shape lane: "delete all existing habits" must never be logged or read as a
  // To Do, and the "yes" that answers its "are you sure?" must reach the Habits BIMBY, not ask-back or the ladder.
  { id: "habit-purge", agent: "habit-helper", cost: "code", does: "“Delete all existing habits”, “delete all built-in habits” or “delete all habits I have never completed” goes to the Habits BIMBY, which lists them and asks “are you sure?”; the next line, “yes, delete them” or “no”, goes back to it, and only a yes deletes the habits with every cell they hold." },
  // Right after habit-purge: an open reframe owns its next plain line ("skip", "gravity", a goal sentence), which
  // every shape lane below would read as a log line, a fact or a plan. A line that starts with a verb goes on, so a
  // tapped "to do today: …" route still files.
  { id: "reframe", agent: "reframe-bimby", cost: "code", does: "“Reframe: get the perfect garage” asks three things, one at a time: the real goal, design or gravity, then two other routes (or the part you can still change). Each route is a tap to put it on today's To Do. “reframes” lists the kept ones." },
  // Right after: the GRAPH tab's "Tell BIM about Lynn: …" names its item, so no shape lane may read the words as a dump, a plan or a fact.
  { id: "graph-tell", cost: "local-model", does: "“Tell BIM about Lynn Margulis: …” (the GRAPH tab's Tell key, one node or several) becomes a card of changes to that item: the words as a note, facts, an address as a Location, relations to other people, days you saw them, To Dos or project parts, considerations, and a group list." },
  // Second: the line under "Paste the command" is kept word for word, so no lane may read it as a log line or a question.
  { id: "commands", agent: "commands-bimby", cost: "code", does: "“Remember this command to …” keeps a shell command (pasted with it, or as the next line); “what's the command to …?” says it back." },
  // Before notes: on 2026-12-06 "how much time have i spent on <an operation>?" was answered from an old note about
  // it, and "for <an operation> i need to … and everything else is done" was asked back. A question about an
  // operation's time or status, or an update that leads with its name, is the Operations BIMBY's, in code.
  { id: "head-list", cost: "code", does: "“Apps to launch: Lighthouse Film, Moth Parade Site, Brain2 (private beta)” puts one To Do per thing (“Launch Lighthouse Film”), on the operation of that name when you have one, and offers to make operations for the rest; “make sure all of those have operations” (or the key) makes them, one undo step. “Goal: launch all apps before my flight home for Christmas” finds that day on your flights, calendar and To Dos, sets it as the due date of each of those to-dos, and puts them on your list of things to do before it (made when you have none)." },
  { id: "ops-ask", cost: "code", does: "“How much time have I spent on the Lighthouse Film?” adds up that operation's time as the Operations board does (its own clock and logs, pens named for it with their variants and child pens, and items clocked on those pens) and says each source and the days. “Where am I with Lighthouse Film?” says its stage, progress, what is still open, its last status and its time. “For the Lighthouse Film I need to redo the titles, add a dedication and submit, everything else is done” puts each on its To do, checks off every other open to-do and phase, and keeps the line on its Notes, as one undo step. “When did I last work on Brain2?” says the last day with time on it and its sittings; then “for how long?” and “what did I get done?” answer for that day, and what you tell it next is kept on its Notes for that day. “To do next for Lighthouse Film (doing rn): titles, score, export” puts the steps on its To do in that order and starts a work sitting on it; then “finished the titles, doing the score rn” ticks the titles and puts the score on the sitting's Now list." },
  // Before notes and ops: a dump that asks for a hub must become a card, not a kept note and not an immediate create.
  // "create a project called …" is not this lane (it has no "for" dump, and the ops lane still owns "called").
  { id: "ops-setup", cost: "code", does: "“Flesh out an operation for gifts for Ada Lovelace …” hears the dump and shows one card, before → after: the pack, the panels, the status, the to-dos. Nothing is written until you accept the card or say “yes set it up”, and that write is one undo step. “Add a demos panel that takes audio”, “rename deadlines to Ship dates” and “turn off phases” retune the spec the same way. A status paragraph only updates the brief." },
  // Before notes: a long snapshot is a pasted page, and the Notes lane would keep it word for word. This lead
  // asks for the operation's own notes, status, log, and time blocks.
  { id: "ops-snapshot", cost: "code", does: "“Use the following to update notes, info, status, the activity log, and add timeblocks and notes for Lighthouse Film:” plus a day snapshot sets the status to the takeaway, the pinned info to the state of the work, a note for the snapshot and one for each stamped sitting, a log row for each span, and estimated Activity blocks on its pen for minutes the grid does not already hold. One undo step." },
  // Before notes: "which of these would I most enjoy?" plus a long recommendation is a question about a list, and
  // the Notes lane would keep the paste word for word. Adding the things is the handoff lane, earlier.
  { id: "which-of", cost: "code", does: "“Based on my reading list, which of these would I most enjoy?” ranks the pasted lines against that list: how many of its own titles and makers each note names. The same question right after the paste, without repeating it, uses that paste. It works for any list, not only books. Nothing is written." },
  // Right after commands: a pasted page (an answer copied from another chat, "remember this: …") is kept word for word,
  // so no shape lane may read its lines as plans, logs, a fan-out or a question. "Attach that to Brain2" must reach it
  // before list-add. A question right after it leans on that note. Cold questions are the `notes-ask` lane, later.
  { id: "notes", agent: "notes-bimby", cost: "local-model", does: "A pasted page, or “remember this:” and a paste, is kept word for word as a doc in Docs → BIM NOTES; nothing is logged or tracked from it. “Attach that to Brain2” puts it on that item's Notes and links the doc. “What notes have I kept?” lists them; “forget the note about …” stops answering from one. A question right after it is answered from it. “That's not Brain2, that's the Lighthouse Film” right after such an answer is kept on the note (it never answers a Brain2 question again, and goes on that operation), and the question is asked again of Operations." },
  // Right after notes, before recap-reply and the shape lanes: on 2026-12-05 "create a project under <an operation> in
  // operations called … and add all this to it" was Logged, "goal: … then … then …" went to Inbox whole (recap-reply
  // reads "then … then" as a told day), and "<operation name>: write in that story" went to Inbox. Only an explicit
  // create, a prefix that is an operation's whole name, or a goal right after an operation was named comes here.
  { id: "ops", cost: "code", does: "“Create a project under Studio Work called Lighthouse Film and add all this to it” makes that operation (or uses the one you have by that name), files it under that operation or category, and puts the notes kept in this chat in the last hour on its Notes. “<operation name>: write the pilot” puts a To do on that operation. “Goal: … then … then …” right after lays it out on the operation as phases with steps, a statement kept as a note, and the line word for word on its Notes. “Create 2 new operations, 1 for A and 1 for B. A status is finished designing and coding, launching now, B status mostly works but needs a redesign before launch” makes both (spelled as your items spell them), each with its stage, its phases in order with the done ones checked, and its status on its Notes. One undo step each." },
  // Right after: only the line after a bare Spotify link ("favorite of the week"), which every later lane would read as a log line or a question.
  // Before recap-reply, list-about, list-show, kitchen and list-add: on 2026-12-01 "remove the owned button" was read as
  // a recap correction, and "add an add to christmas list button to …" names two lists and says add. Only lines that
  // say "button" and are about a list come here; "need a new button for my coat" goes on.
  { id: "list-actions", cost: "code", does: "“Add a mark owned button to books i want to own”, “give this list an add to Christmas list button until Christmas”, “add a push button to that to do list that pushes the item to tomorrow”, “rename the owned button to Got it”, “remove the christmas button”, “what buttons does this list have?” keep buttons on a list for its selected items; the list card shows them under the rows (Done is always there), a To Do push lives on every day's list, and a seasonal one hides after its last day." },
  { id: "song", cost: "code", does: "The line after a Spotify link (“been listening to this a lot this week”, “favorite of the month”) puts that song on the week's or month's Songs." },
  // Right after song (a Spotify link stays a song) and before every shape lane: a link sent after a Stream card is about
  // that card ("<target link> this is the product"), not a new row on Links.
  { id: "link-back", cost: "code", skipWhen: OPEN, does: "A link sent after a Stream card (“<shop link> this is the product”) goes onto that card: each waiting filing that shares its words gets the page title and the link, so the note filed says what the thing is." },
  // Before ask-back and every shape lane: while the Social BIMBY asks for a number or goes over texts with you, "go", "skip" and a note are its.
  { id: "social-follow", agent: "social-bimby", cost: "code", does: "After a Social card: answers to the numbered asks (“1 951… @handle 2 a and b”), then going over each person's texts and DMs with you, your notes kept on a card." },
  // Before ask-back and the day plan's answers: the line under "Where do you live?" is home, not an answer to them.
  { id: "web-home", cost: "code", does: "The line under BIM's “where do you live?”, or “I live in …”, is kept as home, and the held web question is run." },
  { id: "ask-back", cost: "code", does: "The line answers a question BIM asked (a check-in, or a fact it could not find) and is filed as that." },
  // Right after ask-back: the line under a review question is its answer ("yes", "not now", or your words), which
  // thread-ask, self-ask and every shape lane would otherwise read as a question or a log line.
  { id: "review", cost: "code", skipWhen: ["question-open"], does: "“Review questions” (or the nudge's key) asks the Reviewer BIMBY's waiting questions one at a time, each with its tap keys, Not now and Stop. The line after a question answers it: a key, or your words; a yes writes a told claim, a no retires the hunch. Once a day a plain reply says how many are waiting." },
  // Right after review: a worded Reviewer answer runs through the lanes after this one, and a long "told" line
  // files further than a log line. Code only, one undo step each.
  { id: "told", cost: "code", does: "“I've mostly been working on Lighthouse Film this whole time with short asides on Moth Parade” logs a work block on that operation from the last known start (earlier chat or a sitting) until now, unless a live sitting already covers it. “Launch Lighthouse Film, Moth Parade Site and Brain2 before New York” sets each matching operation's launch deadline to that flight or trip's departure day, and asks once when nothing matches. “When I flew to New York in November … got to the airport at 11pm, met up with Ada Lovelace. Lessons: be more communicative, book flights in advance” becomes one card: the story on that day's Day Log, a note on each person named, and each lesson as a reminder." },
  // After told, ahead of record-summary ("what do you know about X" would be a model summary of one record),
  // self-ask, place-visit, stats and nutrients, and every lane that would log the question or hand it to the Ask flow.
  // Counted in code from the person's dose logs and the items linked to their Medication item (`lib/medication-bimby/`).
  { id: "medication", cost: "code", skipWhen: OPEN, does: "“How many times have I taken <a medication> this week?”, “when was the last time I took it?”, “what time did I take it today?” and “what do you know about it?” are answered in code from your dose logs and the notes, told claims, review answers and reviewer patterns linked to that Medication item, with the rows as evidence. The medication is any one you have an item for; every logged dose makes or joins one. Nothing is filed." },
  // Right after ask-back, ahead of self-ask, today, recap-reply, list-show and fact: on 2026-12-13 "what all do i need
  // to do for <a band>?" got the open recap's To Do for one day, "what is <the band>?" one list named for it, and
  // "who is <a boyfriend>?" a coffee note from chat. A named group or a person in People I Know is the Threads BIMBY's.
  // Before thread-ask's "everything you know" dump and item-show: "Summarize Ada Lovelace from the graph" was a link list, then an opened card (2026-12-16).
  { id: "record-summary", cost: "local-model", does: "“Summarize Ada Lovelace”, “summarize Ada Lovelace from the graph”, or “tell me everything you know about Life 3.0” distills that one record from its page, notes, links, beliefs, and every other record and chat line that names it. The next statement proposes edits to it." },
  { id: "thread-ask", cost: "code", does: "“What is Moth Parade?”, “what all do I need to do for Moth Parade right now?”, “who's in Moth Parade?”, “who plays drums in Moth Parade?”, “what projects do I have with Moth Parade?” and “who is Ada?” are answered in code from every room: the group and who is in it with the part each plays (read from people's pages and member-of links), your relation to each, the operations named for it now and past with stage, to-dos and last note, its lists, and loose to-dos that say its name. “Ada plays bass in Moth Parade” or “Ada left Moth Parade” goes on Ada's page, dated; “keep Moth Parade as a band” makes the Group item with a member-of link from each member. One undo step each." },
  // Ahead of `today` and every shape lane: "what have I been putting off" was read as resistance, "what are my most
  // important to dos" as a question needing the model, and "when am I going home for Christmas" was logged (2026-12-13).
  { id: "self-ask", cost: "code", skipWhen: ["question-open"], does: "“What are my most important to dos?”, “what have I been putting off?”, “what am I forgetting?” and “when am I going home for Christmas?” are answered in code from To Do (marks, deadlines, urgency, pushes), open loops read from what you said, and the calendar, each line with its reason; “what am I like?” or “what does my self-sheet say about Ada?” reads the nightly self-sheet, each sentence with the claims behind it; a “when” with nothing found asks once and files the answer as a Plan event." },
  // Right after self-ask, ahead of every shape lane: "I don't drink coffee anymore" would be logged as a line, and
  // "stop tracking my drinking" read as a command. It answers only when the line touches a claim (off limits always).
  { id: "self-correct", cost: "code", skipWhen: ["question-open"], does: "“I don't drink coffee anymore”, “stop assuming I like hoodies”, “I only drink coffee on weekends”, “stop tracking my drinking” are read in code as changed, wrong, scoped or off limits; when the words touch a self-claim, one card shows each claim and what stands on it, before → after. Accept writes it as one undo step and keeps your words as a told claim; off limits stops readers placing claims on that topic." },
  // After ask-back (a check-in BIM asked is more specific); ahead of every shape lane, so the answer to a Today question ("1 and 3", "until 11pm") is not read as a log line, and ahead of `tell`, which read "what is overall the plan for today" as an event.
  { id: "today", cost: "code", does: "“What is the plan for today?” is answered from To Do, the plan card, the calendar, what you said matters, the date and the moon; then a few questions about the day, one at a time, in any words; “make the plan” lays the answers out as a day plan card. A before/owed question (“what do I have to do before X gets home”, “who do I need to text back?”) is left to its own lane." },
  // Right after today, ahead of every model lane: "what's happening monday?" was answered by the Ask from an older
  // note with a dinner that was never planned, while the Plan event said an hour before was right there (2026-12-05).
  { id: "day-ask", cost: "code", does: "“What's happening Monday?”, “whats on friday”, “anything planned for tomorrow?” is answered from that day's Plan events, its To Dos and the To Dos due before it, in code; a day with none says so." },
  // Before every shape lane: while a recap is open, "E12 was 3 to 5" or "I didn't do skincare" corrects that day,
  // and the dump, grammar and habit lanes would file it as a new line about today. No guard: it owns its own thread.
  { id: "recap-reply", cost: "local-model", does: "While a recap is open (3 hours from the last exchange), a correction to it (“E12 was 3 to 5”, “remove E4”, “I didn't do skincare”, “T2 was done at 4”, “I also went to the gym 6 to 7”) becomes a card of checked changes to those rows, habits and To Dos; what code cannot place is asked back with tap answers, and the rest is kept on that day's Day Log. A told day (“then… after the meeting… in the morning…”) is taken even with no recap open (yesterday, unless a day is named) and split in code: the meeting when a pen exists, food and a dose as Intake (Ibuprofen with no number is proposed as 2 and asked), a prescription pickup as Inventory +30 (asked when the count was not said), a present want on today, and each other beat on that day's Day Log. A beat with no clock is looked up in that day's tracking and asked. A question about the open day (“how much did I sleep and when”, “where all did I go and when”, “how much screen time”, “what did I eat”, “did I do skincare”) is answered from the same rows in code, with their clocks and refs, and never as a fact or a card. It is not logged as a thought, and it is not asked as a plan." },
  // Before recap: "use all available info including location data, logs, chat logs to fill in tracking timeblocks for yesterday" was a rundown ask or a log line.
  { id: "fill-day", agent: "tracking-helper", cost: "code", skipWhen: OWNED, does: "“Use all available info including location data, logs, chat logs to fill in tracking timeblocks for yesterday” proposes Activity blocks for that day's untracked stretches from Screen Time, iPhone location, files, calls, and the person's own timed words, each with notes that cite the sources. Nothing is saved until Accept." },
  // Before self, list-show, texts, web and the Ask: "give me a rundown of ALL the tracking data from yesterday" was logged as a line.
  { id: "recap", cost: "code", does: "“Give me a rundown of all the tracking data from yesterday”, “recap my day”, “what did I do monday?” says the whole day back in sections (outline, sleep, Apple Health, location, activity, company, mood, food, habits, To Dos, plans, calendar, Screen Time, calls and texts, what you said, docs), every row with a ref to correct it by." },
  // Before follow-through and the router: "u can use screentime to determine exactly when i stopped" was routed
  // correct+build and logged whole. Reads only, so no guard.
  { id: "work-span", cost: "code", does: "“The whole time I was on Photoshop and Acrobat yesterday I was working on that” right after BIM closed a to-do paints that day's Screen Time sittings for those apps on the Activity view, with the pen the to-do names (or a new one), each block linked to the to-do and marked estimated, a line on its Notes, and quoted words found in that day's chat as evidence. One undo step." },
  { id: "screen-time", cost: "code", does: "A line that names Screen Time and an app (“i was on photoshop, use screentime to see when i stopped”), or “when did I stop using Photoshop?”, is answered from the Mac Screen Time blocks: each sitting since yesterday noon and when it last ended." },
  // Before every lane that would log the question or search the web for the store: the visit is already in the coordinates.
  { id: "place-visit", cost: "code", does: "“When did I last go to Sprouts?” or “when was the last time I went to the beach?” is answered from iPhone location coordinates: the place is looked up near home (map hits more than 150 km away are dropped) and matched to visit spots. A person's place (“Marie's house”) is read from their page, never the map by name; when it is not there BIM asks for the address, and “Marie's house is 12 Elm St (Marie is Irene's mom)” answers the question that waited and puts the address and the relation on her Graph card (she is added to People I Know when new), and a pen named the place matches too. The reply includes the coordinates. Being home in a beach neighborhood is not a trip to the beach. “When was I last at Target?” counts too, and right after such an answer, “which Target was it? what neighborhood?” is the stop looked up on the map. “Where have I been most this week?” or “top 5 locations” ranks the places by time, each named from its pen or the map." },
  // Right after place-visit, before stats and every lane that would log the question or hand it to a model: "what did
  // I talk about with Ada last Saturday?" is read from what the iPhone heard (`lib/ambient/`). Reads only.
  { id: "heard", cost: "local-model", does: "“What did I talk about with Ada last Saturday?” is answered from what the iPhone heard with Ambient on (speech transcribed on the phone, your voice told apart by its print), matched to the person by a call in iPhone Calls (on the phone), a Company block (in person) or their name said aloud; a model sums up the lines, and the lines sit in the evidence. “What songs did I hear yesterday?” lists the Shazam matches." },
  // Right after place-visit, before every lane that would log the question or hand it to a model: "what time do i
  // shower on average" had no "?" past "what … do i" and was logged (2026-12-03). Counted in code (`lib/stats-bimby/`).
  { id: "stats", cost: "code", skipWhen: OPEN, does: "“What time do I shower on average?”, “how long do my showers usually take?” or “how often do I cook?” is counted from your tracked entries and the lines you told BIM: the usual time of day (a clock-face mean, so 11:50 PM and 12:30 AM average to midnight), the usual length, or times a week, with the window, the count and the rows used. Nothing is filed." },
  // Right after stats, before every lane that would log the question or hand it to the Ask flow, which reads log
  // rows, not plates: "how much sodium have i had in last month" got "I don't know" (2026-12-04). `lib/nutrient-bimby/`.
  { id: "nutrients", cost: "code", skipWhen: OPEN, does: "“How much sodium have I had in the last month?”, “how many calories did I eat yesterday?”, “average protein a day this week” add up that nutrient (any of the Food book's 60) over the Food book plates in the window: the total, the daily average over the days with food logged and against the daily value, the biggest sources, how many days have no food logged, and which entries are estimates. “How many red bulls have I had this month?” counts the plates and intake entries that name it. “How much caffeine today?” and “how much water did I drink this week?” also read drinks logged by name (“2 coffees”, “32 oz water”) from typical servings. “What nutrients am I missing most?” lists the lowest against the daily value, with foods rich in each, and the limits that are over. “Give me a graph of everything I've eaten this week” lists each day's food under calories a day as bars. Nothing is filed." },
  // Right after nutrients, before every lane that would read log rows or ask a model: "what are my daily habits"
  // was answered from log rows in 35.4 s (2026-12-04). The board owns the habits, so code reads it.
  { id: "habits", cost: "code", skipWhen: OPEN, does: "“What are my daily habits?”, “what habits do I have?”, “am I on track today?” list the board's habits, each with today's value against its goal, how many are met, and the longest streak. Nothing is filed." },
  { id: "follow-through", cost: "code", does: "A one-tap follow-through answer, or “day's end”, “findings”, “mine follow-through”." },
  // Before the shape lanes: "start a timer now and let's see how long it takes me" was logged whole; only lines that say timer, stopwatch or "time me" come here.
  { id: "timer", cost: "code", skipWhen: OPEN, does: "“Start a timer now and let's see how long it takes me”, “set a timer for 20 minutes”, “how long has the timer been going?”, “stop the timer” run a timer with a live face in chat; a pen you have goes on the Tracking clock, a countdown texts you when it is up, and Stop logs how long it took." },
  // Before list-about, wants, list-show and kitchen: on 2026-12-07 a question for every merch piece ever thought of for a
  // band got 54 cooking ideas (Kitchen read "thinking about making" as cooking). Reads only, so no guard.
  // Before recall, list-about, wants and list-show: "find and list all of my lists that look like shopping lists, amazon
  // list, thrift lookout lists" asks for the lists themselves, not their items. Only a line about lists (plural, or
  // "which list") that names shopping, wants or needs. Reads only, so no guard.
  { id: "list-find", cost: "code", does: "“Find and list all of my lists that look like shopping lists”, “which of my lists are want or need lists?”, “show me my grocery and thrift lists” find every list of things to get (groceries, a store or online shop, thrift and marketplace lookout, wants and needs) by its name or by what it holds, grouped, each with its open count, as a card with one row per list that opens it in Lists." },
  { id: "recall", cost: "code", does: "“What were all the merch pieces I was ever thinking about making for Moth Parade?”, “list every merch idea” or “what are all my Moth Parade merch ideas?” reads every item, to-do, log, thought, doc, list and line you typed in BIM chat, and gathers each piece you named (hoodies, tote bags, a custom bandana…) by group, with how often and when, the lines around it that name no piece, and a numbered source for each. “What did I write about the kiln controller this week?” or “any other ideas I was going to try for X?” gathers every sentence that names it, with sources. Nothing is filed." },
  // Before every shape lane and the Ask: "what books do I own?" was answered from log rows and never read the list itself.
  // No guard: it only reads, and an old open question let "what books do I own?" fall through to the Ask.
  // Right before list-show, which would read "what kinds of books do I own?" as a plain show. Reads only, so no guard.
  { id: "list-about", cost: "local-model", does: "“What are they about mostly?” right after a list was shown, or “what are the books I own about?”, counts the list's genres, subjects, tags, authors and years (the Lists BIMBY's read) and says in a few plain sentences what it is mostly about, the counts folded under. “Summarize my cooking ideas list” or “summarize this list” sums up any list from its titles: how many, what comes up most, the newest." },
  // Before list-show and kitchen: on 2026-12-01 "what are big expensive things i want?" got 54 cooking ideas (Kitchen recall), and "what do i want on amazon?" would show only the Amazon list. Reads only, so no guard.
  { id: "wants", cost: "local-model", does: "“What are big expensive things I want?”, “what do I want to buy?”, “what cheap stuff do I need?” pool the open items of every wanted, needed, wishlist, shopping and order list (not grocery or cooking), one row per thing, newest first. “What should I look for on Amazon?” or “at Target” narrows to that store (kept for it, then could get there); “for the bathroom” to that room. “Big” or “expensive” is $100 and up, “cheap” under $25: the item’s own price, else the model’s guess (LLM on), else read from the name. Shown as one card." },
  { id: "list-show", cost: "code", does: "“What books do I own?”, “what's on my shopping list”, “to do list for next month”, and a bare “groc” find that list (the live grocery list for groc) and show its items as a scrollable card you can select and open. The box selects; it does not complete. “What are my cooking ideas”, “things i want to cook list” and “what are some things i've been wanting to cook?” are left for the kitchen lane, so one list named Cooking idea or Want to cook does not hide the rest." },
  // Right after list-show, before every shape lane: on 2026-12-06 `add "help Carl with the boxes"` a minute after a list
  // card was logged as a Tracking line. A bare add names no list; the card on screen is the one meant.
  { id: "list-add-shown", cost: "code", skipWhen: OPEN, does: "“add <thing>” (quoted or not) or “put <thing> on it” within 30 minutes of a list card puts it on that list (or that To Do day), one undo step, and shows the list again. A line that names another list, or a button, is left to its own lane." },
  // After list-show ("pull up my shopping list" is a list). Before self, which used to answer "can you pull up the item card for Brain2?" as a capability question.
  { id: "item-show", cost: "code", does: "“Pull up the item card for Brain2”, “the concept of Brain2”, “Brain2 a computer project” finds that item and opens its card; “pull it up” or “open it” reopens the item BIM last named." },
  // Right after item-show, before the Ask: "which of my items has the most attributes?" was answered by a small model from log rows, and "what are its attributes?" lost the item.
  { id: "item-attrs", cost: "code", does: "“Which of my items has the most attributes?” counts every item's filled attributes and names the top ones; “what are its attributes?” right after, or “what attributes does Brain2 have?”, lists that item's fields with their values and the empty ones." },
  // Before list-add, food, stream and the ladder: "add to grocery list: miso, eggs" was four copies of the whole line on
  // a Stream card, "stuff to get at japanese grocery store: …" one item holding six, and "cooking - …" a food plan.
  { id: "kitchen", cost: "code", skipWhen: OPEN, does: "“Add to grocery list: miso, eggs, garlic (bulbs)”, “stuff to get at the japanese grocery store: …”, “get from amazon: …” and “order online: …” file one item per thing on that list, asides kept as notes; a BIM command (“habits”) is never an item; “cooking: confit egg yolks” keeps the idea on your cooking list with your words and any pasted text as its note (on To Do when you say when); “fish order at it's raw: … go tomorrow” makes a To Do to go; “what was I thinking of cooking?”, “cooking ideas”, “what are my cooking ideas”, “things i want to cook list”, “what are some things i've been wanting to cook?”, “what did I want from the japanese store?” and “if I went to the store now, what should I get?” show those lists, every cooking list together and every open idea named. Right after a cooking card, “aren't there more?” shows the cooking lists that card left out, or says those are all; after any other list card it says that card is the whole list. On 2026-12-14 “what are some things ive been wanting to cook?” showed only the list titled Want to cook, and “arent there more?” was asked as a log. In a run of kitchen lines, “carrots over whipped feta” is an idea and “with hot honey and cashews” adds to it; “i want to cook scallops soon”, “cook fries in beef tallow”, “use those beans in the fridge” and “get soda water to make sparkling lemonade” need no header. “What was the corn chowder recipe?” finds where you wrote it down (a soup logged with corn). “How did I make that muffin tin monkey bread a while ago? check my google search history” answers from the Google searches saved under Sources → Browser, and the page opened after, then from recipe cards, lists and logs. The question itself, logged earlier, is not the recipe. A pasted recipe (ingredients and steps) is kept as a recipe card for the dish just asked. “I made it about a week ago” narrows a written recipe." },
  // Before list-add and the ladder. "create a list called …" was labeled BUILD by the code router and logged
  // ("Logged: …", chip BUILD · code). A habit, a widget, a countdown, and "add this to …" stay with the lanes that do them.
  { id: "list-build", cost: "code", skipWhen: ["verb"], does: "“Create a list called X with 10 items (new item type Y), titles A 1 – A 10, and a text attribute called Z” makes that list, that type, those items and that attribute. The same for a list alone, an item type alone, items added to a list you have, and an attribute on a type or a list. One undo step. Saying it again adds only what is missing. A habit, a widget, a countdown, or “add this to …” is left to the lane that already does it." },
  // The Filing BIMBY (2026-12-05): one line fans out into Tracking, Items, Lists and Inbox as one card, with a reply
  // that answers first, a date check, and links back to today's earlier lines (`lib/filing-bimby/`). Before fanout,
  // keep and money: a medicine count was read as money, and "To do: a, b, c" was one to-do (2026-12-04).
  // Ahead of `filing` and `fanout` (2026-12-22): both cut a long message at its plan verbs, and the feelings, people and
  // thoughts in it came out as one log line. It takes only long personal prose, or a brain dump with LLM on. The rules
  // card (`dump`) stays below for a dump no model could read.
  { id: "long-read", cost: "local-model", does: "A long personal message (feelings, thoughts, where you are, people, how your time splits, plans, ideas) is read whole by a model and becomes one card: each thing with the words it rests on, the time split held against Mac activity, and a question for anything not said outright. A bare yes or no under its question answers it." },
  { id: "filing", cost: "code", skipWhen: OPEN, does: "One line is read by every lane at once: Tracking (wake times inferred, medicine, starts, places in order, mood, company), Lists (a “To do:” line split into its to-dos, a must flagged for today, errands, trips), Items (projects, products to try, Brain2 ideas and bugs, joining what you already have) and a reply that answers any question in it and checks the date. It links back to earlier lines today (an errand closed by a later purchase, flights → a trip), keeps it all as one card to accept, and says “day card” at night." },
  // Before every lane that takes a long line whole (dump, food, stream, report, the ladder): a line with two or more
  // kinds of thing in it is read by several readers and each part goes on to its own lane (`bim-fanout.ts`).
  // After kitchen and list-build, whose headers and shapes keep a line whole. Before brain2-idea and list-add: in a
  // Brain2 chat, and with "add cinnamon to grocery list" inside, those took a four-part line whole (2026-12-03).
  // No `verb` guard: "iOS app seems slow … about to make a latte …" reads as the phone screen-time command, and the
  // executor filed it as one. A `word:` header still keeps a line whole (`planFanout`), and each part meets the verbs.
  { id: "fanout", cost: "code", skipWhen: OPEN, does: "A long line with two or more kinds of thing in it (“the iOS app is slow, about to make a latte, I need to add cinnamon to the grocery list, really need to start cleaning”) is read by several readers at once; their claims are merged (duplicates kept once, the more specific reader wins a clause, the Report BIMBY keeps the meals it reads itself) and each part goes to the lane that files it, with every reader's reasons in the fold." },
  // Before brain2-idea, which read "what's the hotkey to pull up bim chat" as an idea (it says “keyboard”) and
  // filed the question as an Inbox item (2026-12-04). A question about the app is answered, never filed.
  { id: "keys", cost: "code", skipWhen: OPEN, does: "“What's the hotkey to open BIM chat?”, “keyboard shortcut for search” and “how do I get to Habits?” are answered from one sheet of the app's own keys. Nothing is filed." },
  // Before shape lanes: a product bug or idea in a chat already about Brain2, not a plain log.
  { id: "brain2-idea", cost: "code", does: "In a Brain2-focused chat, a line about a BIM or phone bug or idea files a deduped Brain2 list item, not a log. A bug or idea line that names the app itself (“must fix on iOS: dictation erases everything”) files in any chat. A sitting or a vision (“working on brain2… the eventual idea is… modules being apps”) is a note on the Brain2 item and operation, and on any other item the line names, never a new Inbox item." },
  // Before room, before, dump, keep and grammar, which read "I need to … add this to to do today list as well as
  // the Carl asked list" as several plans, one To Do, or a new list made from a misremembered name.
  { id: "list-add", cost: "code", skipWhen: OPEN, does: "“… add this to to do today list as well as “Carl asked that i do it” list or whatever it's called” files the thing once: on To Do today (ASAP made required), on the list you have whose name is closest (never a new one), with counted steps (“3 documents”) and your words as a note." },
  // Before the fact and tell shapes, which would read a booking's clocks as facts.
  { id: "flight-file", cost: "code", skipWhen: OPEN, does: "A pasted booking confirmation becomes Flight items and calendar events." },
  // Before before, dump and keep, which read "to do to clean kitchen: …" as one To Do or a brain dump with no plans;
  // and before grammar, which would read "cleared the wooden table" as a log line.
  { id: "room", cost: "code", skipWhen: OPEN, does: "“To do to clean the kitchen: put dishes away, clean oven, …” files each chore in that Tidy room (Lists → Whole house), keeps ideas on Tidy's stuck list, and puts one “Clean the kitchen” on To Do today; “what's left in the kitchen”, “cleaning lists” and “which rooms need sweeping” read the rooms; “kitchen done 1, 3” or “cleared the wooden table” checks chores off." },
  // Before the dump, which would read "what I need to do before Carl gets back: …" as one plan; and before every
  // lane that would log "what do i have to do before carl gets home" when it has no "?".
  { id: "before", cost: "code", skipWhen: OPEN, does: "“What I need to do before Carl gets back: clean the house, shower (45 minutes)” puts each thing on To Do today, required, due by that time when one was said; “what do I have to do before Carl gets home?” and “how many minutes until Carl gets back?” answer with the time left and everything you said today you had to do before it." },
  // Right after `before`, which answers the same question with its to-do list when the clock was said in chat today;
  // before every other lane that reads a question and the Ask: "how many minutes until Marilyn gets
  // back?" was sent 8 times and timed out at 45 s each time; "how many minutes until 3:27?" got a secrets refusal (F6, F7).
  { id: "clock", cost: "code", does: "“How many minutes until 3:27?”, “how long until Sunday 8am?”, “how many days are left in 2026?”, “how many days until Christmas?” and “how many days ago did Marilyn leave for tour?” are counted in code from the clock, a weekday, a holiday, a period, a kept moment or a kept date (`lib/clock-math/`); no model. “What time is it?” and “what day is it?” too." },
  // Right after clock: "how long will the laundry take?" reads the item's own estimate or your usual time on it,
  // not a model's guess. Only a line that names take/last/need for and has a thing after it comes here.
  { id: "duration", cost: "code", does: "“How long will the laundry take?”, “how many minutes will Foxtide rebuild take?” or “how much time do I need to clean the kitchen?” answer from that item's own estimate (or its three-point estimate), else what you usually take on it (`lib/clock-math/duration.ts`). An item with no time says so. Nothing is filed." },
  // After every lane that answers a question from your tracked data (stats, nutrients, lists, items, kitchen, clock, duration);
  // before self, coach, web, fact, tell and the Ask, which would search the web, read log rows or log the question.
  // Only a question a kept note covers well (two topic words, half of them) comes here.
  { id: "notes-ask", agent: "notes-bimby", cost: "local-model", skipWhen: ["question-open"], does: "“What were the options for keeping my mac always on?” finds the kept note that covers the question and answers from its paragraphs (the main chat model, or the best paragraphs with LLM off), with the note and the paragraphs used in the fold." },
  { id: "dump", cost: "code", skipWhen: OPEN, does: "A brain dump (one long message with several plans, or one goal with a clock) becomes a card: new plans as To Dos or Inbox items, plans already on your list as amendments to them, a dose, things on the way, notes to BIM, and the thought patterns it shows; a goal with a clock is one required To Do due then, with the done-when as its note and a break-it-down key; a prefixed requirement said again amends that goal instead of adding a twin; “what are my thought patterns?” counts them." },
  { id: "owed", cost: "code", skipWhen: OPEN, does: "“Who do I need to text back?” lists who is waiting on a text (their last text, how long, their number) and your “text X back” to-dos; “already texted Richard at 3pm” checks those to-dos off with that time." },
  { id: "flight-ask", cost: "code", skipWhen: ["tell-open"], does: "“When am I flying to New York?” is answered from the Flight items." },
  // Before self, which would answer "can you log what I ate: …" as a question about BIM, and before money, day and
  // stream, which would read a list of meals as a spend, a plan or a stream of thought.
  { id: "food", agent: "food-bimby", cost: "local-model", skipWhen: OPEN, does: "A line about food eaten (“had a whole container of ravioli and 2 Red Bulls yesterday”, “log all this food”) is read into meals, each part looked up for nutrition (saved foods, USDA, Open Food Facts, then an estimate), and filed on the Food book with a plate; a homemade dish is saved as a recipe card." },
  // Before self, which would read "can you make my day log?" as a question about BIM, and before day and stream, which
  // would read "day log monday: I was at the gym 9–10" as a plan or a stream of thought.
  { id: "day-log", cost: "local-model", skipWhen: OPEN, does: "“Day log”, “make yesterday's masterlog” builds that day's Day Log doc from every source (Docs → LOG DOCS → DAY LOGS); “day log monday: the call with mom was at 3” keeps the correction word for word and rebuilds. “Week log”, “last week's week log” builds the Week Log from the seven Day Logs (Docs → LOG DOCS → WEEK LOGS); “week log: Tuesday I was sick all day” keeps it word for word and rebuilds the week." },
  // Before keep, web and the router: "can you answer questions that need a web search?" is about BIM, not a search or an Ask.
  { id: "self", cost: "code", skipWhen: OPEN, does: "“Can you …?”, “are you able to …?” or “what can you do?” about BIM itself is answered from a fixed sheet of what each lane does; “do I have a demo item with all the attributes?” opens the Attribute Demo item." },
  // Before keep, which leaves a timed "remind me to …" alone, and before the fact lane, which would keep "remember that I …" as a plain fact.
  { id: "remind", agent: "coach-bimby", cost: "code", skipWhen: OPEN, does: "“Remind me at 5pm to call mom”, “… tomorrow at 9”, “… in 20 minutes”, “… every day at 8am” makes a Reminder that texts you on Telegram when it is due." },
  { id: "coach", agent: "coach-bimby", cost: "local-model", skipWhen: OPEN, does: "Memory of you (“about me: …”, “my goals are …”, “what do you know about me?”, “forget …”), the Telegram brief and check-in switches, and coaching (“what should I do now?”, “coach me”, “morning brief”)." },
  // Before every lane that would read the same words as a plan, a fact or a log line: these two take only their own exact shapes.
  { id: "keep", cost: "local-model", skipWhen: OPEN, does: "“Don't forget to cancel Instacart” becomes a To Do, and “to do later X to do later Y” one To Do each (spelling mended by a model when LLM is on); “<fact>, remind me if <situation>” is kept and said back only in that situation. `add “…”` and “ask Ada for X” are To Dos too." },
  // Before money and the router: "mark that I regretted …" is a log line, not a regret over a purchase or a correction.
  { id: "mark", cost: "code", skipWhen: PLAIN, does: "“Mark that …” / “note that …” logs what follows, without the laugh or the lead, and “that text” names whose text it was." },
  { id: "money", agent: "finance-bimby", cost: "local-model", skipWhen: PLAIN, does: "A line about money (spent, owes, paid back, a discount, regret over a purchase, who owes me) goes to the Financial BIMBY, which files it and says what your history shows." },
  { id: "day", agent: "plan-bimby", cost: "local-model", skipWhen: OPEN, does: "A list of the rest of the day becomes an editable plan card; while it is live, a line that changes it is taken here." },
  // After the flight lanes, so a pasted booking is still filed as a flight.
  { id: "stream", cost: "local-model", skipWhen: OPEN, does: "A stream of thought (timed lines, “add to inbox:”, a pasted link) becomes a card of filings." },
  // Before social, texts, fact, tell and the ladder: "Carl Jung, my boyfriend who I met on June 6th 2021 …"
  // was logged whole and read as "dating ever, 1 h". Only a known person and a page-worthy read take it.
  { id: "person-tell", cost: "local-model", skipWhen: OPEN, does: "A plain statement about someone you know (“Carl, my boyfriend who I met on June 6th 2021 … he is the lead singer of Foxtide”, “there is only one Carl”) becomes the GRAPH tab's card for that person: relation, date met, facts, address, contact, and a merge of their twin items." },
  // Before texts, fact and tell, which would read "dmd her yesterday" or "on Friday" as a question or a fact.
  { id: "social", agent: "social-bimby", cost: "code", skipWhen: OPEN, does: "A line about a person (a new friend, a DM, a hang-out you want, a birthday) becomes a plan card: the person, their Instagram, a note, a reminder and a plan-log entry." },
  { id: "texts", cost: "local-model", skipWhen: OPEN, does: "A question about someone's texts is read from the texts themselves. A bare “check my texts” says who is waiting on a reply, in code." },
  // Before fact and tell, which would answer “what time does X close?” from your own data or a kept fact.
  { id: "web", cost: "local-model", skipWhen: OPEN, does: "A question about the outside world (opening hours, “find out”, “near my house”) is searched on the web through the Mac hub and answered from the pages, with the sources in the fold." },
  // Before the tell shapes, which would answer “when does X?” from events.
  { id: "fact", cost: "code", skipWhen: ["tell-open"], does: "A fact told in passing is kept; a question about a kept fact is answered from it." },
  { id: "tell", cost: "code", does: "Facts, questions and widget commands in plain words, and the answer to an open tell question." },
  { id: "wire", cost: "code", skipWhen: OWNED, does: "A request to wire a module to a habit becomes a checked plan card." },
  // After every lane with a shape of its own, before the report: a list of habits done is not a status report.
  { id: "habit-auto", agent: "habit-helper", cost: "local-model", skipWhen: OPEN, does: "A plain line that reads as daily habits done (“did skincare, stretched, drank water”), or that says to update the daily habit (“unfollowed 54 people (update daily habit)”), is handed to the Habits BIMBY, which proposes the cells. The number next to the habit is the amount; an earlier count in the same sentence is not." },
  // Right before report: "started my period yesterday" and its "also bleeding today" are one card, and a bare
  // "bleeding" is asked, not sent to the router's "should I log that?" (2026-12-13).
  { id: "cycle", cost: "code", skipWhen: OWNED, does: "A plain cycle line (“started my period yesterday”, “spotting a bit today”) becomes a card with a Cycle calendar mark on the day said; “also bleeding today” within 15 minutes joins that card. A bare “bleeding” asks Period or Something else. Nothing is marked until you accept." },
  { id: "report", cost: "code", skipWhen: OWNED, does: "A status report becomes a plan card, one block per change." },
  { id: "resistance-outcome", agent: "overcome-bimby", cost: "local-model", does: "The answer to an Overcome push: did it start, and why not." },
  { id: "resistance", agent: "overcome-bimby", cost: "local-model", skipWhen: ["question-open"], does: "“I can't start X” is logged as resistance and gets one push." },
  // Before grammar and the ladder. A line that is only a to-do stays for grammar. A line that also carries a claim, past days, a countdown, or a meal is taken whole.
  { id: "yield", cost: "code", skipWhen: OPEN, does: "A line that carries more than one fact (“need to take kelp, been taking it other days, and it works”, “need to enroll … ($99/year)”, “need to book flights”, “an hour out from a reset I’m using as an excuse to keep working”, “all I’ve eaten today is coffee provided by Ada”) files each one: a to-do (today, or later when it is a future expense and no day was said), a price on that to-do when one was said and the Expenses list when you have one, an imminent intention, an idea note, past habit days with the message on the square, a kept moment, who expects what, how strong the pull is, what is happening now with a Screen Time block to add, and an intake whose note says it was the only thing consumed." },
  // Just before the router, after every lane with a shape of its own: the day-stream shapes are read in code, at no model's cost.
  // Right before grammar and the ladder: "why", "wait", "nothing", "pull it up" answer BIM's last turn. Each was logged,
  // some after a climb to the 14B (2026-12-04 review). Only a closed set of words (`short-reply.ts`); "coffee" goes on.
  { id: "short", cost: "code", skipWhen: OPEN, does: "A word or two said back to BIM (“why”, “wait”, “nothing”, “ok”, “pull it up”, “thanks”) answers its last turn in code: never filed, never a model. “Why” points to the Trace under the last reply." },
  { id: "grammar", cost: "code", skipWhen: PLAIN, does: "Day-stream shapes in plain words (“need to …”, “took another advil”, “starting dishes”, “done with shower”, “iso …”) become To Dos, intakes, activity starts and stops, and wants; a part that reads as none is logged." },
  // Last: it always answers. With LLM on the router goes first (ask, chat); everything else is the executor's ladder.
  { id: "ladder", cost: "local-model", does: "The router (LLM on) and then the Telegram bot's executor: commands run, lines are filed." },
] as const satisfies readonly LaneDef[]

export type ChatLaneId = (typeof CHAT_LANES)[number]["id"]

/** A lane's body: the reply when the lane takes the line, null to leave it for the next lane. */
export type LaneBody<Ctx, Line> = (ctx: Ctx) => Promise<Line | null> | Line | null

export interface LaneHit<Id extends string, Line> {
  lane: Id
  line: Line
}

/**
 * Offers `ctx` to each lane in order and returns the first reply. A lane whose guard holds is skipped. Each
 * lane leaves one `decision` event on `rec`: `skip` with the guard, `pass`, or `ok` with `note(line)`. A lane
 * that throws leaves an `error` event and the next lane is offered the line (2026-12-05: a throw used to end the
 * whole turn as `Error: …`). The catch-all (`ladder`) is the exception: its throw is the line's one outcome, the
 * run stops, and `catchAll.error` is set. A caller must not run that body again. An aborted `signal` stops the
 * run before the next lane, and its reason is thrown.
 */
export async function runLanes<Id extends string, Ctx, Line>(
  lanes: readonly LaneDef<Id>[],
  bodies: Record<Id, LaneBody<Ctx, Line>>,
  ctx: Ctx,
  opts: {
    is: (guard: LaneGuard) => boolean
    rec?: TraceRecorder
    note?: (line: Line) => string | undefined
    onLane?: (lane: Id) => void
    /** Lanes kept out of this line. A replay filter, or the learned gate when its flag is on and the kind is sure. Skipped with note `gate`. */
    allow?: (lane: Id) => boolean
    /** The turn's time limit (`TurnCancelled`): once aborted, no further lane runs and a lane's throw is not swallowed. */
    signal?: AbortSignal
    /**
     * Set when the catch-all body throws. That throw already ran the body, so it is the outcome.
     * Callers that would invoke the ladder again must check this first.
     */
    catchAll?: { error?: unknown }
    /** Runs each body inside it: BIM chat names the lane on every write the body makes (graph integrity G1). */
    wrap?: <T>(lane: Id, run: () => T) => T
  },
): Promise<LaneHit<Id, Line> | null> {
  const { rec } = opts
  for (const lane of lanes) {
    opts.signal?.throwIfAborted()
    const agent = lane.agent ? { agent: lane.agent } : {}
    if (opts.allow && !opts.allow(lane.id)) {
      rec?.add({ kind: "decision", actor: lane.id, status: "skip", note: "gate", ...agent })
      continue
    }
    const guard = lane.skipWhen?.find(opts.is)
    if (guard) {
      rec?.add({ kind: "decision", actor: lane.id, status: "skip", note: guard, ...agent })
      continue
    }
    const t0 = rec?.clock()
    opts.onLane?.(lane.id)
    let line: Line | null
    try {
      line = await (opts.wrap ? opts.wrap(lane.id, () => bodies[lane.id](ctx)) : bodies[lane.id](ctx))
    } catch (error) {
      if (opts.signal?.aborted) throw opts.signal.reason
      rec?.add({ kind: "error", actor: lane.id, status: "error", t0, note: error instanceof Error ? error.message : String(error), ...agent })
      // The catch-all already ran. Offering another lane, or letting the caller invoke this body again, is a second outcome.
      if (lane.id === "ladder") {
        if (opts.catchAll) opts.catchAll.error = error
        return null
      }
      continue
    }
    if (line === null) {
      rec?.add({ kind: "decision", actor: lane.id, status: "pass", t0, ...agent })
      continue
    }
    const note = opts.note?.(line)
    rec?.add({ kind: "decision", actor: lane.id, status: "ok", t0, ...(note ? { note } : {}), ...agent })
    return { lane: lane.id, line }
  }
  return null
}
