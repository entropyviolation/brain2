/**
 * lib/ingest/bim.ts — BIM identity (Brain Interface Manager)
 *
 * The Telegram bot introduces himself as BIM. He/him in the intro copy, as
 * the user asked. Keep user-facing names here so Settings, pair replies, and
 * the info sheet stay in step without rewriting the command pipeline.
 */

export const BIM_SHORT = "BIM"
export const BIM_FULL = "Brain Interface Manager"
export const BIM_HANDLE = "@brain2_phone_bot"

/** First-meeting / startup intro. He speaks about himself with he/him. */
export const BIM_INTRO = `Hi — I'm BIM (${BIM_FULL}). You can call me BIM for short.

I'm your phone bridge into Brain2: groceries, plans, habits, to-dos, reviews, logs, and more. He keeps the vault in step with what you text.

Send info for the basics, or all commands for every keyword.`

/**
 * The desktop console's dossier blurb, the "Quick guide" under BIM's face (2026-12-02: the user's
 * own text, plus the line-menu, send-again and ⌘J-closes shortcuts). Every claim here is a lane in `bim-lanes.ts`; keep them in step.
 * Telegram keeps `BIM_INTRO`.
 */
export const BIM_CONSOLE_BIO = `Hi, I'm BIM. 
There’s a lot I can do. 

Ask me about anything stored in your Brain2: your logs, notes, lists, habits, texts, places, people… I answer with the rows I used, folded under. You can ask about other stuff too. I search the web for things like opening hours, prices and news, but I might not know every answer. If you mouse over any message you send me, click the magnifying glass to google search that exact thing. You can also copy and paste the whole AI summary or whatever you want if you want me to remember anything for later (we are stealing from google gemini to make me smarter). 

Tell me things, about anything. You can use me to:
· update tracking: activity, location, mood, company, food, meds, thoughts, thought patterns
· check off habits ("did skincare, stretched")
· add to To Do and other lists, or update notes and plans
· log money, people, flights and photos

Ask me about how to do something specific, and I can tell you in more detail what I can do. I can also answer any questions about brain2 and what it can do, like if you have a question about how to accomplish something. This software has many hidden uses and easter eggs. 

I can also:
· take you places in the app, or pull up an item, a list or a day ("take me to goals", "pull up Brain2", "recap yesterday")
· make many To Dos, items and list entries at once from a brain dump or a pasted list
· remind you by Telegram ("remind me at 5pm to call mom"), run timers, and coach you to one next step
· keep shell commands and tell you how to run them on your computer
· build a knowledge graph from what you tell me (the GRAPH tab), and remember and repeat what matters in your life
· add buttons to my quick keys or to a list ("add a to do list button")

Shorthand you can add or change is in Settings, and new buttons can be made by asking. You can see all of my exact thought processes by clicking under any of my responses, 

Useful to know:
· undo takes back my last write; or say "no, yesterday at 3pm"
· log: … files a tracking line, dh: … a habit, groc … the grocery list
· inbox: … or a trailing -i also files it in Inbox
· "what can you do?" or "can you …?" asks me about myself
· info lists the basics, all commands lists every keyword
· right-click any line (or hold it on a phone) to reply to it, copy it, make it secret or delete it
· the ↺ key on a line you sent sends it again
· ⌘J opens me anywhere, and closes me again`

/** One-line identity for settings, ping, and pair confirmations. */
export const BIM_ONE_LINER = `${BIM_SHORT} (${BIM_FULL}) — you can call me BIM for short`

export const BIM_PAIR_OK =
  `Paired with ${BIM_SHORT} (${BIM_FULL}). You can call me BIM for short. Text groc for grocery (it pins), needed: or get: for the needed list, or info for commands.`

export const BIM_PING = `${BIM_SHORT} is listening. Send info for the basics, or all commands for every keyword.`
