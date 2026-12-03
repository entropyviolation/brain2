# `lib/item-expert-bimby/` — Item Expert BIMBY

_Last mapped: 2026-12-02_

A **BIMBY** that knows one item. The **Expert** key in item detail (`components/ItemDetail/chrome/ItemExpertKey.tsx`) opens a chat beside the item. You ask about it; it answers from that item's own data and says what it used.

## How it answers

1. **Facts** (`facts.ts`, pure). Every tab of the item becomes numbered lines with a short id: `I` the item (title, type, stage, dates, standing note), `L` lists, `T` tags, `A` attributes (the schema from type, lists and the item, empty ones as "(empty)"), `B` body, `N` dated notes (newest first), `R` resources (name, caption, use, web address, text read out of the file), `K` connections both ways, `H` history (newest 15). The panel reads the draft, so unsaved edits count.
2. **Prompt** (`ask.ts`, pure). The fact sheet is cut to 6,000 characters: history, resources, notes, connections and body go first, the item and its attributes stay. The last 6 turns go with it. The model answers in one JSON shape: `thought`, `answer`, `cites`. General knowledge must start "Not in your notes:". Unknown cite ids are dropped.
3. **Model** (`run.ts`). The main model BIM chat uses (`chatCrew`, `ollamaCall`), temperature 0.3, 500 tokens. No model, a model error, or a bad reply gives the **code answer**: the facts that share the most words with the question, or the item at a glance. The reason is kept in the Trace.

On 2026-12-02 the first live test (qwen2.5 14B) said "what it's connected to" was not in the notes, though the item had 3 links. The section was named "Links", which the model read as web links. The prompt now names each id letter, and a connection reads `this item site-of "Rebuild studio kiln controller"`. The same question then cited K1 to K3.

## Secrets

Secret neighbors are left out unless chat secrets are on (`secretsShown("chat")`). A secret item itself gets only the code answer while chat secrets are off. `ollamaCall` cuts `\secret` spans as for every caller.

## Threads

Kept per item in localStorage `brain2-item-expert-threads`, the last 40 lines. **Clear** empties that item's thread. The expert never writes to the item.

## Files

- `facts.ts`: `itemFacts`, `factSheet`, `SECTION_WORD`.
- `ask.ts`: `expertPrompt`, `EXPERT_SCHEMA`, `checkReply`, `scriptAnswer`, `starterQuestions`, `ExpertLine`.
- `run.ts`: `liveFacts`, `askItemExpert`, `loadThread`, `saveThread`.
- `item-expert.test.ts`: fiction items.

Test: `npx vitest run --exclude '.claude/**' lib/item-expert-bimby`

## Limits

- One model, no ladder. A turn waits for the whole answer (no streaming).
- Linked items are known by title and relation only, not their own attributes.

**Planned:** a key to file what the expert says as a note on the item (through `commitItemEdit`); the expert in BIM chat for "ask the Kiln room expert …"; the same panel on the phone sheet, checked on a device.
