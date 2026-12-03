<!-- Part of `components/Home/Habits/README.md`. Its Sections list names every part. -->

## Habit types (`TaskType`)

| Type | Input | Done when |
|------|-------|-----------|
| Boolean | LED lamp (same as a checkbox) | Lamp on |
| Goal / Time / Count | Number | Value ≥ `task.goal` |
| Text | Inline field, or a larger editor when the cell already has text | Non-empty text |
| Climb (`INCREMENTAL`) | Number vs a derived target | See cadences below |

### Climb cadences (`incrementalData.cadence`)

Configured in Add/Edit → **Climb**. One metric per habit. Logs persist as **`TaskCompletion.value`** (same field as Goal). Legacy `incrementalValues` maps are still read.

| Cadence | Example | Grid | Target | Week % | When the target rises |
|---------|---------|------|--------|--------|------------------------|
| **Weekly +** | Meditate *n* minutes | `logged / this week's goal` | Fixed for the whole week, starting at `startValue` | Sum of daily logs / (week goal × 7), capped at 100% | Next **Monday**, only if the previous week had **≥ 4 days** at or above that week's goal. Overshooting a day still counts as one hit. |
| **Daily +** | Chess rating +10 | `score / (last log + increment)` | Last **logged** score + `increment` | Week gain / (`increment` × 7), capped at 100% | Any log (including a drop) becomes the next day’s base. A skipped day keeps the previous base. Completing the day requires `log ≥ last log + increment`. |

Add/Edit fields for Climb: **Weekly +** / **Daily +**, starting value, increment, optional unit. `startedOn` is stored as a local `YYYY-MM-DD` so weekly bumps walk from a known week 0.

Default seeds: chess match and puzzle as separate **Daily +** habits; meditate as **Weekly +** (+1 min after 4+ days). Persist v3 splits the old combined chess habit.
