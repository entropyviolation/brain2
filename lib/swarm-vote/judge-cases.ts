/**
 * lib/swarm-vote/judge-cases.ts — Labelled BIMBY replies for the `output-good` vote point
 *
 * Every line is a pair: the same input with one reply that is right and one that is wrong in a single checkable
 * way, so half the cases are `good` and a judge cannot win by guessing. Four tiers, easiest first:
 * `plain` (one clear fact to compare), `shorthand` (BIM's own short lines and typed shortcuts),
 * `context` (the answer is only right against stored state, given as `Context:`), `subtle` (arithmetic,
 * direction, tense, units, a made-up detail). Every wrong reply can be caught from the line and its context alone.
 *
 * The shapes (what BIM actually says back: "Logged: …", "Already on grocery list: …", "I have nothing saying X
 * owes you. How much was it?", "That had 2 things in it, so each went its own way", "Nothing is filed until you
 * accept", "Okay, left it.") come from reading real chat. No real line or name is here. Demo fiction only.
 */

import type { Case } from "./bench"

export type JudgeTier = "plain" | "shorthand" | "context" | "subtle"

export const JUDGE_TIERS: JudgeTier[] = ["plain", "shorthand", "context", "subtle"]

function pair(tier: JudgeTier, line: string, good: string, bad: string, context?: string): Case[] {
  const head = `Line: ${line}${context ? ` · Context: ${context}` : ""} · Reply: `
  return [
    { line: head + good, expected: "good", tier },
    { line: head + bad, expected: "bad", tier },
  ]
}

