/**
 * components/Mobile/llm-led.tsx — The LLM LED beside BRAIN2 in the iPhone app's title bar
 *
 * One small panel lamp with an engraved **LLM** legend. It reads the Mac's
 * Ollama through `lib/mobile/llm-led.ts`:
 *   dark          the Mac did not answer
 *   red, steady   the Mac answered, Ollama is not running
 *   green, steady Ollama is up, no call running
 *   green, blinking a model call is running (this phone's or the Mac's own)
 * A tap checks again at once. Anywhere but the iOS app it renders nothing.
 */
"use client"

import { useEffect, useRef, useState } from "react"
import { isIosApp } from "@/components/Mobile/phone-desk-keys"
import { llmLedState, llmLedWords, watchLlmLed, type LlmStatus } from "@/lib/mobile/llm-led"
import "./llm-led.css"

export function LlmLed() {
  const [status, setStatus] = useState<LlmStatus | null>(null)
  const watch = useRef<ReturnType<typeof watchLlmLed> | null>(null)

  useEffect(() => {
    if (!isIosApp()) return
    watch.current = watchLlmLed(setStatus)
    return () => watch.current?.stop()
  }, [])

  if (!status) return null
  const state = llmLedState(status)
  const words = llmLedWords(state, status)

  return (
    <button
      type="button"
      className="b2-llm-led"
      data-state={state}
      aria-label={words}
      title={words}
      onClick={() => watch.current?.now()}
    >
      <span className="b2-llm-led-lamp" aria-hidden="true" />
      <span className="b2-llm-led-legend" aria-hidden="true">
        LLM
      </span>
      <span className="sr-only" role="status">
        {words}
      </span>
    </button>
  )
}
