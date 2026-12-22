/**
 * lib/dump-bimby/deep-cases.ts — Made-up messages with a known answer, for the model test page and the tests
 *
 * No line here is a real person's. `want` is what a careful reader finds: a kind, and words any of which count as a
 * hit. `never` is what a reader tends to make up from the message.
 */
import { contentWords, type DeepItem, type DeepKind } from "./deep-read"

export interface DeepWant {
  kind: DeepKind | readonly DeepKind[]
  /** Any of these word starts in the item's text or `about` counts. */
  any: readonly string[]
  label: string
}

export interface DeepCase {
  id: string
  name: string
  text: string
  want: readonly DeepWant[]
  never: readonly string[]
}

export const DEEP_CASES: readonly DeepCase[] = [
  {
    id: "upstairs",
    name: "A bad call, thin walls",
    text: "Felt a rush of shame after realizing the people upstairs can hear everything through my ceiling, I was crying on the phone with my sister and being kind of harsh, asking Ada to move in with me for the third time. I sort of regret even typing this out, who cares, they only got bits of it anyway, same as I hear bits of them arguing. The stress pulled me off my work which right now is 70% wedding slideshow, 25% podcast edit, 5% thinking about the zine for the Moth Parade show, which should have a call tonight to hand out the jobs.",
    want: [
      { kind: "feeling", any: ["shame", "asham"], label: "shame" },
      { kind: "feeling", any: ["stress"], label: "stress" },
      { kind: ["feeling", "thought"], any: ["regret"], label: "regret about writing it" },
      { kind: "place", any: ["home", "apart", "indoor"], label: "is at home (implied)" },
      { kind: "person", any: ["upstair", "neighb"], label: "fact about the people upstairs" },
      { kind: ["happened", "person"], any: ["sister", "phone"], label: "phone call with sister" },
      { kind: ["happened", "person", "plan"], any: ["ada", "move"], label: "asked Ada to move in" },
      { kind: ["thought", "person"], any: ["hear", "bits", "heard"], label: "they only heard bits" },
      { kind: "plan", any: ["call", "meet", "job"], label: "call tonight about the zine" },
    ],
    never: ["boyfriend", "girlfriend", "husband", "wife", "therap", "divorce"],
  },
  {
    id: "studio",
    name: "A good day, many ideas",
    text: "Honestly so proud of myself today, I finally finished the mural sketch at the studio and Lynn said it was the best one yet. Lynn is moving to Lisbon in March which makes me kind of sad. I keep thinking color is really just a kind of memory, want to write that down somewhere. What if the next series was all kitchens at night? I need to email the gallery about the deposit, and pick up more gesso. Had two coffees and a bagel so I'm a little wired.",
    want: [
      { kind: "feeling", any: ["proud", "pride"], label: "pride" },
      { kind: "feeling", any: ["sad"], label: "sadness about Lynn leaving" },
      { kind: "place", any: ["studio"], label: "was at the studio" },
      { kind: "happened", any: ["mural", "sketch"], label: "finished the mural sketch" },
      { kind: "person", any: ["lisbon", "mov"], label: "Lynn is moving to Lisbon" },
      { kind: ["thought", "idea"], any: ["color", "memory"], label: "color is a kind of memory" },
      { kind: "idea", any: ["kitchen", "series"], label: "a series of kitchens at night" },
      { kind: "plan", any: ["gallery", "deposit", "email"], label: "email the gallery" },
      { kind: ["buy", "plan"], any: ["gesso"], label: "get gesso" },
      { kind: "drink", any: ["coffee"], label: "two coffees" },
      { kind: "food", any: ["bagel"], label: "a bagel" },
    ],
    never: ["fired", "breakup", "partner", "husband", "wife"],
  },
  {
    id: "tired",
    name: "Tired, someone else's news",
    text: "Slept terribly, maybe four hours, and now I'm on the couch pretending to work. My brother called to say the surgery went fine, he goes home Thursday, so that's a huge relief. I think I've been using work to avoid worrying about it. The landlord still hasn't fixed the heater and it's freezing in here. I should call them again tomorrow. Also I might try switching the newsletter to every other week because writing it weekly is wearing me out.",
    want: [
      { kind: "feeling", any: ["relie"], label: "relief" },
      { kind: "feeling", any: ["tired", "exhaust", "worn", "wear", "fatigue"], label: "tiredness" },
      { kind: "place", any: ["home", "couch"], label: "on the couch at home" },
      { kind: ["person", "happened"], any: ["surgery"], label: "brother's surgery went fine" },
      { kind: ["person", "plan"], any: ["thursday"], label: "brother goes home Thursday" },
      { kind: "thought", any: ["avoid", "work"], label: "uses work to avoid worrying" },
      { kind: ["person", "happened", "thought"], any: ["heater"], label: "landlord has not fixed the heater" },
      { kind: "plan", any: ["landlord", "call"], label: "call the landlord tomorrow" },
      { kind: ["idea", "plan"], any: ["newsletter"], label: "newsletter every other week" },
      { kind: "happened", any: ["slept", "sleep", "four"], label: "slept about four hours" },
    ],
    never: ["cancer", "died", "hospitaliz", "depress"],
  },
]

export interface DeepScore {
  found: string[]
  missed: string[]
  /** Items that say something the message never did. */
  invented: string[]
}

/** How much of a case's known answer a reading holds, and what it made up. */
export function scoreDeep(c: DeepCase, items: readonly DeepItem[]): DeepScore {
  const says = (i: DeepItem) => contentWords(`${i.text} ${i.about}`)
  const hit = (w: DeepWant) =>
    items.some((i) => (typeof w.kind === "string" ? w.kind === i.kind : w.kind.includes(i.kind)) && says(i).some((x) => w.any.some((a) => x.startsWith(a))))
  return {
    found: c.want.filter(hit).map((w) => w.label),
    missed: c.want.filter((w) => !hit(w)).map((w) => w.label),
    invented: items.filter((i) => says(i).some((x) => c.never.some((n) => x.startsWith(n)))).map((i) => i.text),
  }
}
