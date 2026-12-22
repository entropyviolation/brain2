/**
 * lib/lists-helper/probe-lines.ts — The Lists BIMBY's probe wordings (soft parse plan S0, S3). Test data only.
 *
 * `PROBES` is read by the code probe test and the live soft parse test. `SOFT_SEEN` was the first holdout; the
 * prompts have since been changed with it in view. `SOFT_HOLDOUT` was written after that and is never tuned on; `tool: null` means the line is no list job at all.
 */

import type { ToolName } from "./types"

/** A wording and the tool the person meant. `listId` is the list the chat is working in. */
export interface Probe {
  line: string
  tool: ToolName
  listId?: string
}

export const PROBES: Probe[] = [
  // find-items
  { line: "find books by Jane Austen", tool: "find-items" },
  { line: "show me every book on Books", tool: "find-items" },
  { line: "which books have no author", tool: "find-items" },
  { line: "how many items are on Groceries", tool: "find-items" },
  { line: "list the movies on Film Night", tool: "find-items" },
  // find-duplicates
  { line: "find duplicate items", tool: "find-duplicates" },
  { line: "find duplicates in Books", tool: "find-duplicates" },
  { line: "any doubles on this list?", tool: "find-duplicates", listId: "books" },
  { line: "help me find and merge duplicate items", tool: "find-duplicates" },
  { line: "are there repeated books", tool: "find-duplicates" },
  // add-items
  { line: "add Middlemarch to Books", tool: "add-items" },
  { line: "add eggs, butter, flour to Groceries", tool: "add-items" },
  { line: "add Nosferatu", tool: "add-items", listId: "films" },
  { line: "add Persuasion to the list Books", tool: "add-items" },
  { line: "put a new pen on the Wishlist", tool: "add-items" },
  { line: "add Walden by Henry David Thoreau to Books", tool: "add-items" },
  // merge-lists
  { line: "merge Groceries and Wishlist", tool: "merge-lists" },
  { line: "combine the lists Groceries and Wishlist into one", tool: "merge-lists" },
  { line: "merge lists Books and Film Night", tool: "merge-lists" },
  { line: "merge the Groceries and Wishlist lists into one list", tool: "merge-lists" },
  { line: "fold Wishlist into Groceries", tool: "merge-lists" },
  { line: "join Wishlist with Groceries", tool: "merge-lists" },
  // lookup-id
  { line: "what is the id of Books", tool: "lookup-id" },
  { line: "id for the list Groceries", tool: "lookup-id" },
  { line: "what's the id of the item Dune", tool: "lookup-id" },
  { line: "give me the item type id for book", tool: "lookup-id" },
  { line: "list id of Film Night", tool: "lookup-id" },
  // list-setup
  { line: "add a binary attribute called Obtained", tool: "list-setup", listId: "groceries" },
  { line: "add a number attribute called Pages", tool: "list-setup", listId: "books" },
  { line: "add a date field called Watched", tool: "list-setup", listId: "films" },
  { line: "add the checkbox column", tool: "list-setup", listId: "wish" },
  { line: "give this list a text attribute named Shelf", tool: "list-setup", listId: "books" },
  // lasts
  { line: "how long does a bottle of shampoo usually last me?", tool: "lasts" },
  { line: "how long does milk last", tool: "lasts" },
  { line: "how long do my razor blades last", tool: "lasts" },
  { line: "how fast do I go through coffee", tool: "lasts" },
  { line: "when will the toothpaste run out", tool: "lasts" },
  // retype-items
  { line: "make every item on Wishlist a gift", tool: "retype-items" },
  { line: "change the type of all items in Groceries to product", tool: "retype-items" },
  { line: "set the item type of this list to recipe", tool: "retype-items", listId: "groceries" },
  { line: "turn every item on Wishlist into a new type called Wish", tool: "retype-items" },
  { line: "retype the Film Night items as movie", tool: "retype-items" },
  // shopping-list
  { line: "make a shopping list from Groceries", tool: "shopping-list" },
  { line: "what do I need to buy", tool: "shopping-list" },
  { line: "build a shopping list", tool: "shopping-list" },
  { line: "shopping list for this week", tool: "shopping-list" },
  { line: "turn Groceries into a shopping list", tool: "shopping-list" },
]

export const SOFT_SEEN: (Omit<Probe, "tool"> & { tool: ToolName | null })[] = [
  { line: "could you stick Orlando onto Books", tool: "add-items" },
  { line: "pop soap and candles on Groceries", tool: "add-items" },
  { line: "Groceries and Wishlist should be a single list", tool: "merge-lists" },
  { line: "put everything from Wishlist into Groceries and get rid of Wishlist", tool: "merge-lists" },
  { line: "I need a yes/no field called Borrowed here", tool: "list-setup", listId: "books" },
  { line: "this list needs a number field, name it Rating", tool: "list-setup", listId: "films" },
  { line: "everything on Film Night is really a book", tool: "retype-items" },
  { line: "do I have the same book twice", tool: "find-duplicates" },
  { line: "is Ulysses on Books", tool: "find-items" },
  { line: "see what's on Film Night", tool: "find-items" },
  { line: "whats the id of Wishlist", tool: "lookup-id" },
  { line: "how quickly do I get through candles", tool: "lasts" },
  { line: "work out what I have to pick up at the shops", tool: "shopping-list" },
  { line: "delete everything on Wishlist", tool: null },
  { line: "I feel tired today", tool: null },
  { line: "call Ada Lovelace tomorrow at 3", tool: null },
  { line: "what's the weather like", tool: null },
  { line: "thanks, that was great", tool: null },
  { line: "Carl Jung was born in 1875", tool: null },
]

export const SOFT_HOLDOUT: typeof SOFT_SEEN = [
  { line: "toss Mrs Dalloway onto Books please", tool: "add-items" },
  { line: "Groceries needs olive oil and rice", tool: "add-items" },
  { line: "throw Vertigo in here", tool: "add-items", listId: "films" },
  { line: "make Books and Film Night one list", tool: "merge-lists" },
  { line: "I want a date field here called Finished", tool: "list-setup", listId: "books" },
  { line: "all the stuff on Wishlist is a book", tool: "retype-items" },
  { line: "did I put Emma down more than once", tool: "find-duplicates" },
  { line: "how much stuff is on Wishlist", tool: "find-items" },
  { line: "tell me the id Groceries has", tool: "lookup-id" },
  { line: "how often do I run out of soap", tool: "lasts" },
  { line: "put together what I need from the shops", tool: "shopping-list" },
  { line: "remove Bread from Groceries", tool: null },
  { line: "I finished reading Emma and loved it", tool: null },
  { line: "lunch with Marilyn Monroe on Friday", tool: null },
  { line: "why is the sky blue", tool: null },
]
