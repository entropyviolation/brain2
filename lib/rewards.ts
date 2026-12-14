/**
 * lib/rewards.ts — Rewards points: programs, credits to verify, perks to use
 *
 * Pure reads over three Item lists the Rewards template makes
 * (`lib/packages/golden/rewards.json`):
 *   - Programs : one rewards account each (airline, hotel, card, store).
 *   - Credits  : points you expect to land (a flight, a purchase) until posted.
 *   - Perks    : card credits and certificates that reset or run out.
 *
 * No store, no network, no clock: every function takes `today` as
 * "YYYY-MM-DD". The Rewards desk (`components/Modules/workspace/rewards/`)
 * writes through `task-store`.
 *
 * A password is never an attribute. A program keeps the login page, the
 * username, and where the password lives (a password manager entry).
 */
import type { AttributeValue, Task } from "@/lib/types"

/** Attribute ids on the Programs list. Same ids as the golden JSON. */
export const PROGRAM_ATTR = {
  kind: "kind",
  balance: "balance",
  unit: "unit",
  cpp: "cpp",
  member: "member",
  tier: "tier",
  loginUrl: "loginUrl",
  username: "username",
  passwordWhere: "passwordWhere",
  expires: "expires",
  expiryRule: "expiryRule",
  checkedOn: "checkedOn",
} as const

export const CREDIT_ATTR = {
  program: "program",
  expected: "expected",
  earnedOn: "earnedOn",
  postBy: "postBy",
  posted: "posted",
  reference: "reference",
} as const

export const PERK_ATTR = {
  program: "program",
  value: "value",
  resets: "resets",
  dueBy: "dueBy",
  usedOn: "usedOn",
} as const

export type PerkReset = "Monthly" | "Quarterly" | "Semiannual" | "Annual" | "Once"

export interface RewardsProgram {
  id: string
  name: string
  kind: string
  balance: number | null
  unit: string
  /** Cents one point is worth when redeemed well. */
  cpp: number | null
  member: string
  tier: string
  loginUrl: string
  username: string
  passwordWhere: string
  expires: string | null
  expiryRule: string
  checkedOn: string | null
}

export interface RewardsCredit {
  id: string
  title: string
  program: string
  expected: number | null
  earnedOn: string | null
  postBy: string | null
  posted: boolean
  reference: string
}

export interface RewardsPerk {
  id: string
  title: string
  program: string
  value: number | null
  resets: PerkReset
  dueBy: string | null
  usedOn: string | null
}

/** How many days ahead counts as soon, and how old a balance check may get. */
export const REWARDS_WINDOWS = {
  pointsExpire: 60,
  perkDue: 14,
  staleCheck: 30,
  /** A credit with no post-by date is late after this many days. */
  creditGrace: 30,
} as const

// ---- reading items ----------------------------------------------------------

function text(v: AttributeValue | undefined): string {
  if (v == null) return ""
  if (typeof v === "string") return v.trim()
  if (typeof v === "number" || typeof v === "boolean") return String(v)
  return ""
}

function num(v: AttributeValue | undefined): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v
  if (typeof v === "string" && v.trim()) {
    const n = Number(v.replace(/[$,\s]/g, ""))
    return Number.isFinite(n) ? n : null
  }
  return null
}

function day(v: AttributeValue | undefined): string | null {
  const s = text(v)
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null
}

function title(t: Task): string {
  return (t.title || t.description || "").trim()
}

const RESETS: PerkReset[] = ["Monthly", "Quarterly", "Semiannual", "Annual", "Once"]

export function readProgram(t: Task): RewardsProgram {
  const a = t.attributes ?? {}
  return {
    id: t.id,
    name: title(t),
    kind: text(a[PROGRAM_ATTR.kind]),
    balance: num(a[PROGRAM_ATTR.balance]),
    unit: text(a[PROGRAM_ATTR.unit]) || "points",
    cpp: num(a[PROGRAM_ATTR.cpp]),
    member: text(a[PROGRAM_ATTR.member]),
    tier: text(a[PROGRAM_ATTR.tier]),
    loginUrl: text(a[PROGRAM_ATTR.loginUrl]),
    username: text(a[PROGRAM_ATTR.username]),
    passwordWhere: text(a[PROGRAM_ATTR.passwordWhere]),
    expires: day(a[PROGRAM_ATTR.expires]),
    expiryRule: text(a[PROGRAM_ATTR.expiryRule]),
    checkedOn: day(a[PROGRAM_ATTR.checkedOn]),
  }
}

