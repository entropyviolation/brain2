/**
 * lib/lists-helper/tool-forms.ts — One table: each Lists tool's form and example wordings (soft parse plan S2)
 *
 * A form is the fields a person's words fill for a tool, in words, never ids: code resolves every name to a real
 * list, item, type or attribute afterwards (law 3 of `docs/BIMBY_SOFT_PARSE_PLAN.md`), and a name that resolves to
 * nothing becomes a question. Examples are two or three generic wordings, famous names only, that the code parser
 * reads as that tool on `probe-world.ts` (checked in `tool-forms.test.ts`). Help, the lab's tool keys, the soft
 * parse (S3) and the closest guess (S4) all read this table, so a tool is described once. Pure.
 */

import type { ToolName } from "./types"

/** What a field's words must turn into. `list`, `item`, `type`, `folder` and `attribute` are resolved by code. */
export type FieldKind = "list" | "lists" | "item" | "items" | "type" | "folder" | "attribute" | "text" | "texts" | "date" | "choice" | "flag" | "pairs" | "paste"

export interface FormField {
  name: string
  kind: FieldKind
  /** What the field holds, in a few words. Shown to the model as the field's description. */
  says: string
  required?: boolean
  /** For `choice`: the only values allowed. */
  choices?: readonly string[]
}

export interface ToolForm {
  fields: FormField[]
  /** Two or three wordings a person might send. Famous names and the probe world's lists only. */
  examples: string[]
  /**
   * When a typed line alone cannot reach the tool: `card` (a key on a reply, such as Merge on a duplicate card),
   * `paste` (a pasted block comes first), `setup` (the list must be set up for it first). Its examples are not
   * parse-checked.
   */
  needs?: "card" | "paste" | "setup"
  /** The wording help shows, when the first example names something only the probe world has (an item id). */
  hint?: string
}

/** The one wording help and the lab show for a tool. */
export const helpWording = (name: ToolName): string => TOOL_FORMS[name].hint ?? TOOL_FORMS[name].examples[0]!

const list = (says = "The list, by name. Empty: the list the chat is working in."): FormField => ({ name: "list", kind: "list", says })

