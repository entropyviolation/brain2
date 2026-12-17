// @vitest-environment jsdom
/**
 * Sensors sheet — every sensor with its switch, weight, counts and math. Demo fiction: classes of line only.
 */
import { act, fireEvent, render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it } from "vitest"
import { resetLocalStorage } from "@/tests/test-utils"
import { useTaskStore } from "@/lib/task-store"
import type { Task } from "@/lib/types"
import { modaFields, MODA_TYPE_ID } from "@/lib/modas/moda-type"
import { sensorFields, SENSOR_TYPE_ID } from "@/lib/modas/sensors/sensor-type"
import { useSensorCountsStore } from "@/lib/modas/sensors/counters"
import { currentSensors } from "@/lib/modas/sensors/sensor-run"
import { useActivationSettingsStore, currentActivationSettings } from "@/lib/modas/activation/settings"
import { useActivationTraceStore } from "@/lib/modas/activation/trace"
import { useSensorReviewStore } from "@/lib/modas/learning/review-run"
import { SensorsSheet } from "./SensorsSheet"

const item = (id: string, title: string, type: string, attributes: Task["attributes"]): Task =>
  ({ id, title, type, description: "", stage: "list", dependencies: [], lists: [], links: [], completed: false, createdAt: new Date(2026, 11, 14), attributes }) as unknown as Task

const always = sensorFields({ kind: "pattern", spec: "^i always (.+)$", flags: "i", targets: [{ modaId: "self" }, { modaId: "moda-ada" }], family: "always-shape", scope: ["chat"], by: "seed", createdOn: "2026-12-14" })

function Live() {
  const tasks = useTaskStore((s) => s.tasks)
  return <SensorsSheet items={tasks} />
}

beforeEach(() => {
  resetLocalStorage()
  useSensorCountsStore.setState(useSensorCountsStore.getInitialState(), true)
  useActivationSettingsStore.setState(useActivationSettingsStore.getInitialState(), true)
  useActivationTraceStore.setState(useActivationTraceStore.getInitialState(), true)
  useSensorReviewStore.setState(useSensorReviewStore.getInitialState(), true)
  useTaskStore.setState({
    tasks: [
      item("moda-self", "You", MODA_TYPE_ID, modaFields({ kind: "self", by: "seeded" })),
      item("moda-ada", "Ada Lovelace", MODA_TYPE_ID, modaFields({ kind: "person", subject: "person-ada", by: "named" })),
      item("s1", "Always shape", SENSOR_TYPE_ID, always),
    ],
  })
})

describe("SensorsSheet", () => {
  it("says what a sensor is when there are none", () => {
    render(<SensorsSheet items={[]} />)
    expect(screen.getByText("Sensors")).toBeInTheDocument()
    expect(screen.getByText("No sensors yet.")).toBeInTheDocument()
  })

  it("shows each sensor, the modas it votes for, its counts and its math", () => {
    act(() => {
      useSensorCountsStore.getState().countFired(currentSensors()[0]!, "2026-12-14T09:00:00")
      useSensorCountsStore.getState().countOutcome("s1", "self", 1, "hit")
    })
    render(<Live />)
    expect(screen.getByText("1 live of 1 · weight = (hits + a) / (hits + misses + a + b)")).toBeInTheDocument()
    expect(screen.getByText("Always shape")).toBeInTheDocument()
    expect(screen.getByText(/family always-shape/)).toBeInTheDocument()
    expect(screen.getByText("^i always (.+)$")).toBeInTheDocument()
    expect(screen.getByText("You")).toBeInTheDocument()
    expect(screen.getByText("Ada Lovelace")).toBeInTheDocument()
    expect(screen.getByText("(1 + 4) / (1 + 0 + 4 + 1) = 0.833")).toBeInTheDocument()
    expect(screen.getAllByText(/prior 0.8 holds/)).toHaveLength(2)
  })

  it("switches a sensor off and sets a weight", () => {
    render(<Live />)
    fireEvent.click(screen.getByLabelText("Always shape"))
    expect(screen.getByLabelText("Always shape")).not.toBeChecked()
    expect(screen.getByText("0 live of 1 · weight = (hits + a) / (hits + misses + a + b)")).toBeInTheDocument()
    const w = screen.getByLabelText("Weight of Always shape for moda-ada")
    fireEvent.change(w, { target: { value: "0.3" } })
    fireEvent.blur(w)
    expect(currentSensors()[0]).toMatchObject({ version: 2, targets: [{ modaId: "self", weight: 0.8 }, { modaId: "moda-ada", weight: 0.3 }] })
    expect(screen.getByText(/v2/)).toBeInTheDocument()
  })

  it("turns activation to shadow and counts the days traced", () => {
    render(<Live />)
    expect(screen.getByRole("button", { name: "Off" })).toHaveAttribute("aria-pressed", "true")
    expect(screen.getByText(/Days traced: 0/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Shadow" }))
    expect(currentActivationSettings().mode).toBe("shadow")
    expect(screen.getByRole("button", { name: "Shadow" })).toHaveAttribute("aria-pressed", "true")
    expect(screen.getByText(/writes only its trace/)).toBeInTheDocument()
  })

  it("shows last night's calls; Accept switches the sensor off and No is remembered", () => {
    const call = { sensorId: "s1", version: 1, title: "Always shape", line: "Switch off the sensor Always shape", reason: "It has never fired." }
    act(() => {
      useSensorReviewStore.getState().setNight("2026-12-15", [
        { id: "retire-idle:s1:v1", action: "retire", ...call },
        { id: "retire-weak:s1:v1", action: "retire", ...call, reason: "Weak." },
      ], {})
    })
    render(<Live />)
    expect(screen.getByText("Night of 2026-12-15: 2 to switch off")).toBeInTheDocument()
    act(() => fireEvent.click(screen.getAllByRole("button", { name: "No" })[1]!))
    expect(useSensorReviewStore.getState().dismissed["retire-weak:s1:v1"]).toBe(true)
    act(() => fireEvent.click(screen.getByRole("button", { name: "Accept" })))
    expect(currentSensors()[0]!.status).toBe("retired")
    expect(useSensorReviewStore.getState().calls).toEqual([])
  })
})