export function readCredit(t: Task): RewardsCredit {
  const a = t.attributes ?? {}
  return {
    id: t.id,
    title: title(t),
    program: text(a[CREDIT_ATTR.program]),
    expected: num(a[CREDIT_ATTR.expected]),
    earnedOn: day(a[CREDIT_ATTR.earnedOn]),
    postBy: day(a[CREDIT_ATTR.postBy]),
    posted: a[CREDIT_ATTR.posted] === true,
    reference: text(a[CREDIT_ATTR.reference]),
  }
}

export function readPerk(t: Task): RewardsPerk {
  const a = t.attributes ?? {}
  const r = text(a[PERK_ATTR.resets]) as PerkReset
  return {
    id: t.id,
    title: title(t),
    program: text(a[PERK_ATTR.program]),
    value: num(a[PERK_ATTR.value]),
    resets: RESETS.includes(r) ? r : "Once",
    dueBy: day(a[PERK_ATTR.dueBy]),
    usedOn: day(a[PERK_ATTR.usedOn]),
  }
}

// ---- dates ------------------------------------------------------------------

/** "YYYY-MM-DD" for a moment in local time. */
export function localDay(ms: number): string {
  const d = new Date(ms)
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function toUtc(d: string): number {
  const [y, m, dd] = d.split("-").map(Number)
  return Date.UTC(y, m - 1, dd)
}

function fromUtc(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10)
}

/** Whole days from `from` to `to` (negative when `to` is earlier). */
export function daysBetween(from: string, to: string): number {
  return Math.round((toUtc(to) - toUtc(from)) / 86_400_000)
}

export function addDays(d: string, n: number): string {
  return fromUtc(toUtc(d) + n * 86_400_000)
}

/** Last day of the month that is `months` after `d`'s month. */
function monthEnd(d: string, months = 0): string {
  const [y, m] = d.split("-").map(Number)
  return fromUtc(Date.UTC(y, m - 1 + months + 1, 0))
}

function monthsIn(r: PerkReset): number {
  switch (r) {
    case "Monthly":
      return 1
    case "Quarterly":
      return 3
    case "Semiannual":
      return 6
    case "Annual":
      return 12
    default:
      return 0
  }
}

/** First day of the calendar period (month, quarter, half, year) holding `today`. */
function calendarPeriodStart(today: string, r: PerkReset): string {
  const [y, m] = today.split("-").map(Number)
  const len = monthsIn(r)
  const startMonth = Math.floor((m - 1) / len) * len
  return fromUtc(Date.UTC(y, startMonth, 1))
}

/**
 * The period a perk is in today: when it started and when it must be used by.
 * A dated perk that resets rolls its due date forward by whole periods until
 * it is today or later. An undated one uses calendar periods. "Once" never
 * rolls.
 */
export function perkPeriod(p: RewardsPerk, today: string): { start: string | null; dueBy: string | null } {
  const len = monthsIn(p.resets)
  if (len === 0) return { start: null, dueBy: p.dueBy }
  if (!p.dueBy) {
    const start = calendarPeriodStart(today, p.resets)
    return { start, dueBy: monthEnd(start, len - 1) }
  }
  let due = p.dueBy
  let guard = 0
  while (due < today && guard++ < 600) due = shiftMonths(due, len)
  return { start: addDays(shiftMonths(due, -len), 1), dueBy: due }
}

/** Same day-of-month `n` months on, clamped to that month's last day. */
function shiftMonths(d: string, n: number): string {
  const [y, m, dd] = d.split("-").map(Number)
  const last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate()
  return fromUtc(Date.UTC(y, m - 1 + n, Math.min(dd, last)))
}

/** Used in the period it is in today. */
export function perkUsed(p: RewardsPerk, today: string): boolean {
  if (!p.usedOn) return false
  const { start } = perkPeriod(p, today)
  return start == null ? true : p.usedOn >= start
}

