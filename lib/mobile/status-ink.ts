/**
 * lib/mobile/status-ink.ts — Dark status-bar ink while a light sheet runs up under it
 *
 * The native side is `BrainStatusInk` in `ios/App/App/AppViewController.swift`.
 * BIM chat paints its silver to the top of the screen on the iPhone, so the
 * clock and battery must be dark there; iOS draws them light in dark mode.
 * `false` gives the bar back to iOS. Elsewhere this does nothing.
 */
import { Capacitor, registerPlugin } from "@capacitor/core"

interface BrainStatusInkPlugin {
  set(options: { dark: boolean }): Promise<void>
}

const BrainStatusInk = registerPlugin<BrainStatusInkPlugin>("BrainStatusInk")

export function setStatusInkDark(dark: boolean): void {
  if (Capacitor.getPlatform() !== "ios" || !Capacitor.isPluginAvailable("BrainStatusInk")) return
  void BrainStatusInk.set({ dark }).catch(() => undefined)
}
