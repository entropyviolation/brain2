/**
 * components/Reviews/morning/PlanStep.tsx — Day plan step.
 *
 * The textarea is the plan text. Saving appends it; this step only edits it.
 * When the text is a plan of two or more things, the Likely day sits under it:
 * how many steps a day like this usually finishes, and one move for each step
 * most likely to slip. The three keys keep that choice with the morning review.
 */
import { Textarea } from "@/components/ui/textarea"
import { PlanLogGlimpse } from "@/components/Reviews/PlanLogGlimpse"
import { LIKELY_CHOICES, withLikelyMoves, type LikelyChoice } from "@/lib/follow-through/likely"
import { followLedger } from "@/lib/follow-through/store"
import { forecastText } from "@/lib/plan-bimby/day/likely"

export function PlanStep({
  dayKey,
  dayPlan,
  setDayPlan,
  likelyChoice,
  setLikelyChoice,
}: {
  dayKey: string
  dayPlan: string
  setDayPlan: (value: string) => void
  likelyChoice: "" | LikelyChoice
  setLikelyChoice: (choice: LikelyChoice) => void
}) {
  const forecast = dayPlan.trim().length > 1 ? forecastText(dayPlan, followLedger(), new Date()) : null
  const choose = (choice: LikelyChoice) => {
    setLikelyChoice(choice)
    if (choice === "use" && forecast?.slips.length) setDayPlan(withLikelyMoves(dayPlan, forecast))
  }
  return (
    <>
      <p className="mr-lede">Added to Plan → Day Plan as MORNING PLAN when you save (same log as submitting there; it appends, it does not replace). Leave blank to skip.</p>
      <Textarea value={dayPlan} onChange={(e) => setDayPlan(e.target.value)} rows={8} placeholder="Write the day plan…" />
      {forecast
        ? forecast.text.split("\n").map((line, i) => (
            <p key={`${i}-${line}`} className="mr-lede">
              {line}
            </p>
          ))
        : null}
      {forecast?.slips.length ? (
        <div className="mr-likely-keys">
          {LIKELY_CHOICES.map((key) => (
            <button type="button" key={key.choice} className={likelyChoice === key.choice ? "todo-cap is-mod" : "todo-cap"} onClick={() => choose(key.choice)}>
              {key.label}
            </button>
          ))}
        </div>
      ) : null}
      <PlanLogGlimpse period="day" periodKey={dayKey} heading="Plan tab · Day Plan" />
    </>
  )
}
