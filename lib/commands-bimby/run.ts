/**
 * lib/commands-bimby/run.ts — The Commands BIMBY in BIM chat: remember a command, say it back when asked
 *
 * Code only, no model. "Remember this command which is to autodownload a folder of mp3s" with no command in it
 * makes BIM ask for the paste; the next line is kept word for word (``` fences and a leading "$ " are stripped).
 * The wait is in memory and lasts `PASTE_TTL_MS`. "cancel" drops it; a question that is not a shell line drops it
 * and goes on to the other lanes.
 */

import { bestCommands, commandId, wordsOf, type SavedCommand } from "./commands.mjs"
import { cleanPaste, looksLikeShell, ownThingOf, readCommandAsk, titleOf } from "./read"
import { knownCommands, useCommandsStore } from "./store"

export const PASTE_TTL_MS = 15 * 60 * 1000

type Waiting = { kind: "paste"; name: string; at: number; more?: string[] } | { kind: "name"; command: string; at: number }
let waiting: Waiting | null = null

/** The last save or forget, so "undo" can put it back. In memory, like the paste wait. */
type CommandUndo = { label: string; at: number; run: () => void }
let lastCommandUndo: CommandUndo | null = null
/** How long "undo" still means the last command save or forget. */
export const COMMAND_UNDO_TTL_MS = 30 * 60 * 1000

export function resetCommandsForTests(): void {
  waiting = null
  lastCommandUndo = null
}

/** Take back the last save or forget. Null when none is fresh enough. */
export function undoLastCommand(now = new Date()): string | null {
  if (!lastCommandUndo || now.getTime() - lastCommandUndo.at > COMMAND_UNDO_TTL_MS) return null
  const { label, run } = lastCommandUndo
  lastCommandUndo = null
  run()
  return `Undone: ${label}.`
}

export interface CommandsReply {
  text: string
  route: string
}

const CLI = "In Terminal, `bim <words>` prints the same (`bim` alone lists them all)."

/** How one command is said back: the name, the command on its own line, then what it does. */
export function sayCommand(c: SavedCommand): string {
  return [`${c.name}:`, c.command, ...(c.does ? [c.does] : [])].join("\n")
}

function keep(name: string, command: string, now: Date): CommandsReply {
  const words = wordsOf(name).filter((w) => w.length > 2)
  const id = commandId(name)
  const was = knownCommands().find((c) => c.id === id)
  const before = useCommandsStore.getState().saved.find((s) => s.id === id)
  useCommandsStore.getState().save({ id, name: titleOf(name), command, words }, now)
  lastCommandUndo = {
    label: titleOf(name),
    at: now.getTime(),
    run: () => {
      if (before) useCommandsStore.getState().save(before, now)
      else useCommandsStore.getState().drop(id)
    },
  }
  waiting = null
  return {
    text: `${was ? "Updated" : "Saved"}: ${titleOf(name)}.\n${command}\n\nAsk me "what's the command to ${name}?" any time. ${CLI}`,
    route: `COMMANDS · ${was ? "updated" : "saved"} · code`,
  }
}

/** Plain words to a person, not a command: a pronoun or question word, or more than six words with no shell in them. */
export function readsAsSentence(t: string): boolean {
  if (t.includes("\n")) return false
  // Object pronouns too: "google it", "look that up" are instructions to BIM, not the command to keep
  // (2026-12-19 "google it", the answer to "what time does it's raw open", was saved as that command).
  return /\b(?:i|i'm|im|i've|me|my|you|your|we|us|our|everyone|everything|someone|it|that|this|them|those|these|what|who|when|where|why|how|please|pls|thanks)\b/i.test(t) || t.split(/\s+/).length > 6
}

