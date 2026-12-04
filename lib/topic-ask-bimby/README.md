# `lib/topic-ask-bimby/` — The Topic BIMBY

_Last mapped: 2026-12-03._

Talks about a part of the Docs text network: one topic, a gap between two,
a few picked words, or the whole network. The view is
`components/Docs/topic-ask.tsx` (**Ask** in the Network face). This is the
Docs first cut of the Cloud BIMBY in `docs/TEXT_NETWORK_PLAN.md` §6.

The prompt follows the InfraNodus plugin's shape (ideas only, no code
copied): each topic in focus as `[topic N]: top words; word–word links; its
strongest paragraph` (`topicLine`), a gap as two lines joined by `and`, then
the paragraphs that carry the most of the focus, numbered `S1…` with their
page. For the whole network each topic gets a turn, so none is left out.
The modes are starter questions: summarize what is known, what is open,
develop, what is left out, bridge a gap, and a free question.

## Files

| File | Purpose |
|------|---------|
| `ask.ts` | Pure. `topicFocus`, `gapFocus`, `wordsFocus`, `allFocus`; `topicFacts` (strongest paragraphs within a budget, secret pages marked); `graphText`; `topicAskPrompt`; `checkReply` (unknown cites dropped, five ideas at most); `scriptAnswer`; `starterQuestions`. |
| `run.ts` | `askTopic`: local model via `chatCrew` / `ollamaCall`, temperature 0.3, code answer on any failure. Secret paragraphs are left out of the prompt; if nothing else is left only code answers. Threads per focus key on `brain2-topic-ask-threads` (40 lines, 60 threads). |
| `save.ts` | `saveTopic` makes or updates a `topic` item (`lib/topic-types.ts`), found again by its sorted top words, linked `about` each source page. `saveTopicNote` appends an answer, its ideas and the cited page titles to the item's markdown body under a dated heading. |
| `topic-ask.test.ts` | Focus keys, round-robin facts, secret marking, prompt shape, reply check, model and code answers, threads, saving and updating topic items. |

## Choices

- A reply carries a short **name** for the topic. It becomes the topic
  item's title on first save; the top words stay on the item as `topicWords`.
- **Planned:** the quote-or-drop check from `lib/graph-bimby/llm.ts`, the
  plan card that sorts ideas into items, and the same BIMBY on the BIM GRAPH
  IDEAS lens.
