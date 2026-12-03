# How BIM and every BIMBY behave

_Last mapped: 2026-12-01_

Rules for BIM and every BIMBY, the small single-job helpers. A new BIMBY follows them from its first version.

## When it does not know, it asks, then remembers

1. **Answer from what is kept.** Look in what you were told and what the vault holds first. Code before a model.
2. **Never guess about the person's own world.** How their programs run, where their things are, what happened to them: a model or a web page cannot know these. Do not make one up.
3. **Say "I don't know" plainly, and ask.** Ask once, in plain words, what you need. Offer **skip** or **cancel**.
4. **Keep the answer.** The next line is the answer. Keep it with the question it answers, so the same question, or one worded a bit differently, gets an answer from it in code next time.
5. **Ask once.** A question that was answered is never asked again. "idk", "skip" or "cancel" keeps nothing, and BIM may ask again later.
6. **Show where an answer came from.** "You told me on Nov 30:" or a route chip, so a wrong memory is easy to find and fix.
7. **General questions are different.** "What's the command to unzip a file?" is not about the person, so the chat lane or the web may answer it. A question about "a", "an", "any" or "some" thing is general. A question that names a thing of theirs is not.

## Where this is built

- **Commands BIMBY** (`lib/commands-bimby/`): a run or command question with no saved command ("what is the cmd for running stem sampler") says it does not know, asks for the paste, and saves it. The terminal `bim` tool reads the same list.
- **Ask flow, unsure** (`lib/ingest/bim-chat.ts` `answerLine`): "I don't know. … Do you know?" The answer is logged, and since 2026-11-29 it is also kept as a note fact under the question (`askedNote` in `lib/ingest/bim-facts.ts`). The `fact` lane answers that question next time, with no model.
- **Told facts** (`lib/ingest/bim-facts.ts`): a moment that has passed says "I don't know. If you check and let me know, I'll remember!"
- **People** (`lib/ingest/apply-tell.ts`): "When do you remember last seeing Marilyn?" files the answer as Last seen.

**Why:** on 2026-11-29 "what is the cmd for running stem sampler" had no "?". The router model called it a correction, and it was logged. It should have been asked back.

**Planned:** a check in the BIMBY blueprint (`lib/agents/adapters/`) that every BIMBY has a don't-know reply and a place to keep the answer. Kept answers are on this device only (`bimchat-facts`), except commands, which are in the vault.
