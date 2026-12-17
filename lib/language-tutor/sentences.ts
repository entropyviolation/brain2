/**
 * lib/language-tutor/sentences.ts — The daily twenty
 *
 * Twenty sentences, written with no help. Then a correction. Then each
 * sentence is rewritten while that correction stays hidden. When every
 * rewrite has a grade, the day can become a lesson. Pure: the view owns
 * the items, this file only says what may be shown.
 */

export const TWENTY = 20

export type SentenceRow = {
  n: number
  draft: string
  correction: string
  note: string
  draftGrade: number | null
  retry: string
  /** True while this sentence is being rewritten. The correction stays hidden. */
  hiding: boolean
  retryGrade: number | null
  review: string
}

export type TwentyPhase = "write" | "correct" | "retry" | "lesson"

export type RowMode = "draft" | "corrected" | "retry" | "graded"

export function emptyRow(n: number): SentenceRow {
  return {
    n,
    draft: "",
    correction: "",
    note: "",
    draftGrade: null,
    retry: "",
    hiding: false,
    retryGrade: null,
    review: "",
  }
}

export function blankTwenty(): SentenceRow[] {
  return Array.from({ length: TWENTY }, (_, i) => emptyRow(i + 1))
}

/** Saved rows land on their number. Anything outside 1–20 is dropped. */
export function mergeTwenty(saved: SentenceRow[]): SentenceRow[] {
  const rows = blankTwenty()
  for (const row of saved) {
    if (row.n < 1 || row.n > TWENTY) continue
    rows[row.n - 1] = { ...emptyRow(row.n), ...row, n: row.n }
  }
  return rows
}

export function draftsReady(rows: SentenceRow[]): boolean {
  return rows.length === TWENTY && rows.every((row) => row.draft.trim().length > 0)
}

export function correctionsReady(rows: SentenceRow[]): boolean {
  return rows.length === TWENTY && rows.every((row) => row.correction.trim().length > 0)
}

export function phaseOf(rows: SentenceRow[]): TwentyPhase {
  if (!draftsReady(rows)) return "write"
  if (!correctionsReady(rows)) return "correct"
  if (rows.some((row) => row.retryGrade == null)) return "retry"
  return "lesson"
}

export function clampGrade(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.max(0, Math.min(100, Math.round(value)))
}

/** What one row may show. During the write phase the page shows none of this. */
export function rowView(row: SentenceRow): { showCorrection: boolean; showDraftGrade: boolean; showReview: boolean; mode: RowMode } {
  if (row.retryGrade != null) {
    return { showCorrection: true, showDraftGrade: row.draftGrade != null, showReview: true, mode: "graded" }
  }
  if (row.hiding) {
    return { showCorrection: false, showDraftGrade: false, showReview: false, mode: "retry" }
  }
  if (row.correction.trim()) {
    return { showCorrection: true, showDraftGrade: row.draftGrade != null, showReview: false, mode: "corrected" }
  }
  return { showCorrection: false, showDraftGrade: false, showReview: false, mode: "draft" }
}

/** The write phase never shows a correction, even if one was saved. */
export function correctionVisible(rows: SentenceRow[], n: number): boolean {
  if (phaseOf(rows) === "write") return false
  const row = rows.find((item) => item.n === n)
  return Boolean(row && rowView(row).showCorrection)
}

export function applyCorrections(
  rows: SentenceRow[],
  items: { n: number; correction: string; note: string; grade: number }[],
): SentenceRow[] {
  const by = new Map(items.map((item) => [item.n, item]))
  return rows.map((row) => {
    const item = by.get(row.n)
    if (!item || !item.correction.trim()) return row
    if (row.hiding || row.retryGrade != null) return row
    return {
      ...row,
      correction: item.correction.trim(),
      note: item.note.trim(),
      draftGrade: clampGrade(item.grade),
    }
  })
}

/** Start a rewrite. The correction is hidden and the previous rewrite is cleared. */
export function beginRetry(rows: SentenceRow[], n: number): SentenceRow[] {
  return rows.map((row) =>
    row.n === n && row.correction.trim() && row.retryGrade == null ? { ...row, hiding: true, retry: "", review: "" } : row,
  )
}

export function setRetry(rows: SentenceRow[], n: number, text: string): SentenceRow[] {
  return rows.map((row) => (row.n === n && row.hiding && row.retryGrade == null ? { ...row, retry: text } : row))
}

export function applyRetryGrade(rows: SentenceRow[], n: number, grade: number, review: string): SentenceRow[] {
  return rows.map((row) => {
    if (row.n !== n || !row.hiding || !row.retry.trim()) return row
    return { ...row, hiding: false, retryGrade: clampGrade(grade), review: review.trim() }
  })
}
