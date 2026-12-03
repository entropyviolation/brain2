# `lib/list-import/` — file to list items

_Last mapped: 2026-12-01_

Pure code behind Lists **Import** (toolbar, new list) and **Import Items** (inspector, into the open list). The wizard is `components/Lists/dialogs/ImportWizardDialog.tsx`. The writes are in `components/Lists/hooks/useListsImport.ts`.

## Files

| File | Job |
| --- | --- |
| `parse.ts` | `parseImportFile` reads JSON, JSON Lines, CSV, TSV, and Excel into records. A record maps a dotted path to its string values. Nested objects flatten (`ddc.code`), arrays of objects share a path (`authors.fl`), and numeric-key objects read as arrays. JSON roots: an array, an object of objects keyed by id (LibraryThing), or an object holding one array. |
| `plan.ts` | `inferImportFields` (type per path), `guessNamePath`, `suggestTargets` (Item name, an existing attribute by alias or name, Skip for known noise, else a new attribute), `coerceImportValue` (numbers out of text, inches to cm, pounds to kg), `matchRows` (ISBN or EAN, then title, then short title; each item claimed once), and `buildImportPlan` (new attributes, creates, merges with a fill or overwrite policy). |
| `list-import.test.ts` | LibraryThing shape, JSON roots, types, Book aliases, units, matching, and the plan. |

## Behavior

- Book aliases: `authors.fl` → Author, `originalisbn` → ISBN, `pages` → Page count, `height` / `length` / `thickness` → Height / Width / Thickness (cm).
- Skipped at first: LibraryThing sort and id codes, `primaryauthor` (a duplicate of Authors), and `format.code`. Every choice is editable in the wizard.
- A new attribute whose name clashes with an existing one is suggested as `<name> (import)`.
- Two fields mapped to one attribute: the first filled one wins.
- Merge never renames an item. With **Fill empty fields only**, a filled value stays.