// ---- value ------------------------------------------------------------------

/** Dollars a program's balance is worth at its cents-per-point, or null. */
export function programValue(p: RewardsProgram): number | null {
  if (p.balance == null || p.cpp == null) return null
  return Math.round(p.balance * p.cpp) / 100
}

export interface RewardsTotals {
  programs: number
  /** Dollars across programs that have a balance and a cents-per-point. */
  value: number
  /** Programs with a balance but no valuation. */
  unvalued: number
  pendingPoints: number
  perkValueOpen: number
}

export function rewardsTotals(
  programs: RewardsProgram[],
  credits: RewardsCredit[],
  perks: RewardsPerk[],
  today: string,
): RewardsTotals {
  let value = 0
  let unvalued = 0
  for (const p of programs) {
    const v = programValue(p)
    if (v != null) value += v
    else if (p.balance != null && p.balance > 0) unvalued++
  }
  const pendingPoints = credits.filter((c) => !c.posted).reduce((s, c) => s + (c.expected ?? 0), 0)
  const perkValueOpen = perks
    .filter((p) => !perkUsed(p, today) && perkPeriod(p, today).dueBy != null && perkPeriod(p, today).dueBy! >= today)
    .reduce((s, p) => s + (p.value ?? 0), 0)
  return { programs: programs.length, value: Math.round(value * 100) / 100, unvalued, pendingPoints, perkValueOpen }
}

// ---- transfer check ---------------------------------------------------------

/**
 * When moving flexible points (a card's points) into an airline or hotel
 * program pays off. Transfers are one-way, so the check needs one real award
 * you found: its price in the partner's points, the cash price of the same
 * trip, and the taxes the award still charges.
 */
export const TRANSFER_RULES = {
  /** Worth it when the award beats the source's cents per point by this much. */
  goodMargin: 1.25,
  /** Source with no cents per point: one cent, what card points cash out at. */
  floorCpp: 1,
  /** Cards move points in blocks of this many. */
  step: 1000,
} as const

export interface TransferInput {
  from: RewardsProgram
  /** Award price in the partner's points. */
  awardPoints: number
  /** Cash price of the same trip, in dollars. */
  cashPrice: number
  /** Taxes and fees the award still charges, in dollars. */
  taxes?: number
  /** Transfer bonus on now, as a percent (30 = 30% more partner points). */
  bonusPct?: number
  /** Partner points per source point (1 for most card transfers). */
  ratio?: number
}

export type TransferVerdict = "good" | "fair" | "poor" | "short"

export interface TransferResult {
  verdict: TransferVerdict
  /** Source points to move, rounded up to whole blocks. */
  sourcePoints: number
  /** Cents each source point gets on this award. */
  cents: number
  /** The source's cents per point the award has to beat. */
  baseline: number
  /** Source points the bonus saves. */
  bonusSaves: number
  lines: string[]
}

function blocks(n: number): number {
  return Math.ceil(n / TRANSFER_RULES.step) * TRANSFER_RULES.step
}

