/**
 * lib/mobile/notify-bridge.ts — The JS side of the iPhone notifications plugin
 *
 * The native side is `ios/App/App/NotifyPlugin.swift` (jsName `BrainNotify`).
 * - `scheduleReminderNotifications` hands iOS every Reminders-list time for the next two weeks
 *   (`upcomingReminderFires` in `lib/reminders.ts`), so each rings with the app closed.
 * - `setPhoneFeed` tells the native poller where the Mac answers and how to sign in. It then shows
 *   what BIM sends (`/api/phone-feed`, `lib/phone-feed/store.mjs`) as notifications.
 *
 * On the web and in Electron nothing is available and every call is a no-op.
 */
import { Capacitor, registerPlugin } from "@capacitor/core"
import type { ReminderFire } from "@/lib/reminders"

export type NotifyPermission = "granted" | "denied" | "notDetermined" | "unknown"

interface BrainNotifyPlugin {
  getStatus(): Promise<{ permission: NotifyPermission }>
  requestAccess(): Promise<{ permission: NotifyPermission }>
  schedule(options: { items: { id: string; title: string; body: string; at: number }[] }): Promise<{ scheduled: number }>
  setFeed(options: { url: string; headers: Record<string, string> }): Promise<{ ok: boolean }>
  pollFeed(): Promise<{ ok: boolean }>
}

const BrainNotify = registerPlugin<BrainNotifyPlugin>("BrainNotify")

/** True inside the iOS app build that carries the plugin. */
export function phoneNotifyAvailable(): boolean {
  return Capacitor.getPlatform() === "ios" && Capacitor.isPluginAvailable("BrainNotify")
}

/** Ask once (iOS shows the prompt only the first time). Never throws. */
export async function ensureNotifyPermission(): Promise<NotifyPermission> {
  if (!phoneNotifyAvailable()) return "unknown"
  try {
    let { permission } = await BrainNotify.getStatus()
    if (permission === "notDetermined") ({ permission } = await BrainNotify.requestAccess())
    return permission
  } catch {
    return "unknown"
  }
}

/** Replace the phone's pending reminder notifications with these. Returns how many iOS holds, or null. */
export async function scheduleReminderNotifications(fires: ReminderFire[]): Promise<number | null> {
  if (!phoneNotifyAvailable()) return null
  try {
    const { scheduled } = await BrainNotify.schedule({
      items: fires.map((f) => ({ id: f.id, title: f.title, body: f.body, at: f.at.getTime() })),
    })
    return scheduled
  } catch {
    return null
  }
}

/** Point the native feed poller at the Mac. An empty url stops it. */
export async function setPhoneFeed(url: string, headers: Record<string, string>): Promise<boolean> {
  if (!phoneNotifyAvailable()) return false
  try {
    return (await BrainNotify.setFeed({ url, headers })).ok
  } catch {
    return false
  }
}