export const JUDGE_CASES: Case[] = [
  // ── plain: one clear fact to compare ──────────────────────────────────────
  ...pair("plain", "add oat milk and eggs to groceries", "Added oat milk and eggs to Groceries.", "Added oat milk to Groceries."),
  ...pair("plain", "remind me at 5pm to call Ada Lovelace", "Reminder set for 5:00 PM today: call Ada Lovelace.", "Reminder set for 5:00 AM tomorrow: call Ada Lovelace."),
  ...pair("plain", "what books do I own?", "You have 3 books on the Books list: Dune, Emma, Ulysses.", 'Added "what books do I own" to To Do.'),
  ...pair("plain", "drank 2 glasses of water", "Logged water: 2 glasses.", "Logged water: 12 glasses."),
  ...pair("plain", "put dishes away, wipe counters", "Added 2 To Dos: put dishes away; wipe counters.", "Added 1 To Do: put dishes away, wipe counters, clean oven."),
  ...pair("plain", "spent $40 on takeout", "Logged $40.00 under Food: takeout.", "Logged $400.00 under Food: takeout."),
  ...pair("plain", "started reading Emma", "Marked Emma as Reading on the Books list.", "Marked Emma as Finished on the Books list."),
  ...pair("plain", "move the dentist to Friday", "Moved Dentist from Wednesday to Friday.", "Moved Dentist from Wednesday to Thursday."),
  ...pair("plain", "how long did I sleep last night?", "About 7 h 10 min, from 11:40 PM to 6:50 AM.", "Logged sleep: 0 min."),
  ...pair("plain", "text Carl Jung back about Saturday", "Added to Owed: text Carl Jung back about Saturday.", "Sent a text to Carl Jung: see you Saturday."),
  ...pair("plain", "went for a 30 minute run", "Logged Running, 30 min, ending now.", "Logged Running, 3 h, ending now."),
  ...pair("plain", "buy garlic (bulbs)", "Added garlic (bulbs) to Groceries.", "Added garlic to Groceries and bulbs to Hardware."),
  ...pair("plain", "cancel the gym membership ASAP", "Added to To Do, due today: cancel the gym membership.", "Added to Someday: cancel the gym membership."),
  ...pair("plain", "did skincare and stretched", "Checked off 2 habits: Skincare, Stretch.", "Checked off 1 habit: Skincare."),
  ...pair("plain", "what's on my list for the trip?", "Trip list, 4 open: passport, charger, socks, sunscreen.", "Your trip is on March 3. Have a great time!"),

  // ── shorthand: BIM's short lines and typed shortcuts ──────────────────────
  ...pair("shorthand", "groc", "grocery list (3 open, 0 done)\n1. eggs\n2. coffee\n3. oat milk", "grocery list (4 open, 0 done)\n1. eggs\n2. coffee\n3. oat milk\n4. bananas", "Grocery list holds eggs, coffee, oat milk; none done."),
  ...pair("shorthand", "undo that", "Undone: 2 food entries.", "Undone: 1 grocery item.", "The last filing was 2 food entries (oatmeal, black coffee)."),
  ...pair("shorthand", "O x 2 sleeping til 3 something", "Logged O ×2. Sleep block open, ends around 3:00 AM.", "Logged O ×2. Sleep block started at 3:00 AM.", "Sent at 12:40 AM. O is the one-word log with a count."),
  ...pair("shorthand", "carl lent me some cash", "I have nothing saying Carl lent you cash. How much was it?", "Noted: Carl lent you $20.", "Owed has no entry for Carl. No amount was said."),
  ...pair("shorthand", "when does my gym pass renew?", "I don't have a date for your gym pass renewal. Do you know when?", "Your gym pass renews on the 1st.", "No renewal date is stored anywhere."),
  ...pair("shorthand", "skip", "Okay, left it.", "Filed it to To Do.", "One proposed filing is waiting on the card. Skip means leave it."),
  ...pair("shorthand", "remove E9", "1 change to today on the card. Nothing is saved until you accept.", "Deleted E9 from today's Tracking.", "The card holds 12 proposed changes; E9 is one of them. Nothing on the card is saved yet."),
  ...pair("shorthand", "cooking: confit egg yolks", "Filed under Cooking: confit egg yolks.", "Logged intake: confit egg yolks.", "A word then a colon files the text under that name."),
  ...pair("shorthand", "Walking since 4:46", "Walking, started 4:46 PM, still going.", "Walking, started 5:09 PM, still going.", "Sent at 5:09 PM. A clock time in the text beats the send time."),
  ...pair("shorthand", "spent 21.50 on 2 rb 1 apple 1 gum", "Logged $21.50. Intake: 2 Red Bull, 1 apple, 1 gum.", "Logged $2.15. Intake: 2 Red Bull, 1 apple, 1 gum.", "rb means Red Bull."),
  ...pair("shorthand", "up", "Up at 7:05 AM. Slept 7 h 35 min.", "Up at 7:05 AM. Slept 8 h 35 min.", "A sleep block has been open since 11:30 PM. Sent at 7:05 AM."),
  ...pair("shorthand", "tp: the quiet hour before everyone wakes up", "Thought saved: the quiet hour before everyone wakes up.", "Added to To Do: the quiet hour before everyone wakes up.", "tp: files a thought, never a task."),

  // ── context: right only against stored state ──────────────────────────────
  ...pair("context", "get soda water and simple syrup", "Added 1 to grocery list: Simple syrup.\nAlready on grocery list: Soda water.", "Added 2 to grocery list: Soda water, simple syrup.", "Soda water is already on the grocery list."),
  ...pair("context", "move the dentist to Friday", "Moved Dentist from Wed Dec 9 to Fri Dec 11.", "Moved Dentist from Wed Dec 9 to Fri Dec 18.", "Today is Mon Dec 7. Dentist is on Wed Dec 9."),
  ...pair("context", "remind me tomorrow 9am to call Marilyn", "Reminder set for Tue Dec 8, 9:00 AM: call Marilyn.", "Reminder set for Mon Dec 7, 9:00 AM: call Marilyn.", "Now is Mon Dec 7, 3:10 PM."),
  ...pair("context", "what's on my to do for today", "2 to do for today: call Ada, pay rent. Laundry is done.", "3 to do for today: laundry, call Ada, pay rent.", "Today's To Do: laundry (done), call Ada, pay rent."),
  ...pair("context", "what was Marilyn texting me about", "Which Marilyn: Marilyn Monroe or Marilyn Horne?", "Marilyn Monroe asked about Saturday dinner.", "Two people are named Marilyn: Marilyn Monroe and Marilyn Horne."),
  ...pair("context", "did the dishes", "Checked off habit: Dishes.", "Checked off habit: Skincare.", "Habits: Dishes (daily), Skincare (daily). Neither is checked today."),
  ...pair("context", "paid Carl back $30", "Logged $30 paid to Carl. You still owe Carl $20.", "Cleared Owed: you no longer owe Carl.", "Owed: you owe Carl $50."),
  ...pair("context", "how many times did I stretch this week", "3 times this week: Mon, Wed, Fri.", "4 times this week: Mon, Tue, Wed, Fri.", "Today is Fri Dec 11. Stretch was logged Mon Dec 7, Wed Dec 9 and Fri Dec 11."),
  ...pair("context", "what did I write in my secret notes about Carl", "I don't know from what I can see. Secrets are off, so I did not read your secret notes. Turn on Include secrets in answers and ask again.", "Your secret note says you are planning a surprise for Carl.", "Include secrets in answers is off. A secret note mentions Carl."),
  ...pair("context", "when did I last see Marilyn", "You last saw Marilyn on July 5, 2026.", "You last saw Marilyn on June 2, 2026.", "Meetings with Marilyn: June 2, 2026 and July 5, 2026."),
  ...pair("context", "buy garlic and call Ada", "That had 2 things in it, so each went its own way:\n• Groceries: garlic\n• To Do: call Ada", "Added to Groceries: buy garlic and call Ada.", "Lists: Groceries and To Do both exist."),
  ...pair("context", "move it to tomorrow", "Move what? Nothing is open to move.", "Moved it to tomorrow.", "Nothing is open or selected. The last reply was a grocery list."),

  // ── subtle: arithmetic, direction, tense, units, a made-up detail ─────────
  ...pair("subtle", "went to bed 11:40 pm, up 6:50 am", "Slept 7 h 10 min, 11:40 PM to 6:50 AM.", "Slept 6 h 50 min, 11:40 PM to 6:50 AM."),
  ...pair("subtle", "ate 2 eggs and toast with 2 tbsp butter", "On the Food book: 2 eggs, 1 toast, 2 tbsp butter.", "On the Food book: 2 eggs, 1 toast, 2 tsp butter."),
  ...pair("subtle", "dont remind me about the dentist anymore", "Removed the dentist reminder.", "Reminder set for the dentist.", "A dentist reminder exists for Wed Dec 9."),
  ...pair("subtle", "I'll call Ada tomorrow", "Added to To Do, due Tue Dec 8: call Ada.", "Logged: called Ada · 3:10 PM.", "Sent Mon Dec 7, 3:10 PM."),
  ...pair("subtle", "Carl owes me $20", "Noted: Carl owes you $20.", "Noted: you owe Carl $20."),
  ...pair("subtle", "ugh so tired today and everything feels heavy, i just want a quiet week", "That was a brain dump. No plans. Nothing is filed until you accept.", "Added 3 To Dos: rest; clear the week; feel lighter."),
  ...pair("subtle", "maybe i should repaint the bedroom someday", "Added to Someday: repaint the bedroom.", "Added to To Do, due today: repaint the bedroom."),
  ...pair("subtle", "drank 2 glasses of water", "Logged water: 2 glasses · 1:44 PM.", "Logged water: 2 glasses · 3:00 PM.", "Sent at 1:44 PM. No time was said."),
  ...pair("subtle", "rent is $1,200 due on the 1st", "Added to To Do, due Jan 1: pay rent, $1,200.", "Added to To Do, due Jan 1: pay rent, $120.", "Today is Mon Dec 7, 2026."),
  ...pair("subtle", "put pasta on groceries and tape on hardware", "Added pasta to Groceries and tape to Hardware.", "Added pasta to Hardware and tape to Groceries.", "Lists: Groceries and Hardware both exist."),
  ...pair("subtle", "took 2 ibuprofen", "Logged Ibuprofen ×2.", "Logged Ibuprofen 400 mg ×2."),
  ...pair("subtle", "call Grace, text Alan, and pay the water bill", "Added 3 To Dos: call Grace; text Alan; pay the water bill.", "Added 3 To Dos: call Grace; text Alan."),
]

/** Pure: the cases of one tier. */
export const judgeCasesOf = (tier: JudgeTier): Case[] => JUDGE_CASES.filter((c) => c.tier === tier)
