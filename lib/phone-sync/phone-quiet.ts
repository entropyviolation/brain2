/**
 * lib/phone-sync/phone-quiet.ts — When the iPhone app has gone quiet
 *
 * Texts and calls keep arriving from the Mac. Location and Health arrive only
 * from the phone app. A gap of two days on those, while the Mac is still
 * filing texts or screen time, means the app is not delivering.
 */

const DAY = 24 * 60 * 60 * 1000
/** At most one reminder per this many hours. */
export const PHONE_QUIET_REMIND_HOURS = 12
/** Calendar days behind today before the phone counts as quiet. Yesterday is still today not finished. */
export const PHONE_QUIET_GAP_DAYS = 2

export function localDateKey(now = Date.now()): string {
  const d = new Date(now)
  const z = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`
}

/** Whole calendar days from `earlier` to `later`. Null when either date is not `YYYY-MM-DD`. */
export function daysBetween(earlier: string, later: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(earlier) || !/^\d{4}-\d{2}-\d{2}$/.test(later)) return null
  const a = Date.parse(`${earlier}T00:00:00`)
  const b = Date.parse(`${later}T00:00:00`)
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null
  return Math.round((b - a) / DAY)
}

export function quietReminderDue(lastRemindAt: string | undefined, now = Date.now()): boolean {
  const last = Date.parse(lastRemindAt ?? "")
  return !Number.isFinite(last) || now - last >= PHONE_QUIET_REMIND_HOURS * 60 * 60 * 1000
}

export interface PhoneQuietInput {
  /** Latest Location row date, or empty when Location has never landed. */
  locationDate?: string
  /** Latest Apple Health day, or empty. */
  healthDate?: string
  /** Latest Mac-filed day (texts or screen time). */
  macDate?: string
  today: string
  gapDays?: number
}

/**
 * Words for a Mac notification, or null when the phone is keeping up or has
 * never shared. The Mac has to be filing its own data, so a quiet house does
 * not look like a dead app.
 */
export function phoneQuietLine(input: PhoneQuietInput): string | null {
  const phoneDates = [input.locationDate, input.healthDate].filter((d): d is string => Boolean(d))
  if (phoneDates.length === 0) return null
  const phone = phoneDates.sort().at(-1) ?? ""
  const behind = daysBetween(phone, input.today)
  if (behind === null || behind < (input.gapDays ?? PHONE_QUIET_GAP_DAYS)) return null
  const macBehind = input.macDate ? daysBetween(input.macDate, input.today) : null
  if (macBehind === null || macBehind > 1) return null
  return `Brain2 on the iPhone has not sent Location or Health since ${phone}. The Mac is still filing. Open the app on the same Wi-Fi, or plug the phone in.`
}
