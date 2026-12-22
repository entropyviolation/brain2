/**
 * lib/lists-helper/parse-setup.ts — Read a request to set a list up as `list-setup` ops (pure, code only)
 *
 * One request can say several things at once ("for every item in iso the toggle state should be looking for/found.
 * Something added to iso is something I am looking for. Once found, it should be taken off the list. Also this should
 * be the checkbox value where check = found."). Each sentence is tried against a short set of shapes, each shape is
 * one `ListSetupOp`, and the ops go to one plan the person approves. A sentence that fits no shape is left out and
 * said back, so nothing is guessed. Names of attributes stay words here; `list-setup.ts` resolves them.
 */

import { splitFields } from "./lifecycle"
import type { Intent } from "./parse"
import type { ListSetupOp, ToolCall, World } from "./types"

const QUOTE = `["“”'‘’]`
const strip = (s: string) => s.trim().replace(new RegExp(`^${QUOTE}+|${QUOTE}+$`, "g"), "").replace(/[.!?,;]+$/, "").trim()
const cap = (s: string) => (/^[a-z]/.test(s) ? s[0]!.toUpperCase() + s.slice(1) : s)
const END = String.raw`(?=\s*(?:[.,;!?]|\band\b|\bwhere\b|\bonce\b|\bwhen\b|\bthen\b|\balso\b|$))`
const WORDS = String.raw`[A-Za-z0-9][\w' -]*?`

function splitOptions(raw: string): string[] {
  return raw
    .split(/\s*(?:\/|,|\bor\b)\s*/i)
    .map(strip)
    .filter(Boolean)
}

export const TYPE_WORD: Record<string, { type: Extract<ListSetupOp, { op: "attribute" }>["type"]; display?: "checkbox" | "switch" }> = {
  text: { type: "string" },
  number: { type: "number" },
  numeric: { type: "number" },
  date: { type: "datetime" },
  checkbox: { type: "boolean", display: "checkbox" },
  binary: { type: "boolean", display: "checkbox" },
  boolean: { type: "boolean", display: "checkbox" },
  "yes/no": { type: "boolean", display: "checkbox" },
  "yes or no": { type: "boolean", display: "checkbox" },
  toggle: { type: "boolean", display: "switch" },
  switch: { type: "boolean", display: "switch" },
  selection: { type: "selection" },
  select: { type: "selection" },
  dropdown: { type: "selection" },
}

/** Every type word, longest first, for the attribute shapes. One source, so a word in `TYPE_WORD` is read everywhere. */
const TYPE_ALT = Object.keys(TYPE_WORD)
  .sort((a, b) => b.length - a.length)
  .map((k) => k.replace(/[/]/g, "\\/").replace(/ /g, "\\s+"))
  .join("|")

/** "add a … attribute" or "a checkbox column" anywhere in the line: words a new item's title never needs. */
export const NEW_ATTRIBUTE_WORDS = new RegExp(String.raw`\b(?:an?|the|new)\s+(?:new\s+)?(?:(?:${TYPE_ALT})\s+)?(?:attribute|column|field|property)\b`, "i")

