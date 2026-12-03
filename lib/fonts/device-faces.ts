/**
 * lib/fonts/device-faces.ts — Michroma, the device wordmark face
 *
 * A wide, squared 1970s machine face in the Eurostile family. It is for the
 * nameplate on a device front (the Inbox mast), not for body copy.
 * Put `michromaFace` on the element that owns the plate; it sets
 * `--font-michroma`. Dialogs are portaled, so the class goes on the dialog.
 */
import { Michroma } from "next/font/google"

const michroma = Michroma({
  weight: "400",
  subsets: ["latin"],
  variable: "--font-michroma",
  display: "swap",
})

export const michromaFace = michroma.variable
