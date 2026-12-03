/**
 * lib/fonts/deck-face.ts — Chakra Petch, the keycap deck's legends
 *
 * A squared, slightly technical face with a retro machine edge. Picked by the
 * user on 2026-12-02 for the phone keyboard. The deck portals to <body>, so
 * `chakraPetchFace` goes on the deck's own root and sets `--font-chakra`.
 */
import { Chakra_Petch } from "next/font/google"

const chakra = Chakra_Petch({
  weight: ["500", "600"],
  subsets: ["latin"],
  variable: "--font-chakra",
  display: "swap",
})

export const chakraPetchFace = chakra.variable
