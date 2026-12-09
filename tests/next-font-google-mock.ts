/**
 * tests/next-font-google-mock.ts — Stand-in for next/font/google under Vitest
 *
 * The real module is a Next webpack loader. Tests alias `next/font/google` here
 * so a screen that loads a face does not try to download it.
 */
function face(variable: string) {
  return () => ({
    className: variable,
    variable,
    style: { fontFamily: variable },
  })
}

export const Karla = face("font-karla")
export const Bricolage_Grotesque = face("font-an-display")
export const Instrument_Sans = face("font-an-text")
export const DotGothic16 = face("font-dotgothic")
export const Fraunces = face("font-fraunces")
export const DM_Mono = face("font-dmmono")
export const Silkscreen = face("font-silkscreen")
export const Pixelify_Sans = face("font-pixelify")
export const Michroma = face("font-michroma")
export const Chakra_Petch = face("font-chakra")
// Speed Read faces (`lib/fonts/speed-read-faces.ts`).
export const Atkinson_Hyperlegible = face("font-atkinson")
export const EB_Garamond = face("font-garamond")
export const Instrument_Serif = face("font-instrument-serif")
export const Lexend = face("font-lexend")
export const Literata = face("font-literata")
export const Space_Mono = face("font-space-mono")