export function transferCheck(input: TransferInput): TransferResult | null {
  const { from, awardPoints, cashPrice } = input
  const taxes = input.taxes ?? 0
  const bonus = Math.max(0, input.bonusPct ?? 0)
  const ratio = input.ratio && input.ratio > 0 ? input.ratio : 1
  if (!(awardPoints > 0) || !(cashPrice > 0)) return null

  const sourcePoints = blocks(awardPoints / (ratio * (1 + bonus / 100)))
  const withoutBonus = blocks(awardPoints / ratio)
  const cents = Math.round(((cashPrice - taxes) * 100 * 100) / sourcePoints) / 100
  const baseline = from.cpp ?? TRANSFER_RULES.floorCpp
  const short = from.balance != null && from.balance < sourcePoints

  const verdict: TransferVerdict = short
    ? "short"
    : cents >= baseline * TRANSFER_RULES.goodMargin
      ? "good"
      : cents >= baseline
        ? "fair"
        : "poor"

  const lines: string[] = []
  const name = from.name || "this program"
  if (verdict === "short") {
    lines.push(`${name} has ${formatPoints(from.balance!)}; this needs ${formatPoints(sourcePoints)}. Earn more or wait for a bigger bonus.`)
  } else if (verdict === "good") {
    lines.push(`Good use: ${cents}¢ a point beats the ${baseline}¢ ${name} is worth. Hold the seat or room, then transfer.`)
  } else if (verdict === "fair") {
    lines.push(`Fair: ${cents}¢ a point is about what ${name} is worth anyway (${baseline}¢). Worth it only if you want this trip now.`)
  } else {
    lines.push(`Poor: ${cents}¢ a point is less than the ${baseline}¢ ${name} is worth. Pay cash or look for a cheaper award.`)
  }
  if (bonus > 0 && withoutBonus > sourcePoints) {
    lines.push(`The ${bonus}% bonus saves ${formatPoints(withoutBonus - sourcePoints)} points.`)
  }
  lines.push("Transfers cannot be undone. Never move points without a real award in hand.")

  return { verdict, sourcePoints, cents, baseline, bonusSaves: Math.max(0, withoutBonus - sourcePoints), lines }
}

// ---- attention --------------------------------------------------------------

export type AttentionKind = "credit-late" | "perk-due" | "points-expire" | "check-balance"

export interface AttentionRow {
  kind: AttentionKind
  itemId: string
  /** Short line for the queue. */
  line: string
  /** Days until it matters (negative = already past). Sort key. */
  days: number
}

/**
 * Everything that needs a look today, soonest first:
 * a credit past its post-by date and not posted, a perk unused near its due
 * date, points near expiry, and a balance not checked in a while.
 */
export function rewardsAttention(
  programs: RewardsProgram[],
  credits: RewardsCredit[],
  perks: RewardsPerk[],
  today: string,
): AttentionRow[] {
  const rows: AttentionRow[] = []
  for (const c of credits) {
    if (c.posted) continue
    const due = c.postBy ?? (c.earnedOn ? addDays(c.earnedOn, REWARDS_WINDOWS.creditGrace) : null)
    if (!due) continue
    const days = daysBetween(today, due)
    if (days >= 0) continue
    const amount = c.expected != null ? `${formatPoints(c.expected)} ` : ""
    rows.push({
      kind: "credit-late",
      itemId: c.id,
      days,
      line: `${amount}from ${c.title || "a credit"}${c.program ? ` (${c.program})` : ""} has not posted. Ask for it.`,
    })
  }
  for (const p of perks) {
    if (perkUsed(p, today)) continue
    const { dueBy } = perkPeriod(p, today)
    if (!dueBy) continue
    const days = daysBetween(today, dueBy)
    if (days < 0 || days > REWARDS_WINDOWS.perkDue) continue
    const value = p.value != null ? `$${formatMoney(p.value)} ` : ""
    rows.push({ kind: "perk-due", itemId: p.id, days, line: `${value}${p.title} — use by ${dueBy}.` })
  }
  for (const p of programs) {
    if (p.expires && (p.balance ?? 0) > 0) {
      const days = daysBetween(today, p.expires)
      if (days <= REWARDS_WINDOWS.pointsExpire) {
        const bal = p.balance != null ? `${formatPoints(p.balance)} ${p.unit}` : p.unit
        rows.push({
          kind: "points-expire",
          itemId: p.id,
          days,
          line:
            days < 0
              ? `${p.name}: ${bal} were due to expire ${p.expires}. Check them.`
              : `${p.name}: ${bal} expire ${p.expires}. Earn or redeem to keep them.`,
        })
      }
    }
    const age = p.checkedOn ? daysBetween(p.checkedOn, today) : null
    if (age == null || age > REWARDS_WINDOWS.staleCheck) {
      rows.push({
        kind: "check-balance",
        itemId: p.id,
        days: age == null ? REWARDS_WINDOWS.staleCheck : REWARDS_WINDOWS.staleCheck - age,
        line: age == null ? `${p.name}: balance never checked.` : `${p.name}: balance last checked ${age} days ago.`,
      })
    }
  }
  return rows.sort((a, b) => a.days - b.days || a.kind.localeCompare(b.kind))
}

