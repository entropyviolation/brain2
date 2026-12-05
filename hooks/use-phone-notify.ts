/**
 * hooks/use-phone-notify.ts — Keep the iPhone's notifications in step with Brain2
 *
 * Mounted once from `components/Mobile/MobileApp.tsx`. In the iOS app it:
 * - asks for notification permission once;
 * - after the vault hydrates and on every task change (debounced), hands iOS the next two weeks of
 *   Reminders-list times, so they ring with the app closed (`lib/mobile/notify-bridge.ts`);
 * - when the Mac answers, tells the native poller its address and auth, so what BIM sends shows up
 *   as notifications too (`/api/phone-feed`).
 * Elsewhere it does nothing.
 */
"use client"

import { useEffect } from "react"
import { upcomingReminderFires } from "@/lib/reminders"
import { useTaskStore } from "@/lib/task-store"
import { afterPersistHydrated } from "@/lib/use-persist-hydrated"
import { getPhoneWindowSnapshot, phoneHubRoute, subscribePhoneWindow } from "@/lib/phone-window"
import {
  ensureNotifyPermission,
  phoneNotifyAvailable,
  scheduleReminderNotifications,
  setPhoneFeed,
} from "@/lib/mobile/notify-bridge"

const DEBOUNCE_MS = 1500

export function usePhoneNotify(): void {
  useEffect(() => {
    if (!phoneNotifyAvailable()) return
    let cancelled = false
    let timer = 0
    let lastSchedule = ""
    let lastFeed = ""

    const schedule = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        if (cancelled) return
        const { tasks, lists } = useTaskStore.getState()
        const fires = upcomingReminderFires(tasks, lists, new Date())
        const sig = fires.map((f) => `${f.id}|${f.body}`).join("\n")
        if (sig === lastSchedule) return
        lastSchedule = sig
        void scheduleReminderNotifications(fires)
      }, DEBOUNCE_MS)
    }

    const pointFeed = async () => {
      const route = await phoneHubRoute()
      if (cancelled || !route.url) return
      const sig = `${route.url}|${JSON.stringify(route.headers)}`
      if (sig === lastFeed) return
      lastFeed = sig
      await setPhoneFeed(route.url, route.headers)
    }

    void ensureNotifyPermission().then(() => {
      if (cancelled) return
      lastSchedule = ""
      schedule()
    })
    const unhydrated = afterPersistHydrated(useTaskStore.persist, schedule)
    const unsubTasks = useTaskStore.subscribe((state, prev) => {
      if (state.tasks !== prev.tasks || state.lists !== prev.lists) schedule()
    })
    const unsubWindow = subscribePhoneWindow(() => {
      if (getPhoneWindowSnapshot().status === "live") void pointFeed()
    })
    void pointFeed()
    // Recurring reminders roll forward; refresh the two-week window when the app comes back.
    const onVisible = () => {
      if (document.visibilityState !== "visible") return
      lastSchedule = ""
      schedule()
    }
    document.addEventListener("visibilitychange", onVisible)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
      unhydrated()
      unsubTasks()
      unsubWindow()
      document.removeEventListener("visibilitychange", onVisible)
    }
  }, [])
}
