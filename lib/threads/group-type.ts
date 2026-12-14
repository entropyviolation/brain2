/**
 * lib/threads/group-type.ts — The Group item type: a band, a crew, a team, a club
 *
 * Not built in. It is added the first time you say "keep <name> as a band" (`run.ts`), so a person with no groups
 * never sees it. Members are people with a `member-of` link to it (`lib/person-relations.ts`); the part each plays
 * stays in their own words on their page, where the Threads reader finds it (`group.ts`).
 */

import type { ItemTypeDefinition } from "@/lib/types"
import { GROUP_KIND_ATTR, GROUP_TYPE_ID } from "./group"

export function groupTypeDefinition(): ItemTypeDefinition {
  return {
    id: GROUP_TYPE_ID,
    name: "Group",
    pluralName: "Groups",
    itemLabel: "group",
    description: "People who do something together: a band, a crew, a team, a club. Members link to it with member-of.",
    builtin: false,
    color: "#5b7a8c",
    attributes: [{ id: GROUP_KIND_ATTR, name: "Kind", type: "string" }],
    displayedAttributes: [GROUP_KIND_ATTR],
  } as ItemTypeDefinition
}