export const TOOL_FORMS: Record<ToolName, ToolForm> = {
  "find-items": {
    fields: [
      { name: "type", kind: "type", says: "Only items of this item type." },
      list("Only items on this list."),
      { name: "text", kind: "text", says: "Words the item's name holds." },
      { name: "lacks", kind: "attribute", says: "Only items with no value for this attribute." },
    ],
    examples: ["how many Book items lack an author?", "which books are missing an author", "how many items are on Groceries"],
  },
  "find-duplicates": {
    fields: [{ name: "type", kind: "type", says: "Only items of this item type." }, list("Only items on this list.")],
    examples: ["find duplicate items", "find duplicates in Books", "help me find and merge duplicate items"],
  },
  "merge-items": {
    fields: [
      { name: "items", kind: "items", says: "The items to fold into one.", required: true },
      { name: "keep", kind: "item", says: "The item that stays." },
    ],
    examples: ["(from a duplicate card) Merge", "merge these two"],
    needs: "card",
  },
  "exclusive-type": {
    fields: [
      { name: "keep", kind: "type", says: "The type that becomes primary.", required: true },
      { name: "drop", kind: "type", says: "The type those items stop being.", required: true },
    ],
    examples: ["remove the Task item type from all Book type items", "for all Book type items remove the Task item type"],
  },
  "copy-attributes": {
    fields: [
      { name: "from", kind: "item", says: "The model item whose attributes the others get.", required: true },
      { name: "type", kind: "type", says: "Give them to items of this type." },
      list("Give them to items on this list."),
    ],
    examples: ["make all Book items have at least the attributes item id itm_dune01 has", "give every Book item the attributes item id itm_dune01 has"],
    hint: "make all Book items have at least the attributes item id <id> has",
  },
  "retype-items": {
    fields: [
      { name: "to", kind: "type", says: "The item type they become.", required: true },
      { name: "from", kind: "type", says: "Only items of this type." },
      list("Only items on this list."),
      { name: "new type", kind: "text", says: "A new item type to make first, by name." },
    ],
    examples: ["change all Note items to Book", "change all Task items to Book"],
  },
  "add-items": {
    fields: [
      list(),
      { name: "titles", kind: "texts", says: "The names of the items to add.", required: true },
      { name: "attributes", kind: "pairs", says: "Attribute values every added item gets, such as author: Jane Austen." },
    ],
    examples: ["add Persuasion to the list Books", "add Dune Messiah, Children of Dune to list books with attributes author: Frank Herbert", "add Nosferatu"],
  },
  "paste-items": {
    fields: [
      list(),
      { name: "block", kind: "paste", says: "The pasted bullets and section headers.", required: true },
      { name: "merge", kind: "flag", says: "An item already there takes the tag instead of being added twice." },
    ],
    examples: [
      "please add these to this list with tags and merge identical ones. ITEMS:\nFruit:\n- apples\n- pears\nBaking:\n- flour",
      "add these to this list with tags:\nFiction:\n- Persuasion\n- Middlemarch\nEssays:\n- Walden",
    ],
  },
  "merge-lists": {
    fields: [
      { name: "lists", kind: "lists", says: "The lists to fold together, two or more.", required: true },
      { name: "keep", kind: "list", says: "The list that stays." },
      { name: "type", kind: "type", says: "An item type every merged item becomes." },
    ],
    examples: ["merge the Groceries and Wishlist lists into one list", "merge the Books and Film Night lists into one list"],
  },
  "lookup-id": {
    fields: [
      { name: "kind", kind: "choice", says: "What to find the id of.", required: true, choices: ["list", "item", "folder", "item type"] },
      { name: "name", kind: "text", says: "Its name.", required: true },
      { name: "folder", kind: "folder", says: "Only lists in this folder." },
    ],
    examples: ["list id of Film Night", "give me the item type id for book"],
  },
  "shopping-list": {
    fields: [
      { name: "name", kind: "text", says: "The list to fill, made new when none has that name." },
      { name: "must have", kind: "texts", says: "Things the list must hold." },
      { name: "skip", kind: "lists", says: "Buy lists to leave out." },
    ],
    examples: ["build a shopping list", 'create a shopping list called "Orders". it must have at least sandpaper', "make a shopping list from Groceries"],
  },
  "view-feature": {
    fields: [
      list(),
      { name: "kind", kind: "choice", says: "Which prebuilt feature.", required: true, choices: ["semantic search", "hide button", "remove"] },
      { name: "label", kind: "text", says: "The button or bar's label." },
      { name: "attribute", kind: "attribute", says: "The attribute it searches or hides by." },
      { name: "matches", kind: "pairs", says: "For a hide button: attribute = value, every one must hold." },
    ],
    examples: ['add a semantic search on list "Books" by the "author" attribute', 'add a button on list "Books" called "hide austen" which hides items with author = Jane Austen'],
  },
  "add-books": {
    fields: [list(), { name: "things", kind: "paste", says: "The pasted text: Name, Title. Why.", required: true }],
    examples: ["add these to Books:\nFrank Herbert, Dune Messiah. The sequel.\nJane Austen, Persuasion. Her last finished novel."],
    needs: "paste",
  },
  "which-of": {
    fields: [list(), { name: "things", kind: "paste", says: "The pasted set to rank, or the one pasted before.", required: true }],
    examples: ["based on Books, which of these would I most enjoy reading right now?"],
    needs: "paste",
  },
  "list-setup": {
    fields: [
      list(),
      { name: "description", kind: "text", says: "The list's new description." },
      { name: "attribute", kind: "text", says: "A new attribute's name." },
      { name: "attribute type", kind: "choice", says: "The new attribute's type.", choices: ["toggle", "selection", "text", "number", "date"] },
      { name: "default", kind: "text", says: "The value new items start with." },
      { name: "check sets", kind: "pairs", says: "Checking an item sets attribute = value." },
    ],
    examples: ["add a binary attribute called Obtained", "add a number attribute called Pages", "add a date field called Watched"],
  },
  "list-link": {
    fields: [
      { name: "from", kind: "list", says: "The list whose items are copied.", required: true },
      list("The list they join."),
      { name: "when", kind: "choice", says: "Today's items once, only later ones, or both.", choices: ["now", "future", "both"] },
    ],
    examples: ['All items added to "Groceries" should be added to this list as well. Only future items.', 'All items added to "Groceries" should be added to this list as well. Just the items there now.'],
  },
  lasts: {
    fields: [{ name: "thing", kind: "text", says: "The thing, by name.", required: true }],
    examples: ["how long does a bottle of shampoo usually last me?", "how long does milk last", "how long do my razor blades last"],
  },
  "log-event": {
    fields: [
      { name: "item", kind: "item", says: "The thing that ran out.", required: true },
      { name: "day", kind: "date", says: "When. Empty: today." },
    ],
    examples: ["shampoo ran out", "shampoo ran out yesterday"],
    needs: "setup",
  },
  "doc-update": {
    fields: [
      list(),
      { name: "document", kind: "paste", says: "The pasted document, whole.", required: true },
      { name: "rename all", kind: "flag", says: "Every matched item takes the doc's name." },
    ],
    examples: ["update this list from this doc: (paste an audit or status table)"],
    needs: "paste",
  },
  "collect-items": {
    fields: [
      { name: "type", kind: "type", says: "Only items of this type." },
      { name: "in", kind: "list", says: "Only items on this list." },
      { name: "not in", kind: "list", says: "Leave out items on this list." },
      { name: "due from", kind: "date", says: "Due on or after this day." },
      { name: "due until", kind: "date", says: "Due on or before this day." },
      { name: "to", kind: "text", says: "The list they go on, or a new list's name.", required: true },
      { name: "folder", kind: "folder", says: "The new list's folder." },
    ],
    examples: ['add all task type items due from now until Dec 25 to new list called "Soon"', "add all task type items due from now until Dec 25 to list Wishlist"],
  },
}

export const toolForm = (name: ToolName): ToolForm => TOOL_FORMS[name]

/**
 * A tool's form as a JSON schema of words, for a model's structured output (S3, call 2). Every value is a
 * string or a list of strings; a `choice` is an enum; a `flag` is a boolean.
 */
export function formSchema(name: ToolName): { type: "object"; properties: Record<string, object>; required: string[] } {
  const properties: Record<string, object> = {}
  for (const f of TOOL_FORMS[name].fields) {
    const many = f.kind === "lists" || f.kind === "items" || f.kind === "texts"
    properties[f.name] =
      f.kind === "flag"
        ? { type: "boolean", description: f.says }
        : f.kind === "choice"
          ? { type: "string", enum: [...(f.choices ?? [])], description: f.says }
          : many
            ? { type: "array", items: { type: "string" }, description: f.says }
            : { type: "string", description: f.says }
  }
  return { type: "object", properties, required: TOOL_FORMS[name].fields.filter((f) => f.required).map((f) => f.name) }
}

/** S3, call 1: pick a tool by name (or `none`) and say how sure. */
export function pickSchema(names: readonly ToolName[]): { type: "object"; properties: Record<string, object>; required: string[] } {
  return {
    type: "object",
    properties: { tool: { type: "string", enum: [...names, "none"] }, sure: { type: "boolean" } },
    required: ["tool", "sure"],
  }
}