// ---- statement paste --------------------------------------------------------

export interface StatementRead {
  /** The program the text names, by name or member number. */
  programId: string | null
  balance: number | null
  expires: string | null
  /** Unposted credits whose reference appears in the text. */
  postedCreditIds: string[]
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]

function parseDate(s: string): string | null {
  const iso = s.match(/(\d{4})-(\d{2})-(\d{2})/)
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`
  const us = s.match(/(\d{1,2})\/(\d{1,2})\/(\d{2,4})/)
  if (us) {
    const y = us[3].length === 2 ? `20${us[3]}` : us[3]
    return `${y}-${us[1].padStart(2, "0")}-${us[2].padStart(2, "0")}`
  }
  const named = s.match(/([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})/)
  if (named) {
    const m = MONTHS.indexOf(named[1].slice(0, 3).toLowerCase())
    if (m >= 0) return `${named[3]}-${String(m + 1).padStart(2, "0")}-${named[2].padStart(2, "0")}`
  }
  return null
}

const UNIT_WORDS = "points|pts|miles|stars|credits|rewards|avios"

/**
 * Read a pasted statement, email, or account page. Finds which program it is,
 * the balance, an expiry date, and which waiting credits it shows. Nothing is
 * written here; the desk shows the read and asks before saving.
 */
export function readStatement(
  raw: string,
  programs: RewardsProgram[],
  credits: RewardsCredit[],
  hintProgramId?: string,
): StatementRead {
  const body = raw.replace(/ /g, " ")
  const low = body.toLowerCase()

  let programId: string | null = null
  const byMember = programs.find((p) => p.member.replace(/\s/g, "").length >= 4 && low.replace(/\s/g, "").includes(p.member.replace(/\s/g, "").toLowerCase()))
  if (byMember) programId = byMember.id
  if (!programId) {
    const byName = [...programs]
      .filter((p) => p.name)
      .sort((a, b) => b.name.length - a.name.length)
      .find((p) => low.includes(p.name.toLowerCase()) || nameCore(p.name).every((w) => low.includes(w)))
    if (byName) programId = byName.id
  }
  if (!programId && hintProgramId) programId = hintProgramId

  let balance: number | null = null
  const labeled = new RegExp(
    `(?:balance|available|total)[^\\d\\n]{0,40}?([\\d,]{1,12}(?:\\.\\d+)?)\\s*(?:${UNIT_WORDS})?`,
    "i",
  )
  const unitAfter = new RegExp(`([\\d,]{2,12})\\s*(?:${UNIT_WORDS})\\b[^\\n]{0,20}(?:balance|available)`, "i")
  const m1 = body.match(labeled) ?? body.match(unitAfter)
  if (m1) {
    const n = Number(m1[1].replace(/,/g, ""))
    if (Number.isFinite(n)) balance = n
  }

  let expires: string | null = null
  const exp = body.match(/expir\w*[^\n]{0,60}/i)
  if (exp) expires = parseDate(exp[0])

  const program = programs.find((p) => p.id === programId)
  const postedCreditIds = credits
    .filter((c) => !c.posted && c.reference.length >= 3)
    .filter((c) => !program || !c.program || sameProgram(c.program, program.name))
    .filter((c) => low.includes(c.reference.toLowerCase()))
    .map((c) => c.id)

  return { programId, balance, expires, postedCreditIds }
}

/** Distinctive words of a program name ("Delta SkyMiles" → ["delta", "skymiles"]). */
function nameCore(name: string): string[] {
  const words = name.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3)
  return words.length ? words : [name.toLowerCase()]
}

/** A credit's program text names this program (loose, case-free). */
export function sameProgram(creditProgram: string, programName: string): boolean {
  const a = creditProgram.trim().toLowerCase()
  const b = programName.trim().toLowerCase()
  if (!a || !b) return false
  return a === b || b.includes(a) || a.includes(b)
}

// ---- formatting -------------------------------------------------------------

export function formatPoints(n: number): string {
  return Math.round(n).toLocaleString("en-US")
}

export function formatMoney(n: number): string {
  return n.toLocaleString("en-US", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })
}
