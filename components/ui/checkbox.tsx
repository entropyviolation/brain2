"use client"

import * as React from "react"
import * as CheckboxPrimitive from "@radix-ui/react-checkbox"

import { cn } from "@/lib/utils"

import "./touch.css"

/**
 * The house checkbox (`.ui-check`, painted in `app/win95.css` → Checkboxes).
 * A small recessed well; checked is CRT glass with a phosphor tick. It opts
 * out of the global keycap button skin (`data-no95`): a checkbox is not a key.
 */
const Checkbox = React.forwardRef<
  React.ElementRef<typeof CheckboxPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof CheckboxPrimitive.Root>
>(({ className, ...props }, ref) => (
  <CheckboxPrimitive.Root
    ref={ref}
    data-no95=""
    className={cn(
      "ui-touch-hit ui-check peer h-4 w-4 shrink-0 disabled:cursor-not-allowed",
      className,
    )}
    {...props}
  >
    <CheckboxPrimitive.Indicator className="ui-check-mark">
      <svg viewBox="0 0 12 12" aria-hidden="true">
        <path d="M2.2 6.4 4.9 9 9.8 3.2" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square" />
      </svg>
    </CheckboxPrimitive.Indicator>
  </CheckboxPrimitive.Root>
))
Checkbox.displayName = CheckboxPrimitive.Root.displayName

export { Checkbox }
