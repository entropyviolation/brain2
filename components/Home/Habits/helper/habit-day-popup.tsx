/**
 * components/Home/Habits/helper/habit-day-popup.tsx — One habit's day, opened from a BIMBY card
 *
 * The same read-only detail a double-click on the habit's cell opens (`HabitSourceDetail`): the sources
 * account, any book breakdown, and the cell's change log with the "Accepted from BIM chat" note. Reads the
 * habit and the cell live from `useHabitsStore`, so it shows what Accept just wrote.
 */
"use client"

import { HabitSourceDetail } from "@/components/Home/Habits/habit-source-detail"
import { parseLocalDate } from "@/lib/date-utils"
import { useHabitsStore } from "@/lib/habits-store"
import "@/components/Home/Habits/habit-form-dialog.css"

export function HabitDayPopup({ habitId, day, onClose }: { habitId: string; day: string; onClose: () => void }) {
  const task = useHabitsStore((s) => s.tasks.find((t) => t.id === habitId))
  const completion = useHabitsStore((s) => s.weeklyData[day]?.[habitId])
  const date = parseLocalDate(day)
  if (!task || !date) return null
  return (
    <HabitSourceDetail
      open
      onOpenChange={(o) => { if (!o) onClose() }}
      task={task}
      periodLabel={date.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" })}
      date={date}
      completion={completion}
    />
  )
}