/** Ops per sentence, in the order they must run (a column before its default, before the rule that sets it). */
export function readSetupOps(text: string): { ops: ListSetupOp[]; left: string[]; scope: string } {
  const clauses = text.split(/(?<=[.!?])\s+|\n+/).map((c) => c.trim()).filter(Boolean)
  const byStage: ListSetupOp[][] = [[], [], [], [], [], [], [], [], [], [], [], []]
  const left: string[] = []
  /** Clauses that name another list on purpose ("add it to list Obtained"): left out when finding which list this is. */
  const elsewhere = new Set<string>()
  const put = (stage: number, op: ListSetupOp) => byStage[stage]!.push(op)

  for (const c of clauses) {
    let hit = false

    // A two-way toggle or state: "the primary toggle state should be looking for/found".
    const two = new RegExp(String.raw`(?:the\s+)?(?:primary\s+)?(toggle|switch|selector|state|status|stage)(?:\s+(?:state|status))?\s+(?:value\s+)?(?:should|must|will|can)?\s*(?:be|have|is|are|:|=)\s+(?:either\s+)?(${WORDS})\s*(?:\/|\bor\b)\s*(${WORDS})${END}`, "i").exec(c)
    if (two) {
      const word = two[1]!.toLowerCase()
      const name = word === "status" ? "Status" : word === "stage" ? "Stage" : "State"
      const options = [cap(strip(two[2]!)), cap(strip(two[3]!))]
      const def = /\bdefault(?:s|ing)?\s+(?:to|is|=)\s+(.+?)(?:[.,;!?]|$)/i.exec(c)?.[1]
      const pick = def ? options.find((o) => o.toLowerCase() === strip(def).toLowerCase()) : undefined
      put(4, { op: "attribute", name, type: "selection", options, defaultValue: pick ?? options[0]!, backfill: true })
      hit = true
    }

    // Any attribute: "add a text attribute called "Author"", "add a checkbox column "Owned" default no".
    const attr = new RegExp(String.raw`\b(?:add|create|make|give|new)\s+(an?\s+|the\s+)?(?:new\s+)?(?:(${TYPE_ALT})\s+)?(?:attribute|column|field|property)\s+((?:called|named|labell?ed|titled)\s+)?(?!(?:to|for|with|that|which|and|on|in|of|here|there)\b)(${QUOTE}[^"”'’]+${QUOTE}|[A-Za-z][\w -]*?)(?=\s+(?:with|to|that|which|and|where|for|default|options?)\b|[.,;!?]|$)`, "i").exec(c)
    // "All items in this list should have a binary attribute "Obtained"".
    const has = attr ? null : new RegExp(String.raw`\b(?:all|every|each)\s+(?:the\s+)?items?\s+(?:in|on)\s+(?:this|the)\s+list\s+(?:should|must|will|need to|needs to)\s+have\s+(?:an?\s+)?(${TYPE_ALT})?\s*(?:attribute|column|field|property)\s+(?:called|named|labell?ed|titled)?\s*(${QUOTE}[^"”'’]+${QUOTE}|[A-Za-z][\w-]*)`, "i").exec(c)
    if (!hit && has) {
      const kind = has[1] ? TYPE_WORD[has[1].toLowerCase().replace(/\s+/g, " ")] : undefined
      put(4, { op: "attribute", name: strip(has[2]!), type: kind?.type ?? "string", ...(kind?.display ? { display: kind.display } : {}) })
      hit = true
    }
    // "add Field Notes" is an item: an attribute needs "a"/"the", a type word, "called", or a quoted name.
    const attrOk = attr && (attr[1] || attr[2] || attr[3] || new RegExp(`^${QUOTE}`).test(attr[4]!))
    if (!hit && attr && attrOk) {
      const kind = attr[2] ? TYPE_WORD[attr[2].toLowerCase().replace(/\s+/g, " ")] : undefined
      const opts = /\b(?:with\s+)?(?:options?|choices?|values?)\s*(?:of|are|:)?\s*(.+?)(?=\s+(?:and\s+)?(?:default|where|once)\b|[.;!?]|$)/i.exec(c)?.[1]
      const options = opts ? splitOptions(opts).map(cap) : undefined
      const type = kind?.type ?? (options && options.length >= 2 ? "selection" : "string")
      const def = /\bdefault(?:s|ing)?\s*(?:to|is|of|=)?\s*(.+?)(?=\s+(?:and|where|once)\b|[.;!?]|$)/i.exec(c)?.[1]
      put(4, { op: "attribute", name: strip(attr[4]!), type, ...(type === "selection" ? { options: options ?? [] } : {}), ...(kind?.display ? { display: kind.display } : {}), ...(def ? { defaultValue: strip(def), backfill: true } : {}) })
      hit = true
    }

    // The list's description.
    const desc =
      /\b(?:set|change|update|make|write|put|edit|replace)\s+(?:the\s+)?(?:list\s+)?description\s+(?:of\s+(?:this\s+list|the\s+list|list\s+["“][^"”]+["”])\s+)?(?:to|as|:|=)\s*([\s\S]+)$/i.exec(c) ??
      /\bdescribe\s+(?:this|the)\s+list\s+(?:as|:)\s*([\s\S]+)$/i.exec(c) ??
      /\b(?:the\s+)?(?:list\s+)?description\s+(?:should\s+(?:be|say|read)|is|reads?|says?)\s*:?\s*([\s\S]+)$/i.exec(c)
    if (desc) {
      put(0, { op: "describe", text: strip(desc[1]!).replace(/^./, (m) => m.toUpperCase()) })
      hit = true
    } else {
      const natural = /^(?:something|anything|everything|an item|items?|stuff|whatever)\s+(?:that\s+(?:is\s+|'s\s+)?)?(?:added|put|placed|saved|dropped|kept)\s+(?:to|in|on|into)\s+(?:this\s+list|the\s+list|[\w' -]+?)(?:\s*\([^)]*\))?\s+(?:is|are|means|should be|represents)\s+.+$/i.exec(c)
      if (natural) {
        put(0, { op: "describe", text: c.replace(/^./, (m) => m.toUpperCase()) })
        hit = true
      }
    }

    // Name and item label, only when quoted.
    const ren = /\b(?:rename|call)\s+(?:this|the)\s+list\s+(?:to\s+)?["“]([^"”]+)["”]/i.exec(c)
    if (ren) { put(1, { op: "rename", name: ren[1]!.trim() }); hit = true }
    const lab = /\b(?:call|label)\s+(?:each|every|the)?\s*items?\s+(?:in\s+(?:this|the)\s+list\s+)?(?:an?\s+)?["“]([^"”]+)["”]/i.exec(c) ?? /\bitems?\s+(?:in\s+(?:this|the)\s+list\s+)?(?:are|should be)\s+called\s+["“]([^"”]+)["”]/i.exec(c)
    if (lab) { put(2, { op: "item-label", label: lab[1]!.trim() }); hit = true }

    // The Scheduler and Sent this week.
    if (/\b(?:send|put|push)\s+(?:this list|its items|items?|them)\s+(?:in|to|into)\s+the\s+scheduler\b/i.test(c)) { put(3, { op: "flag", key: "scheduleable", on: true }); hit = true }
    else if (/\b(?:stop sending|don'?t send|do not send|keep)\s+(?:this list|its items|items?|them)?\s*(?:out of|to|from)\s+the\s+scheduler\b/i.test(c)) { put(3, { op: "flag", key: "scheduleable", on: false }); hit = true }
    const sent = /\bturn\s+(on|off)\s+(?:the\s+)?sent this week\b/i.exec(c)
    if (sent) { put(3, { op: "flag", key: "sentThisWeek", on: sent[1]!.toLowerCase() === "on" }); hit = true }

    // A value for new items.
    const def = new RegExp(String.raw`\b(?:the\s+)?(${WORDS})\s+(?:should\s+)?default(?:s)?\s+(?:to|=|as)\s+(${WORDS})${END}`, "i").exec(c)
    if (!hit && def) {
      const who = strip(def[1]!)
      put(5, { op: "default", attribute: /^(?:new\s+)?items?$|^everything$|^it$/i.test(who) ? "" : who, value: strip(def[2]!) })
      hit = true
    }

    // A value for items already there.
    const fill = new RegExp(String.raw`\b(?:set|change|make)\s+(?:the\s+)?(${WORDS})\s+(?:of|on|for)\s+(?:all|every|each)\s+(?:the\s+)?items?(?:\s+(?:in|on)\s+[^,]+?)?\s+(?:to|as|=)\s+(${WORDS})${END}`, "i").exec(c)
    const markAll = /\bmark\s+(?:all|every|each)\s+(?:the\s+)?items?(?:\s+(?:in|on)\s+[^,]+?)?\s+as\s+([\w' -]+?)(?=[.,;!?]|$)/i.exec(c)
    if (fill) { put(5, { op: "fill", attribute: strip(fill[1]!), value: strip(fill[2]!) }); hit = true }
    else if (markAll) { put(5, { op: "fill", attribute: "", value: strip(markAll[1]!) }); hit = true }

    // Checking an item sets a value: "this should be the checkbox value where check = found".
    const chk =
      /\b(?:this|it|that)\s+(?:should|must|will|needs? to)\s+(?:also\s+)?be\s+the\s+(?:check\s*box|tick|check)\s+(?:value|state)?\s*(?:where|when|for)\s+(?:check(?:ed)?|ticked|done|complete[d]?)\s*(?:=|is|means|equals|:)\s*([\w' -]+?)(?=[.,;!?]|$)/i.exec(c)
    const chk2 = chk ? null : /\b(?:when|once|if)\s+(?:an?\s+item\s+is\s+|it(?:'s| is)\s+)?(?:checked|ticked|checked off|completed|done)\s*,?\s*(?:then\s+)?(?:set|mark|make|change)\s+(?:the\s+|it\s+)?(?:([\w' -]+?)\s+)?(?:to|as)\s+([\w' -]+?)(?=[.,;!?]|$)/i.exec(c)
    const chk3 = chk || chk2 ? null : /\bcheck(?:ed|ing|box)?\s*(?:=|means|equals)\s*([\w' -]+?)(?=[.,;!?]|$)/i.exec(c)
    // "add a binary attribute "Obtained" that should be the checklist attribute": checking sets that yes/no to yes.
    const made = byStage[4]!.at(-1)
    const chkAttr = chk || chk2 || chk3 || !made || made.op !== "attribute" || made.type !== "boolean" ? null : /\b(?:that|which|it|this)\s+(?:should|must|will|needs? to)\s+(?:also\s+)?be\s+(?:the|its|their)\s+(?:check\s*-?\s*list|check\s*-?\s*box|check\s*-?\s*off|check|tick)\s+(?:attribute|column|field|value|state)\b/i.exec(c)
    if (chk) { put(6, { op: "check-sets", attribute: "", value: strip(chk[1]!) }); hit = true }
    else if (chkAttr && made?.op === "attribute") { put(6, { op: "check-sets", attribute: made.name, value: "yes" }); hit = true }
    else if (chk2) { put(6, { op: "check-sets", attribute: strip(chk2[1] ?? ""), value: strip(chk2[2]!) }); hit = true }
    else if (chk3) { put(6, { op: "check-sets", attribute: "", value: strip(chk3[1]!) }); hit = true }

    // Taken off the list: "once found, it should be taken off the list" becomes a Hide button, never a deletion.
    const gone = /\b(?:once|when|after|as soon as)\s+(?:it(?:'s| is)\s+|an?\s+item\s+is\s+|something\s+is\s+)?([\w' -]+?)\s*,?\s*(?:it\s+)?(?:should|must|will|can|gets?|is)?\s*(?:be\s+|get\s+)?(?:taken\s+off|removed\s+from|hidden\s+from|off|out of)\s+(?:the\s+|this\s+)?(?:list|view)\b/i.exec(c)
    if (gone) { put(7, { op: "hide-button", attribute: "", value: strip(gone[1]!) }); hit = true }

    // A window when an item is checked: "once obtained, pop up asking where I got it, when, how much it cost".
    const TRIG = String.raw`\b(?:once|when|after|as soon as|if)\s+(?:an?\s+item\s+is\s+|it(?:'s| is)\s+|it gets\s+|something\s+is\s+)?([\w' -]+?)(?:\s*(?:=|is|==)\s*(?:true|yes|checked))?\s*,?\s*`
    const prompt = new RegExp(TRIG + String.raw`(?:[^.]*?\b(?:pop\s*-?\s*up|popup|window|dialog|prompt|form)\b[^.]*?\b(?:ask(?:s|ing)?|input|enter|fill(?:\s+in)?|record|log)|(?:then\s+)?ask(?:s|ing)?)\s+(?:me\s+)?(?:to\s+)?(?:optionally\s+)?(?:input\s+|enter\s+|for\s+|about\s+)?([\s\S]+)$`, "i").exec(c)
    if (prompt) {
      const fields = splitFields(prompt[2]!.replace(/\s+(?:right after|immediately|following|after)\b.*$/i, ""))
      if (fields.length) {
        put(8, { op: "check-prompt", fields })
        hit = true
      }
    }

    // "Satisfaction should be a log", "keep a log of satisfaction". Distinct words, so read even beside another shape.
    const log =
      /\b((?:[\w'-]+\s+){0,2}[\w'-]+)(?:\s+with\s+[\w' -]+?)?\s+(?:should|must|will|needs? to)\s+(?:be\s+)?(?:an?\s+)?(?:log(?:ged)?|kept as a log|keep a log)\b/i.exec(c) ??
      /\bkeep\s+(?:a\s+)?(?:dated\s+)?(?:log|history)\s+of\s+(?:the\s+|my\s+)?([\w' -]+?)(?=[.,;!?]|\s+(?:so|over|and)\b|$)/i.exec(c)
    if (log) {
      const name = strip(log[1]!).replace(/^(?:(?:the|and|but|also|so|my|its|then)\s+)+/i, "")
      if (name) { put(9, { op: "log", attribute: name }); hit = true }
    }

    // "Let me mark that it ran out": a logged date, and how long one lasts.
    const event = /\bmark\s+(?:that\s+)?(?:it|an item|something|a thing|the item|one)\s+(?:has\s+|as\s+)?([a-z][a-z' -]*?)(?=\s+(?:and|so|then)\b|[.,;!?(]|$)/i.exec(c)
    if (event && !/^(?:done|complete[d]?|checked)$/i.test(event[1]!.trim())) {
      put(10, { op: "event", name: strip(event[1]!) })
      hit = true
    }

    // "Once obtained, add it to list "Obtained"": a list that fills itself.
    const auto = new RegExp(TRIG + String.raw`(?:it\s+)?(?:should\s+(?:also\s+)?(?:be\s+)?|will\s+(?:be\s+)?|gets?\s+|must\s+(?:be\s+)?)?(?:automatically\s+)?(?:add(?:ed)?|put|move[d]?|cop(?:y|ied)|go(?:es)?|join(?:s)?)\s+(?:it\s+|them\s+)?(?:automatically\s+)?(?:to|on|onto|into|in)\s+(?:the\s+|my\s+)?(?:list\s+)?(?:${QUOTE}([^"“”'‘’]+)${QUOTE}|([A-Za-z][\w' -]*?))(?:\s+list)?(?=\s*[.,;!?(]|\s+(?:similar|like|the way|too|as well)\b|$)`, "i").exec(c)
    if (!hit && auto) {
      const trig = strip(auto[1]!)
      put(11, { op: "auto-list", listName: strip(auto[2] ?? auto[3] ?? ""), attribute: /^(?:checked|ticked|done|completed?|checked off)$/i.test(trig) ? "" : trig, value: "" })
      elsewhere.add(c)
      hit = true
    }

    if (!hit) left.push(c)
  }
  return { ops: byStage.flat(), left, scope: clauses.filter((c) => !elsewhere.has(c)).join(" ") }
}

/** Null when the text holds nothing a list setup can do. `featureList` is the parser's list finder (named, else open). */
export function parseListSetup(
  _w: World,
  t: string,
  featureList: (t: string) => { listId?: string; fail?: Intent },
): Intent | null {
  if (t.split("\n").filter((l) => l.trim()).length > 12) return null
  const { ops, left, scope } = readSetupOps(t)
  if (!ops.length) return null
  const fl = featureList(scope)
  if (fl.fail) return fl.fail
  const call: ToolCall = { tool: "list-setup", listId: fl.listId!, ops }
  // A sentence nothing fit is said back by the session, so the person knows it was not read.
  return { kind: "tool", call, ...(left.length ? { notes: left } : {}) } as Intent
}
