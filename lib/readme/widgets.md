<!-- Part of `lib/README.md`. Its Sections list names every part. -->

## Widgets (`lib/widgets/`)

_Last mapped: 2026-10-20_

The model behind the Visual dashboard on Home. A **kind** is the app (Points, Countdown, Language study). An **installed copy** is one instance of it on the dashboard, with its own settings. Plan: [`docs/WIDGETS_REDESIGN.md`](../../docs/WIDGETS_REDESIGN.md). The React side is in [`components/Home/README.md`](../../components/Home/README.md#visual-dashboard).

| File | Purpose |
|------|---------|
| `types.ts` | `WidgetKind` (the manifest), `WidgetCopy` (`id`, `kind`, `key?`, `title`, `hidden`, `lamp`, `daySource`, `showFoot`, `settings`, `settingsVersion`, `guideSeen`, `installedAt`), sizes (`1x1` … `3x2`, `1x3`; Milled adds `auto`), lamps (`phosphor`, `blue`, `violet`, `white`; no amber), day sources (`dashboard`, `clock`, `viewed`), and the settings field schema (choice, toggle, text). |
| `kinds.ts` | The 19 built-in kinds: `name`, `group`, `version`, `installs` (`once` / `perKey` / `many`), `keyLabel`, Dash `sizes` and `defaultSize`, `milledSize`, `startsShowing`, `settings`, `gallery` (`what`, `how[]`, `useful`, `preview`), optional `guide[]`, and `hasSetup`. Kind ids are the old strip ids, so Countdown is `daysuntil` and Language study is `vocab`. `registerWidgetKind` takes `user:<slug>` ids only. `sanitizeWidgetSettings` cleans known fields and keeps unknown ones, so a newer build's setting survives. `snapWidgetSize`, `sizeLabel`. |
| `dashboard.ts` | Pure dashboard logic. `dashboardFromLegacy` is the migration: one copy per old id, one Countdown copy per mark, one Language study copy per Vocab language (only the active one shows; English is native, the rest studied; the old level maps to CEFR). `legacyViewOf` / `applyLegacyView` are the mirror. `reconcileCountdowns` and `reconcileLanguages` keep copies in step with marks and languages. `installBlocker` enforces the install rule. `withCopy`, `withoutCopy`, `moveInOrder`, `stepInOrder`, `sanitizeDashboard` (unknown kinds go to `unknown[]`, never dropped). |
| `dashboard-store.ts` | `useDashboardStore`, key `brain2-home-dashboard`, persist v1. Fields: `copies`, `unknown`, `style`, `dash` and `milled` layouts (`order` + `sizes`), `legacy` (the old order and hidden, read-only), `migrated`. Actions: `ensureReady`, `setStyle`, `hideCopy`, `showCopy`, `moveCopy`, `stepCopy`, `resizeCopy`, `updateCopy`, `updateCopySettings`, `markGuideSeen`, `installCopy(kind, {key, title, settings, hidden, after})`, `removeCopy`, `resetToLegacy`, `resetDashboard`. Every change also writes order and hidden to `brain2-home-widgets`. It follows the old strip, Countdown, and Vocab stores. A vault with a saved strip lands on Milled; a fresh one on Dash. Backed up as `home-dashboard` in `data/backup.ts`. |
| `language-levels.ts` | CEFR levels A1–C2 with labels and notes, `vocabLevelForCefr` (the word pool a level reads), `cefrFromVocabLevel` (the migration's guess), and `LANGUAGE_EXAMS`: the real exam each language's placement quiz follows (DELF / DALF, DELE, CELI, Goethe-Zertifikat, JLPT, HSK, Cambridge English) and its level names. |

Tests: `dashboard.test.ts` (old strip fixtures v1–v10, Countdown and Vocab migration, install rules, round trip).
