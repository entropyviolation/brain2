/**
 * The LCD pet — a small pixel bunny that lives in the corner of the Now
 * clamshell's screen. It is drawn in LCD ink, one square per pixel, so it
 * reads as part of the display and not as a sticker on top of it.
 *
 * Moods come from what the screen already knows:
 * - `sleep`  nothing is known about now and no clock runs (eyes shut, z z)
 * - `idle`   awake, blinking
 * - `busy`   a work or pen clock is running (ears up, small bob)
 * - `cheer`  a line was just written (hop, a pixel heart)
 */
"use client"

export type LcdPetMood = "sleep" | "idle" | "busy" | "cheer"

/** 16 × 15. `#` is ink. Eyes, cheeks and mouth are drawn on top per mood. */
const BODY = [
  "...##......##...",
  "..#..#....#..#..",
  "..#..#....#..#..",
  "..#..#....#..#..",
  "..#..#....#..#..",
  ".##..######..##.",
  "#..............#",
  "#..............#",
  "#..............#",
  "#..............#",
  "#..............#",
  ".#............#.",
  "..##........##..",
  "...#.##..##.#...",
  "....##....##....",
]

const HEART = [".#.#.", "#####", "#####", ".###.", "..#.."]

function pixels(rows: string[], dx = 0, dy = 0) {
  const out: Array<{ x: number; y: number }> = []
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) if (row[x] === "#") out.push({ x: x + dx, y: y + dy })
  })
  return out
}

const BODY_PX = pixels(BODY)
const HEART_PX = pixels(HEART, 17, 0)

export function LcdPet({ mood, line }: { mood: LcdPetMood; line: string }) {
  const shut = mood === "sleep"
  return (
    <div className="pap-pet" data-mood={mood} aria-label={`Pet: ${line}`} role="img">
      <svg viewBox="0 0 23 16" className="pap-pet-svg" shapeRendering="crispEdges" aria-hidden>
        <g className="pap-pet-body">
          {BODY_PX.map((p) => (
            <rect key={`b${p.x}-${p.y}`} x={p.x} y={p.y + 1} width={1} height={1} />
          ))}
          {/* inner ears, dithered */}
          <rect x={4} y={3} width={1} height={1} className="pap-pet-soft" />
          <rect x={11} y={3} width={1} height={1} className="pap-pet-soft" />
          {/* eyes */}
          {shut ? (
            <g>
              <rect x={4} y={10} width={2} height={1} />
              <rect x={10} y={10} width={2} height={1} />
            </g>
          ) : (
            <g className="pap-pet-eyes">
              <rect x={4} y={9} width={2} height={2} />
              <rect x={10} y={9} width={2} height={2} />
              <rect x={4} y={9} width={1} height={1} className="pap-pet-glint" />
              <rect x={10} y={9} width={1} height={1} className="pap-pet-glint" />
            </g>
          )}
          {/* cheeks */}
          <rect x={2} y={11} width={2} height={1} className="pap-pet-soft" />
          <rect x={12} y={11} width={2} height={1} className="pap-pet-soft" />
          {/* mouth: a small w, wider when cheering */}
          {mood === "cheer" ? (
            <g>
              <rect x={6} y={11} width={1} height={1} />
              <rect x={7} y={12} width={2} height={1} />
              <rect x={9} y={11} width={1} height={1} />
            </g>
          ) : (
            <g>
              <rect x={7} y={11} width={1} height={1} />
              <rect x={8} y={11} width={1} height={1} />
            </g>
          )}
        </g>
        {mood === "cheer" ? (
          <g className="pap-pet-heart">
            {HEART_PX.map((p) => (
              <rect key={`h${p.x}-${p.y}`} x={p.x} y={p.y} width={1} height={1} />
            ))}
          </g>
        ) : null}
        {mood === "sleep" ? (
          <g className="pap-pet-z">
            <text x={17} y={6} fontSize={5}>z</text>
            <text x={20} y={3} fontSize={3.5}>z</text>
          </g>
        ) : null}
      </svg>
      <span className="pap-pet-line">{line}</span>
    </div>
  )
}
