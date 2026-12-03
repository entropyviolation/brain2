/**
 * components/Home/ToDo/desk/todo-assigned-search.tsx — Task list search
 *
 * The same label on the period sheet and the season sheet. It sits at the top
 * of the one task list and matches every row, Required included.
 */
import type { ChangeEvent } from "react"

export function TodoAssignedSearch({
  value,
  onChange,
}: {
  value: string
  onChange: (event: ChangeEvent<HTMLInputElement>) => void
}) {
  return (
    <label className="todo-search">
      <span className="todo-visually-hidden">Search</span>
      <input
        type="search"
        value={value}
        placeholder="Search all tasks"
        aria-label="Search all tasks"
        onChange={onChange}
      />
    </label>
  )
}