/** Answer a line, or null when it is not for this BIMBY. Never throws. */
export function tryCommands(text: string, now: Date): CommandsReply | null {
  const held = waiting
  if (held && now.getTime() - held.at > PASTE_TTL_MS) waiting = null
  if (waiting) {
    const t = text.trim()
    if (/^(?:cancel|never\s*mind|nvm|stop|skip|forget it|no|nope|idk|i don'?t know|not sure)\.?$/i.test(t)) {
      waiting = null
      return { text: "Okay, nothing saved.", route: "COMMANDS · cancelled · code" }
    }
    if (waiting.kind === "paste") {
      // A new question or a sentence in place of the paste: let it go on, and stop waiting. On 2026-12-05 "list everyone
      // I know", sent after "how do i run screenshot reel", was saved as that command.
      if (!looksLikeShell(t) && !/^`/.test(t) && (/\?\s*$/.test(t) || readsAsSentence(t))) {
        waiting = null
      } else {
        const command = cleanPaste(text)
        if (command) {
          const more = waiting.more ?? []
          const kept = keep(waiting.name, command, now)
          if (!more.length) return kept
          waiting = { kind: "paste", name: more[0]!, at: now.getTime(), ...(more.length > 1 ? { more: more.slice(1) } : {}) }
          return { ...kept, text: `${kept.text}\n\nNext: ${titleOf(more[0]!)}. Paste its command. (cancel to stop)`, route: `${kept.route} · waiting` }
        }
      }
    } else if (!looksLikeShell(t) && t.length <= 80) {
      return keep(t.replace(/[.!]+$/, ""), waiting.command, now)
    } else {
      waiting = null
    }
  }

  const ask = readCommandAsk(text)
  if (!ask) return null
  const all = knownCommands()
  switch (ask.kind) {
    case "save": {
      if (ask.command) return keep(ask.name || "untitled command", ask.command, now)
      if (!ask.name) {
        waiting = { kind: "paste", name: "untitled command", at: now.getTime() }
        return { text: "Paste the command and I'll keep it. Next time, say what it is for too (\"remember this command to …\").", route: "COMMANDS · waiting · code" }
      }
      waiting = { kind: "paste", name: ask.name, at: now.getTime(), ...(ask.more?.length ? { more: ask.more } : {}) }
      const then = ask.more?.length ? ` Then ${ask.more.map(titleOf).join(", then ")}, one at a time.` : ""
      return { text: `Okay: ${titleOf(ask.name)}. Paste the command as your next message and I'll keep it word for word.${then} (cancel to stop)`, route: "COMMANDS · waiting · code" }
    }
    case "save-unnamed":
      waiting = { kind: "name", command: ask.command, at: now.getTime() }
      return { text: `What is it for? A few words, like "autodownload a folder of mp3s".\n${ask.command}`, route: "COMMANDS · waiting · code" }
    case "list":
      return {
        text: [`Commands I know (${all.length}):`, ...all.map((c) => `• ${c.name}: ${c.command}`), "", CLI].join("\n"),
        route: "COMMANDS · list · code",
      }
    case "forget": {
      const hit = bestCommands(all, ask.words)
      if (hit.length !== 1) return { text: hit.length ? `Which one: ${hit.map((c) => c.name).join(" or ")}?` : `I don't have a command for "${ask.words}".`, route: "COMMANDS · forget · code" }
      const id = hit[0]!.id
      const before = useCommandsStore.getState().saved.find((s) => s.id === id)
      useCommandsStore.getState().forget(id, now)
      lastCommandUndo = {
        label: hit[0]!.name,
        at: now.getTime(),
        run: () => {
          useCommandsStore.getState().drop(id)
          if (before) useCommandsStore.getState().save(before, now)
        },
      }
      return { text: `Forgot: ${hit[0]!.name}.`, route: "COMMANDS · forgot · code" }
    }
    case "recall": {
      const hit = bestCommands(all, ask.words)
      if (!hit.length) {
        // A program of yours BIM has no command for: say so and ask, and keep the paste, so it is asked once.
        // "what is the cmd for running stem sampler" was logged on 2026-11-29. A general question goes on to chat.
        const thing = ownThingOf(ask.words)
        if (!thing) return null
        waiting = { kind: "paste", name: thing, at: now.getTime() }
        return {
          text: `I don't know the command to ${thing} yet. Nobody has told me. If you know it, paste it as your next message and I'll keep it, so I can tell you next time. (cancel to stop)`,
          route: "COMMANDS · ask back · code",
        }
      }
      if (hit.length === 1) return { text: sayCommand(hit[0]!), route: "COMMANDS · recall · code" }
      return { text: [`A few match:`, ...hit.map((c) => `\n${sayCommand(c)}`)].join("\n"), route: "COMMANDS · recall · code" }
    }
  }
}
