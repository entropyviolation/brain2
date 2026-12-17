/**
 * app/layout.tsx — Next.js root layout
 *
 * The App Router root layout that wraps every page: loads Karla (`--font-karla`
 * on `<html>`, Karla on `<body>`; the pixel face is `public/fonts/w95fa.woff`
 * via `win95.css`) and DotGothic16 (`--font-dotgothic` on `<html>`, a house
 * face; `--face-dotgothic` in `win95.css` is its stack). Other faces load with
 * the screen that paints them (`lib/fonts/`). Applies global metadata, and imports global + module chrome
 * stylesheets (so Fast Refresh cannot drop lazy-tab CSS). `win95.css` owns `--chrome-*`; `chrome-patina.css`
 * remaps module aliases onto that family; `pcb-backdrop.css` paints the
 * desktop field (Snowflake PCB plate by default; teal and other plates optional); `baby-animal-nest.css` skins the header CRT companion;
 * `machine-loading.css` skins the wait instrument (phosphor sine + screen pet);
 * `win95.css` also sets navy `#121266` text-field and checkbox/radio focus (never WebKit orange);
 * `shell-chrome.css` skins the pinned mill title bar; `search-chrome.css` skins the Cmd/Ctrl-K palette; `modules-chrome.css` skins the Modules catalog; `settings-chrome.css` skins Settings dialogs; `header-popup-chrome.css` skins pin-bar capture/review dialogs; `code-docs.css` skins the code-documentation reader; `UiNamesHost` stamps
 * `data-ui-mode` on `<html>` (Names is the first overlay); `ChromePatina` writes the live gunmetal; `PcbBackdrop`
 * stamps `data-pcb-mode` on `<html>` (`suppressHydrationWarning` so a saved
 * plate cannot mismatch SSR). Server component (no "use client") since it only
 * renders the HTML shell.
 *
 * Spec: §2.2 — the application shell that hosts all modules.
 */
import type React from "react"
import type { Metadata, Viewport } from "next"
import { Karla } from "next/font/google"
import { dotGothicFace } from "@/lib/fonts/dash-segment-faces"
import "./globals.css"
import "./chrome-tokens.css"
import "./win95.css"
// Module chrome must live on the root layout, not only on lazy tab chunks.
// Next Fast Refresh (and first paint of a lazy tab) can drop or reorder
// component-imported CSS; the skin then falls back to unskinned Tailwind.
import "@/components/Lists/filemanager98.css"
import "@/components/Home/home-chrome.css"
import "@/components/Home/home-vocab-study.css"
import "@/components/Home/Tracking/tracking-chrome.css"
import "@/components/Home/Plan/plan-chrome.css"
import "@/components/Home/Habits/habit-grid.css"
import "@/components/Home/Habits/habit-chrome.css"
import "@/components/Home/Habits/habit-form-dialog.css"
import "@/components/Home/Habits/settings/settings-pager.css"
import "@/components/Home/Habits/percent-led-bar.css"
import "@/components/Home/Habits/habit-led-lamp.css"
import "@/components/Home/Habits/habit-led-switch.css"
import "@/components/Home/Habits/cockpit-switch.css"
import "@/components/ui/window-sand-close.css"
import "@/components/Operations/operations-chrome.css"
import "@/components/Scheduler/scheduler-chrome.css"
import "@/components/Analytics/analytics-chrome.css"
import "@/components/Analytics/analytics-atlas.css"
import "@/components/Modules/modules-chrome.css"
import "@/components/Settings/settings-chrome.css"
import "@/components/header-popup-chrome.css"
import "@/components/Docs/docs.css"
import "@/components/Docs/document-editor.css"
import "@/components/Editor/editor.css"
import "@/components/Mobile/mobile.css"
import "@/components/baby-animal-nest.css"
import "@/components/machine-loading.css"
import "@/components/shell-chrome.css"
import "@/components/Search/search-chrome.css"
import "@/components/UiNames/ui-names.css"
import "@/components/CodeDocs/code-docs.css"
import "@/components/Home/home-widget-face.css"
import "@/components/Home/visual-dashboard.css"
import "@/components/Home/dash/dash.css"
import "./chrome-patina.css"
import "./pcb-backdrop.css"
import "@/components/spell-menu.css"
import { AlwaysMic } from "./always-mic"
import { ChromePatina } from "./chrome-patina"
import { PredictCueBind } from "@/lib/follow-through/bind-cues"
import { PcbBackdrop } from "./pcb-backdrop"
import { CompletionPopupHost } from "@/components/Completion/CompletionPopupHost"
import { UiNamesHost } from "@/components/UiNames/UiNamesHost"
import { TextMirrorHost } from "@/components/Docs/text-mirror-host"
import { SpellMenuHost } from "@/components/spell-menu"
import { APP_NAME } from "@/lib/app-brand"
import { DEFAULT_PCB_MODE, PCB_BACKDROP_BOOT_SCRIPT, pcbInkFor } from "@/lib/pcb-backdrop"
import { NAV_BOOT_SCRIPT } from "@/lib/nav-boot"
import { USER_SCOPE_BOOT_SCRIPT } from "@/lib/user-scope"
import { AuthGate } from "@/components/Auth/AuthGate"
import { FirstRunHost } from "@/components/Auth/FirstRunHost"
import { DesktopUpdateHost } from "@/components/Release/DesktopUpdateHost"
import { AppHealthHost } from "@/components/AppHealth/AppHealthHost"

const karla = Karla({
  subsets: ["latin"],
  variable: "--font-karla",
  display: "swap",
})

export const metadata: Metadata = {
  title: APP_NAME,
  description:
    "A living application — cognitive offloading and getting stuff done. Adaptable, alive, beautiful: a new type of software.",
  generator: "v0.dev",
}

/**
 * Lets a phone report the status-bar inset. Desktop inset is 0.
 * Scale stays 1 and unlocked. iOS zooms a field under 16px and cannot
 * zoom back out when maximum-scale is 1. The 16px floor is in `win95.css`.
 */
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html
      lang="en"
      className={`${karla.variable} ${dotGothicFace}`}
      data-pcb-mode={DEFAULT_PCB_MODE}
      data-pcb-ink={pcbInkFor(DEFAULT_PCB_MODE)}
      suppressHydrationWarning
    >
      <head>
        {/* First: scopes storage and hub calls to the active Brain2 user (`lib/user-scope.ts`). */}
        <script dangerouslySetInnerHTML={{ __html: USER_SCOPE_BOOT_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: PCB_BACKDROP_BOOT_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: NAV_BOOT_SCRIPT }} />
      </head>
      <body className={`${karla.className} win95-app`}>
        <ChromePatina />
        <PredictCueBind />
        <PcbBackdrop />
        <AuthGate>
          {/* Crashes and screen opens per user, for the admin (`lib/app-health.ts`). */}
          <AppHealthHost />
          <FirstRunHost />
          <AlwaysMic />
          {children}
          <CompletionPopupHost />
          <UiNamesHost />
          <TextMirrorHost />
          {/* One-click update from the hub, in a downloaded desktop app only (`electron/updater.js`). */}
          <DesktopUpdateHost />
        </AuthGate>
        {/* Outside the gate: the sign-in fields get the same right-click. */}
        <SpellMenuHost />
      </body>
    </html>
  )
}
