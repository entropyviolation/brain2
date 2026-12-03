# `lib/graph-bimby/`: the Graph BIMBY

_Last mapped: 2026-12-01_

The **Graph BIMBY** handles one job: you click something on BIM's **GRAPH** tab and tell BIM about it in plain words. It turns what you say into **proposed** changes to that item and the items around it. **Nothing is saved until you Accept.**

## How you use it

1. On GRAPH, click a node. The inspector now has **Tell BIM about this ↵** below **Ask BIM about this ↵**. It works on any item: a person, a project, a plain item, a place.
2. The compose well gets `Tell BIM about Lynn Margulis: ` and CHAT opens. Type what you know and send. The node's id is kept (`target.ts`), so two items with the same name are never mixed up.
3. BIM answers with a plan card (the same card, store and accept queue as the Dump, Social and Report BIMBIES, `components/Bim/report-card.tsx`).
4. Back on GRAPH, every change still waiting shows as a **dashed node** on a dashed edge from the center, labeled with what it would add ("proposed: lives in"). Click one to see why, then **Accept ✓** or **reject** there. An accepted change becomes the real node it wrote.

**Groups.** Shift-click (or Cmd-click) items to pick several. A strip shows "GROUP · N picked" and a **Tell BIM about these ↵** key. The lead joins the names with ` + `. A group card puts the note on every item. It also reads the shared plans, considerations and facts ("they are …"), and proposes a **list** that holds them all.

**Days.** On a date node (a deadline, a scheduled day, a day you saw someone), **Tell BIM about this day ↵** writes `day log for 2026-11-20: `. The Day Log BIMBY keeps the words in that day's log, word for word, and rebuilds it (`lib/day-log-bimby/`).

## Without the GRAPH key: telling BIM about someone in plain words

_2026-12-01:_ "there is only one Carl, Carl Jung, my boyfriend who i met on June 6th 2021 and have been dating ever since, we were moved in together by the 4th of July that year. And we live together currently. He is the lead singer in a band called Foxtide." came back as `Logged: …` plus "Noted on today's Tracking: dating ever, 1 h". Nothing reached Carl's page, and the bare "Carl" stub kept the Texts BIMBY asking "Which one?".

Now the lane `person-tell` (`person-tell.ts`, before `social`) takes a plain statement about one person you know and builds the same card as the GRAPH key. It takes the line only when:

- it is not a question;
- it names exactly one known person by a whole name or nickname. A stub whose every name is a name of a richer person ("Carl" beside "Carl Jung", nickname Carl) folds into that person (`isTwinOf`, the rule `collapseSameName` already used). "Hugh Carl Friend" is not a second Carl;
- it says something for their page: a relation, a kin link, a date met, "there is only one X", an address, contact details, a birthday, a shared life ("we live together"), or a stable fact ("is the lead singer …", "works at …") with no day or clock in it. A day you saw them or a to-do alone is left to the other lanes.

The line above gives: the note word for word, **MET** 2021-06-06 (exact, so no longer estimated), three **FACT**s ("You and Carl moved in together by July 4, 2021", "You and Carl live together currently", "Carl is the lead singer in a band called Foxtide"), and **MERGE** "Carl" into Carl Jung. "Boyfriend" is not proposed again because the page already says it. Chip: `PERSON · tell · code`. The Passing BIMBY skips PERSON and GRAPH cards.

**Twins and merge.** On any person card (GRAPH key or plain words), the subject's twins are proposed as one **MERGE** change. Accept runs `applyItemMerge` (`lib/item-merge.ts`): every note, link, phone and Instagram is kept on the subject, links that pointed at a twin point at the subject, and the twin is tombstoned. One undo takes it back. "There is only one Carl" says so in the reasoning.

## What it reads

The example "Lynn Margulis is my boyfriend Carl Jung's biological mother. She is a former social worker and currently a remote therapist. She lives at 245463463 wallaby way. etc etc" gives:

| Card | Kind | Accept writes |
|------|------|---------------|
| NOTE | `item-note` | The whole message on Lynn's Notes log (`noteLog`), dated now. Always proposed, so nothing you said is lost |
| RELATION | `kin` | A `mother-of` link from Lynn to Carl (`lib/person-relations.ts` seeds). It shows on both graphs and Links tabs. The other person is made in People I Know when new. An existing link is not proposed again |
| TO YOU | `relation` | Relation field "boyfriend's biological mother" when it is blank. With a seed picked, a link to the self person too |
| FACT | `fact` | "Lynn is a former social worker and currently a remote therapist" as a new line in the person's **Notes** attribute (standing notes on the person page). On a non-person item it goes in `notes` |
| PLACE | `place` | A **Location** item (`lib/location-types.ts`, kind Home, the Address attribute) found by address or made, linked `lives-in` from Lynn, and `personProfile.address`. A replaced address goes on the Notes log |

Other reads:

