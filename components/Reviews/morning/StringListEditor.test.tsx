import { useState } from "react"
import { describe, expect, it } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"
import { StringListEditor } from "./StringListEditor"

function Harness({ start }: { start: string[] }) {
  const [values, setValues] = useState(start)
  return (
    <>
      <StringListEditor values={values} onChange={setValues} placeholder="Grateful for…" enterAdvances />
      <output data-testid="vals">{JSON.stringify(values)}</output>
    </>
  )
}

const vals = () => JSON.parse(screen.getByTestId("vals").textContent ?? "[]")
const fields = () => screen.getAllByPlaceholderText("Grateful for…") as HTMLTextAreaElement[]

describe("StringListEditor", () => {
  it("treats a typed line break as next line (keyboards that send return as text)", () => {
    render(<Harness start={["Sunshine"]} />)
    fireEvent.change(fields()[0], { target: { value: "Sunshine\n" } })
    expect(vals()).toEqual(["Sunshine", ""])
  })

  it("splits a pasted list into lines", () => {
    render(<Harness start={["Ada"]} />)
    fireEvent.change(fields()[0], { target: { value: "Beauty\nBrain2\n\nMy house" } })
    expect(vals()).toEqual(["Beauty", "Brain2", "My house"])
  })

  it("does not stack blank lines on Enter", () => {
    render(<Harness start={["Sunshine", ""]} />)
    fireEvent.keyDown(fields()[1], { key: "Enter" })
    expect(vals()).toEqual(["Sunshine", ""])
  })

  it("removes an empty line on Backspace", () => {
    render(<Harness start={["Sunshine", ""]} />)
    fireEvent.keyDown(fields()[1], { key: "Backspace" })
    expect(vals()).toEqual(["Sunshine"])
  })
})
