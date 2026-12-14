/**
 * lib/operation-setup/plan.ts — Hear, name a pack, clarify, compose, flesh, one card
 *
 * Pure. A line the Operations BIMBY already owns (create, to-do, goal) is left
 * alone. At most three clarify questions. An unknown instrument is a question.
 */

import { readOpsAsk } from "@/lib/ops-bimby/read"
import { describeCard, type SetupCard } from "./card"
import { clarifyQuestions, type SetupQuestion } from "./clarify"
import { compose, instrumentsOf } from "./compose"
import { flesh } from "./flesh"
import { hear, operationName } from "./hear"
import { pickPack } from "./pack"
import { parseRetune, retuneInstrument, type Retune } from "./retune"
import { type PackId, type SetupAnswers, type SetupChoice } from "./types"

export type SetupPlan =
  | { kind: "ask"; ask: string; choices: SetupChoice[]; pack?: PackId; questions?: SetupQuestion[]; stopped?: boolean }
  | { kind: "card"; card: SetupCard; text: string }

const SETUP = /^(?:please\s+)?(?:flesh(?:\s+out)?|set\s+up|make|build)\s+(?:me\s+)?(?:an?\s+)?(?:operation|hub|workshop|release)\b/i
const STATUS = /^(?:the\s+)?(?:current\s+)?status\s*(?:is|:)\s+\S/i

/** A setup dump, a status paragraph, or a retune. Null when another ops read owns the line. */
export function readSetupLine(text: string): "setup" | "status" | "retune" | null {
  const line = text.trim()
  if (!line) return null
  if (parseRetune(line)) return "retune"
  const ops = readOpsAsk(line)
  if (ops?.kind === "create" || ops?.kind === "todo" || ops?.kind === "plan") return null
  if (SETUP.test(line) && (/\bfor\b/i.test(line) || line.length > 80)) return "setup"
  if (STATUS.test(line) && !/\b(?:create|make|new\s+(?:operation|project))\b/i.test(line)) return "status"
  return null
}

function retunePlan(text: string, retune: Retune): SetupPlan {
  if (retune.kind === "ask") return { kind: "ask", ask: retune.ask, choices: retune.choices }
  if (retune.kind === "add") {
    return {
      kind: "card",
      ...describeCard({
        name: retune.spec.title,
        pack: "retune",
        said: text,
        specs: [retune.spec],
        fleshed: { status: "", phases: [], todos: [], waiting: [] },
        edit: { kind: "add", detail: `Add ${retune.spec.title}` },
      }),
    }
  }
  if (retune.kind === "rename") {
    return {
      kind: "card",
      ...describeCard({
        name: retune.to,
        pack: "retune",
        said: text,
        specs: retuneInstrument(retune.from) ? [{ instrument: retuneInstrument(retune.from)!, title: retune.to, binding: {} }] : [],
        fleshed: { status: "", phases: [], todos: [], waiting: [] },
        beforePanels: [retune.from],
        edit: { kind: "rename", detail: `Rename ${retune.from} to ${retune.to}` },
      }),
    }
  }
  return {
    kind: "card",
    ...describeCard({
      name: retune.title,
      pack: "retune",
      said: text,
      specs: [],
      fleshed: { status: "", phases: [], todos: [], waiting: [] },
      beforePanels: [retune.title],
      edit: { kind: "off", detail: `Turn off ${retune.title}` },
    }),
  }
}

function briefPlan(text: string): SetupPlan {
  const fleshed = flesh(text, hear(text), true)
  return {
    kind: "card",
    ...describeCard({
      name: "Brief",
      pack: "blank",
      said: text,
      specs: [{ instrument: "brief", title: "Brief", binding: {} }],
      fleshed,
    }),
  }
}

/** The card, or the next question. Pass answers already given so answered questions are skipped. */
export function planSetup(text: string, ctx: { pack?: PackId; answers?: SetupAnswers } = {}): SetupPlan | null {
  const retune = parseRetune(text)
  if (retune && !ctx.pack) return retunePlan(text, retune)
  const kind = readSetupLine(text)
  if (!kind && !ctx.pack) return null
  if (kind === "status" && !ctx.pack) return briefPlan(text)
  if (kind !== "setup" && !ctx.pack) return null
  const heard = hear(text)
  let pack = ctx.pack
  if (!pack) {
    const picked = pickPack(text)
    if (picked.kind === "ask") return { kind: "ask", ask: picked.ask, choices: picked.choices }
    pack = picked.pack
  }
  const answers = ctx.answers ?? {}
  const specs = compose(pack, heard, answers)
  const clarified = clarifyQuestions(text, heard, pack, instrumentsOf(specs), answers)
  if (clarified.questions.length) {
    const first = clarified.questions[0]!
    return { kind: "ask", ask: first.ask, choices: first.choices, pack, questions: clarified.questions, stopped: clarified.stopped }
  }
  return {
    kind: "card",
    ...describeCard({
      name: operationName(text),
      pack,
      said: text,
      specs,
      fleshed: flesh(text, heard, false),
      vendors: heard.vendors,
      dates: heard.dates,
    }),
  }
}
