/**
 * tracker/use-habit-period-lens.ts — Week, month, and season lenses.
 *
 * Each lens follows Home's day until milled nav pages it. A paged lens lasts
 * only while the app is in use; it drops on launch and on a snap to today.
 */
"use client"

import { useEffect, useState } from "react"
import {
  habitsViewedMonth,
  habitsViewedQuarter,
  habitsViewedWeekStart,
  retainHabitsWeekDates,
} from "@/components/Home/Habits/period/habits-period-cursor"
import { getWeekDates } from "@/lib/date-utils"
import { useHomeSnapToToday } from "@/lib/use-current-date"

export function useHabitPeriodLens(currentDate: Date) {
  // Coarser periods follow Home `currentDate` until milled nav pages a lens.
  const [weekLens, setWeekLens] = useState<Date | null>(null)
  const [monthLens, setMonthLens] = useState<Date | null>(null)
  const [quarterLens, setQuarterLens] = useState<Date | null>(null)
  const [weekDates, setWeekDates] = useState<Date[]>(() => getWeekDates(habitsViewedWeekStart(currentDate)))

  const currentWeekStart = weekLens ?? habitsViewedWeekStart(currentDate)
  const currentMonth = monthLens ?? habitsViewedMonth(currentDate)
  const currentQuarter = quarterLens ?? habitsViewedQuarter(currentDate)

  // Paged lenses live only while the app is in use. A launch, a refresh, or
  // coming back after a while away shows the period that holds today.
  useEffect(() => {
    setWeekDates((prev) => retainHabitsWeekDates(prev, currentWeekStart))
  }, [currentWeekStart])

  useHomeSnapToToday(() => {
    setWeekLens(null)
    setMonthLens(null)
    setQuarterLens(null)
  })

  return {
    setWeekLens,
    setMonthLens,
    setQuarterLens,
    weekDates,
    currentWeekStart,
    currentMonth,
    currentQuarter,
  }
}
