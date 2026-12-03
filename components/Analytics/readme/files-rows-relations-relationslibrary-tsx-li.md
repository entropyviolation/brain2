<!-- Part of `components/Analytics/README.md`. Its Sections list names every part. -->

## Files

| File | Purpose |
|------|---------|
| `relations/RelationsLibrary.tsx` | _Last mapped: 2026-10-16._ Relations tab ([`LINKS_REDESIGN.md`](../../../docs/LINKS_REDESIGN.md) L2.1): by family or tree, scope, usage, origin. A row opens `RelationSheet.tsx` (L2.2: parent, reciprocity, traits, phrases, description, usage; built-ins write `relationOverrides`; merge as alias with undo, L2.3). Views: `RelationSchematic.tsx` (L2.4), `RuleEditor.tsx` (L3.5, dry run), `GraphInbox.tsx` (L8.1–8.2: snapshot export, proposal import, accept through `commitItemDraft`). |
| `ListsAreasView.tsx` | _Last mapped: 2026-10-23._ Size / rate / Areas modes, HHI + Gini, sortable list ledger. See [`library-lists-areas.md`](../../../docs/analytics/library-lists-areas.md). |
| `AttributesView.tsx` | _Last mapped: 2026-10-23._ Typed attribute histograms, tile table with fill rate, numeric summary, bins. Not a chart builder. See [`library-attributes.md`](../../../docs/analytics/library-attributes.md). |
| `LibraryCuts.tsx` | _Last mapped: 2026-10-23._ Tags (treemap, UpSet, tag pairs), Stages (step heights, median age), Weight (importance × load quadrant). Docs: [`library-tags.md`](../../../docs/analytics/library-tags.md), [`library-stages.md`](../../../docs/analytics/library-stages.md), [`library-weight.md`](../../../docs/analytics/library-weight.md). |
| `library/library-kit.tsx` / `library/library-stats.ts` / `library/library-views.css` | Shared Library plates (search, slider, ledger table, quadrant grid, step heights), pure math (summary, Shannon, Spearman, tag pairs, cross-tab, stage steps, area rollup, bins), and their skin. |