| Said | Kind | Accept writes |
|------|------|---------------|
| "Saw her at Thanksgiving and she made me mad" | `seen` (SEEN) | A `personProfile.interactions` row with `saw: true` on that day, with the sentence, so Last seen moves. Holidays (Thanksgiving, Christmas, Easter …) and every `findDay` phrase are read. Past tense takes the last one |
| "She wants me to send my Christmas list ASAP" | `todo` (TO DO) | "Send my christmas list to Lynn" on today's To Do (this week with no hurry said), linked `about` Lynn. When an open task is already about it ("Send Lynn Christmas list"), the change is an `amend` of that task instead (the Dump BIMBY's writer) |
| On a project: "Next step is to book the venue" | `step` (PART) | A child item of the project, in its lists. Today's To Do when ASAP |
| "Thinking about moving it to spring", "not sure whether …" | `consider` (CONSIDER) | A dated "Considering: …" row on the Notes log |
| "Her birthday is March 3" | `birthday` | The Social BIMBY's writer: set when blank, never overwritten |
| "Her number is …", "ig @…", an email | `contact` (CONTACT) | Phones (and the Phone Number attribute), Instagram (`addInstagramToPerson`), `personProfile.emails` |
| A group | `group` (GROUP) | A new list (or the one with that name) holding every item |
| "my boyfriend who I met on June 6th 2021" | `met` (MET) | `personProfile.dateMet`; estimated only when said loosely ("around", a bare year) |
| "Carl Jung, my boyfriend", "my boyfriend Carl" | `relation` (TO YOU) | The Relation field, only when it differs from what is there |
| "we moved in together by the 4th of July that year", "we live together" | `fact` (FACT) | "You and Carl …", with "that year" read from the year said earlier and the day written out |
| "there is only one Carl" | `merge` (MERGE) | The twin items folded into the subject (above) |

A sentence the rules cannot read is kept in the note only. The card's trace lists those sentences.

## LLM on

The rules read first. With LLM on, the sentences the rules left go to one schema-bound call on the crew's `extract` ladder (`llm.ts`). Each read must quote words from that sentence, or it is dropped. A relation needs a word `relationWord` knows and a person named in the sentence. Groups skip the model. With no model, the card holds the rules' reads.

## Flow

- **Lane** `graph-tell` in `CHAT_LANES` (`lib/ingest/bim-lanes.ts`), second, right after `handoff`. The explicit lead names its item, so no shape lane (dump, social, fact) should take the words first. Body in `lib/ingest/bim-chat.ts`.
- A lead whose name matches no item gets "I can't find “X” in Brain2" and nothing is filed.
- Graph: `lib/memory-graph/build.ts` now draws a person's address (`place` node, unless a linked Location already says it) and the days you saw them (date nodes). It shows the address, last seen, a Location's address and the standing notes in the inspector. Date nodes carry `day`. Location items are `place` nodes.

## Files

| File | Role |
|------|------|
| `parse.ts` | Pure. `parseTellLead` (one name or `A + B`), `tellLead`, `sentences`, `dayIn` (holidays + `findDay`; a `find`, not a for-of with an early return, which Turbopack in Next 15.2 bundled with `findDay` unbound), `readAbout` |
| `plan.ts` | Pure. `buildGraphPlan`: the card from the reads and a snapshot (people, open tasks, the subject's address, relation and links) |
| `ghosts.ts` | Pure. `withProposals` (waiting changes as `proposal` nodes on the center), `waitingFor` |
| `llm.ts` | `readsFromModel` (pure check against the sentences), `readWithModel` |
| `apply.ts` | One writer per kind, by item id, one undo step each. `lib/report-bimby/apply.ts` sends the eleven kinds here |
| `target.ts` | `useGraphTellTarget`: the ids the GRAPH key named |
| `person-tell.ts` (+ `.test.ts`, `.store.test.ts`) | Pure. `findPersonTold` (the plain-words lane's check), `peopleNamed`, `isTwinOf`, `twinsOf`. The store test sends the Carl line through BIM chat and accepts every change |
| `run.ts` | `tryGraphTell`: lead → items → card → `useReportStore`. `tryPersonTell`: the same card from plain words. Both call `propose`, which also finds the twins |
| `graph-bimby.test.ts` | The Lynn example, Thanksgiving, contact, project parts, considerations, groups, ghosts, the model check |

## Limits and Planned

- Rules read one subject per sentence. "She and Carl went …" is a note, not a link between them.
- Two people with names the other lacks stay two; only a stub whose every name the subject already has is a twin. **Planned:** a "same person?" ask for near-twins (same first name, one with a last name the other lacks).
- The band in "lead singer in a band called Foxtide" is a fact, not yet a link to a Foxtide item. **Planned:** a `member-of` link when an item of that name exists.
- **Planned:** proposed nodes drawn on the far item for a relation (today they hang off the center), a day subject that reads into Tracking as well as the Day Log, telling about a list node, and a phone GRAPH.

Test: `npx vitest run --exclude ".claude/**" lib/graph-bimby`
