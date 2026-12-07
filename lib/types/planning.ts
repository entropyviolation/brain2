/** Room types: planning. Split from the old lib/types.ts; import from "@/lib/types". */

// To-do tracking system
export interface TodoItem {
  id: string
  description: string
  tier: "A+" | "A" | "A/B" | "B" | "C" | "D"
  scheduledDate: Date | null
  createdDate: Date
  daysOverdue: number
  weeksOverdue: number
  monthsOverdue: number
  daysPushed: number
  weeksPushed: number
  monthsPushed: number
  hiddenFromTodo?: boolean
  completed: boolean
  taskId?: string // Reference to main task if applicable
  estimatedDuration?: number // minutes
  rewardValue?: number
  // Mirror of the Scheduler's coarser scheduling fields so the To-Do tabs can
  // surface tasks scheduled at week/month/year granularity (not just by date).
  scheduledWeek?: string
  scheduledMonth?: string
  scheduledYear?: string
}

// Calendar event for planning
export interface CalendarEvent {
  id: string
  title: string
  startTime: string // "09:00"
  endTime: string // "10:00"
  date: Date
  endDate?: Date
  type: "event" | "task" | "hardcoded"
  taskId?: string
  color?: string
  isScheduled: boolean
  estimatedDuration?: number
  rewardValue?: number
  isAllDay?: boolean
  location?: string
  /** Picked place (map search or a saved place): full address + pin. Absent for free text. */
  locationAddress?: string
  locationLat?: number
  locationLng?: number
  description?: string
}

// Day plan text
export interface DayPlan {
  date: string // YYYY-MM-DD
  planText: string
  lastUpdated: Date
}

// Monthly deadline/reminder
export interface MonthlyItem {
  id: string
  title: string
  date: Date
  type: "deadline" | "reminder"
  description?: string
  color?: string
}
