#!/usr/bin/env node
/**
 * scripts/capture-ios-screenshots.mjs — Every iPhone shell screen, into the reel.
 *
 * Drives `http://localhost:3000/mobile/` at an iPhone 13 viewport with Playwright
 * and saves each screen with `addScreenshot`: PNG in `docs/screenshots/`,
 * caption and `.txt` sidecar, an APPEARANCE.md note, and one reel rebuild at the
 * end. The 30- prefix is the reel's iPhone group.
 *
 * The frames are demo fiction, never a personal vault. The script:
 * - signs in as the test account (`scripts/test-account.mjs`, user 3);
 * - seeds the phone's localStorage with `lib/demo-vault.ts` under the user's
 *   scope, so the desk and the shell paint the demo vault;
 * - answers `GET /api/persist?canon=1` itself with those demo items, blocks
 *   writes, answers the hub ping, and serves an empty Speed Read library.
 *
 * Usage (dev server already running):
 *   npm run screenshot:ios
 *   BRAIN2_IOS_ONLY=30-ios-home,30-ios-bim npm run screenshot:ios
 *   BRAIN2_URL=http://localhost:3010 npm run screenshot:ios
 *
 * Options (env):
 *   BRAIN2_URL / COGS_URL   dev server origin (default http://localhost:3000)
 *   BRAIN2_IOS_ONLY         comma-separated basenames to capture
 *   PW_CHANNEL              Chrome channel (default `chrome`)
 */
import { chromium, devices } from "playwright"
import { mkdtempSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { addScreenshot } from "./screenshot-add.mjs"
import { writeReelIndex } from "./screenshot-archive.mjs"
import { demoVaultItems, readTestLogin, testSession } from "./test-account.mjs"
import { brain2Env } from "../lib/brain2-env.mjs"

const here = path.dirname(fileURLToPath(import.meta.url))
const OUT = path.join(here, "..", "docs", "screenshots")
const BASE = (brain2Env("URL") ?? "http://localhost:3000").replace(/\/+$/, "")
const ONLY = (brain2Env("IOS_ONLY") ?? "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean)
const DOC = "components/Mobile/README.md"
const FIRST = "First iPhone capture of this screen; the phone set starts with this run."

const wait = (ms) => new Promise((r) => setTimeout(r, ms))

/** @type {string[]} */
const saved = []
/** @type {string[]} */
const failed = []

function want(name) {
  return ONLY.length === 0 || ONLY.includes(name)
}

function shot(name, meta) {
  return { name, ...meta }
}

const SHOTS = {
  home: shot("30-ios-home.png", {
    view: "iPhone → Home",
    caption:
      "Shell top: the topbar keys (Quick Add, Inbox, Bulk Add, From Notes, Phone Notes, Rituals, Mac, Log out), the Mac window line, the seven section keys, and the Desktop data and Health cards above the Home dashboard.",
    sources: ["components/Mobile/MobileApp.tsx", "components/Mobile/mobile.css", "components/Mobile/MobilePullCard.tsx"],
  }),
  habitsDaily: shot("30-ios-home-habits-daily.png", {
    view: "iPhone → Home → Habits → Daily",
    caption:
      "Habits Daily on the phone: date nav, Daily / Weekly / Monthly / Season / All keys, week grade and perfect output, then the habit rows with the completion footer.",
    sources: [
      "components/Home/Habits/phone/habits-phone.tsx",
      "components/Home/Habits/phone/habits-phone-page.tsx",
      "components/Home/Habits/phone/habits-phone.css",
    ],
  }),
  habitsWeekly: shot("30-ios-home-habits-weekly.png", {
    view: "iPhone → Home → Habits → Weekly",
    caption: "Habits Weekly: the seven-week grid with per-week counts and the week footer.",
    sources: ["components/Home/Habits/phone/habits-phone-week-grid.tsx", "components/Home/Habits/phone/habits-phone.tsx"],
  }),
  habitsMonthly: shot("30-ios-home-habits-monthly.png", {
    view: "iPhone → Home → Habits → Monthly",
    caption: "Habits Monthly: the month sheet of habit rows, counts, and grades.",
    sources: ["components/Home/Habits/phone/habits-phone-page.tsx", "components/Home/Habits/habit-tracker.tsx"],
  }),
  plan: shot("30-ios-home-plan.png", {
    view: "iPhone → Home → Plan → Month",
    caption:
      "Plan Month on the phone: the month grid, the day list under it, and the Season / Month / Week / Day keys.",
    sources: ["components/Home/Plan/phone/plan-phone.tsx", "components/Home/Plan/phone/plan-phone-cal.tsx"],
  }),
  planDay: shot("30-ios-home-plan-day.png", {
    view: "iPhone → Home → Plan → Day",
    caption: "Plan Day: the day's agenda and plan text on the phone.",
    sources: ["components/Home/Plan/phone/plan-phone.tsx", "components/Home/Plan/phone/plan-phone-agenda.tsx"],
  }),
  todo: shot("30-ios-home-todo.png", {
    view: "iPhone → Home → To Do → Day",
    caption:
      "To Do Day on the phone: morning priorities, Required and Assigned rows with estimate and grade, the add bar, and Log done.",
    sources: ["components/Home/ToDo/phone/phone-screen.tsx", "components/Home/ToDo/phone/use-phone-page.ts"],
  }),
  todoWeek: shot("30-ios-home-todo-week.png", {
    view: "iPhone → Home → To Do → Week",
    caption: "To Do Week: the week's tasks grouped by day with the same row keys.",
    sources: ["components/Home/ToDo/phone/phone-screen.tsx", "components/Home/ToDo/phone/use-phone-page.ts"],
  }),
  goals: shot("30-ios-home-goals.png", {
    view: "iPhone → Home → Goals",
    caption:
      "Goals on the phone: prioritized objectives with period badges, All objectives, and the goal rings and direction blocks below.",
    sources: ["components/Home/Goals/phone/goals-phone.tsx", "components/Home/Goals/phone/goals-phone-ring.tsx"],
  }),
  tracking: shot("30-ios-home-tracking.png", {
    view: "iPhone → Home → Tracking → Time Grid",
    caption:
      "Tracking Time Grid on the phone: the painted day surface, pen keys, and the Time Grid / Activity Log / Day Log / Tracking log tabs.",
    sources: ["components/Home/Tracking/phone/tracking-phone.tsx", "components/Home/Tracking/phone/phone-time-surface.tsx"],
  }),
  trackingActivity: shot("30-ios-home-tracking-activity.png", {
    view: "iPhone → Home → Tracking → Activity Log",
    caption: "Tracking Activity Log: the day's activity rows and gaps on the phone.",
    sources: ["components/Home/Tracking/phone/tracking-phone.tsx", "components/Home/Tracking/phone/use-tracking-phone.ts"],
  }),
  lists: shot("30-ios-lists.png", {
    view: "iPhone → Lists",
    caption:
      "Lists on the phone: the file manager title, Up / New List / New Folder / Settings, the Address and quick-access rows, and the folder tree.",
    sources: ["components/Lists/enhanced-list-view.tsx", "components/Mobile/mobile.css"],
  }),
  inventory: shot("30-ios-inventory.png", {
    view: "iPhone → Inventory",
    caption: "Inventory on the phone: the scene keys (Bookshelf, Closet, Kitchen, Shopping, Gems, Pharmacy) above the shelf.",
    sources: ["components/Inventory/phone/inventory-phone.tsx"],
  }),
  bim: shot("30-ios-bim.png", {
    view: "iPhone → BIM Chat",
    caption: "BIM Chat on the phone: the terminal welcome, LLM lamp, Clear, chats, new, and the numbered choice keys.",
    sources: ["components/Bim/phone/bim-phone.tsx", "components/Bim/phone/bim-phone.css"],
  }),
  planBimby: shot("30-ios-plan.png", {
    view: "iPhone → Plan",
    caption: "Plan (the Plan BIMBY) on the phone: Right now / Today / This week / Season and the send bar.",
    sources: ["components/Lab/PlanBimby/PlanBimbyPanel.tsx"],
  }),
  quickAdd: shot("30-ios-quick-add.png", {
    view: "iPhone → Quick Add",
    caption:
      "Quick Add over the shell with the keycap keyboard up: Add Idea, the idea field, Send to Inbox, Bulk and Plain, Shorthand, and Add to Inbox.",
    sources: ["components/quick-add.tsx", "components/Mobile/keyboard/mobile-keyboard.tsx"],
  }),
  inbox: shot("30-ios-inbox.png", {
    view: "iPhone → Inbox",
    caption: "The Inbox sheet over the shell, listing unclarified captures for triage.",
    sources: ["components/inbox.tsx"],
  }),
  bulkAdd: shot("30-ios-bulk-add.png", {
    view: "iPhone → Bulk Add",
    caption: "The Bulk Add sheet over the shell: the bulk field, list headers, and the add key.",
    sources: ["components/enhanced-bulk-add.tsx"],
  }),
  fromNotes: shot("30-ios-from-notes.png", {
    view: "iPhone → From Notes",
    caption: "From Notes over the shell: the Apple Notes ingest panel and its source keys.",
    sources: ["components/notes-ingest.tsx"],
  }),
  phoneNotes: shot("30-ios-phone-notes.png", {
    view: "iPhone → Phone Notes",
    caption: "Phone Notes over the shell: the Telegram Shortcut queue of dumped notes.",
    sources: ["components/iphone-notes-store.tsx"],
  }),
  rituals: shot("30-ios-rituals.png", {
    view: "iPhone → Rituals",
    caption: "The Rituals menu over the shell: day and week review keys.",
    sources: ["components/Reviews/reviews.tsx"],
  }),
  item: shot("30-ios-item.png", {
    view: "iPhone → To Do → task detail",
    caption:
      "A task opened from To Do on the phone: Item detail with Save, Complete, Missed, Card, and the Details / Scheduling / Dependencies / Subtasks / Notes / Resources / Analysis / Time tabs.",
    sources: ["components/ItemDetail/ItemDetailPopup.tsx", "components/Home/ToDo/phone/phone-screen.tsx"],
  }),
  hub: shot("30-ios-hub.png", {
    view: "iPhone → Hub",
    caption:
      "Mobile hub: the phone-link rows (Mac data, Hub, Phone edits, Location, Health, NFC) with tones and fixes, then the pull, location, health, and NFC cards.",
    sources: ["components/Mobile/hub/MobileHub.tsx", "lib/mobile/hub-checks.ts"],
  }),
  nfcHub: shot("30-ios-nfc.png", {
    view: "iPhone → NFC hub",
    caption:
      "The NFC hub page on the phone: the read-and-write explanation, tag keys, and the scan and write steps. In this browser capture the radio is not available, so the page states that.",
    sources: ["components/Mobile/nfc-hub/MobileNfcHub.tsx"],
  }),
  read: shot("30-ios-read.png", {
    view: "iPhone → Speed read",
    caption: "Speed read on the phone: the library area with its empty state and the speed controls.",
    sources: ["components/Mobile/read/MobileSpeedRead.tsx", "components/Mobile/read/mobile-read.css"],
  }),
  desk: shot("30-ios-desk.png", {
    view: "iPhone → desk (the app's start page)",
    caption:
      "The desk at iPhone width, which is what the app opens: the phone bar (Back, Forward, BRAIN2, plus, BIM, Menu), the Go keys, and the Home windows stacked for a narrow screen.",
    sources: ["components/AppHeader.tsx", "components/Mobile/phone-desk-keys.tsx", "app/page.tsx"],
  }),
}

/**
 * Screenshot the current page and save it to the reel.
 * @param {{ name: string, view: string, caption: string, sources: string[] }} meta
 */
async function capture(page, tmpDir, meta) {
  if (!want(meta.name)) return
  const tmp = path.join(tmpDir, meta.name)
  await page.screenshot({ path: tmp, fullPage: false })
  const result = addScreenshot({
    src: tmp,
    name: meta.name,
    area: "iPhone",
    view: meta.view,
    caption: meta.caption,
    appearance: FIRST,
    sources: meta.sources,
    docPath: DOC,
    index: false,
    move: true,
  })
  saved.push(result.file)
  console.log(`  ✓ ${result.file}`)
}

async function main() {
  if (!readTestLogin()) {
    throw new Error("No test account login. Run: node scripts/test-account.mjs create (docs/TEST_ACCOUNT.md)")
  }
  const status = await fetch(`${BASE}/api/auth/status`).catch(() => null)
  if (!status || !status.ok) throw new Error(`No Brain2 dev server at ${BASE}. Run: npm run dev`)

  const login = readTestLogin()
  const session = await testSession(BASE)
  if (String(session.account?.id) === "1") throw new Error("The test login resolves to user 1. Refusing to capture a personal vault.")
  const items = demoVaultItems()
  const account = session.account

  const browser = await chromium.launch({ channel: process.env.PW_CHANNEL ?? "chrome", headless: true })
  const tmpDir = mkdtempSync(path.join(os.tmpdir(), "brain2-ios-"))
  let pageError = false

  try {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 3,
      isMobile: true,
      hasTouch: true,
      userAgent: devices["iPhone 13"].userAgent,
      locale: "en-US",
    })

    // Demo fiction only: the phone window never reads the Mac's real vault.
    await context.route("**/api/persist**", (route) => {
      const req = route.request()
      const pathname = new URL(req.url()).pathname
      if (pathname === "/api/persist/health") return route.fulfill({ status: 200, contentType: "application/json", body: "{}" })
      if (req.method() === "GET" && pathname === "/api/persist") {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ items }) })
      }
      return route.fulfill({ status: 200, contentType: "application/json", body: "{}" })
    })
    await context.route("**/api/sync/status**", (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, hasData: true }) }),
    )
    await context.route("**/api/speed-read**", (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ version: 1, items: [] }) }),
    )

    // A signed-in user 3 with the demo vault in the scoped keys, before first paint.
    await context.addInitScript(
      ({ base, token, account, items, userId }) => {
        localStorage.setItem("brain2-user", userId)
        localStorage.setItem("brain2-session", token)
        localStorage.setItem("brain2-account", JSON.stringify(account))
        localStorage.setItem("brain2-hub-url", base)
        const prefix = `b2user:${userId}:`
        for (const [key, value] of Object.entries(items)) {
          if (key === "brain2-user" || key === "brain2-session" || key === "brain2-account" || key === "brain2-hub-url") continue
          localStorage.setItem(prefix + key, value)
        }
      },
      { base: BASE, token: session.token, account, items, userId: String(account.id) },
    )

    // The Next dev badge is not part of the product.
    await context.addInitScript(() => {
      const install = () => {
        const root = document.head || document.documentElement
        if (!root) return false
        if (!root.querySelector("[data-capture-hide-dev]")) {
          const style = document.createElement("style")
          style.setAttribute("data-capture-hide-dev", "")
          style.textContent = "nextjs-portal{display:none!important}"
          root.appendChild(style)
        }
        return true
      }
      if (!install()) {
        const id = setInterval(() => {
          if (install()) clearInterval(id)
        }, 30)
      }
    })

    const page = await context.newPage()
    // Lazy chunks compile on demand in dev; the box can be slow under a full capture.
    page.setDefaultTimeout(90_000)
    page.on("pageerror", (err) => {
      pageError = true
      console.warn("  pageerror:", err.message.split("\n")[0])
    })

    const body = () => page.locator(".cogs-mobile-body")
    const nav = () => page.locator(".cogs-mobile-main-tabs")
    const topbar = () => page.locator(".cogs-mobile-topbar")

    /** Scroll a locator to just under the sticky phone chrome. */
    async function scrollUnderChrome(locator) {
      await locator.evaluate((el) => {
        const chrome = document.querySelector(".cogs-mobile-chrome")
        const offset = chrome ? chrome.getBoundingClientRect().height : 0
        const y = window.scrollY + el.getBoundingClientRect().top - offset - 6
        window.scrollTo({ top: Math.max(0, y), behavior: "instant" })
      })
      await wait(400)
    }

    async function homeTab(name) {
      await body().getByRole("tab", { name, exact: true }).first().click()
      await wait(1400)
    }

    /** Sub-tabs carry counts in their names (`Daily (16)`), so match the start. */
    async function subTab(pattern) {
      await body().getByRole("tab", { name: pattern }).first().click()
      await wait(700)
    }

    async function settleTabs() {
      await scrollUnderChrome(body().getByRole("tablist").first())
      await wait(400)
    }

    /** Habits rows sit below the grade plate; show the rows, not just the summary. */
    async function showHabitRows() {
      const row = page.getByText("Drink water", { exact: true }).first()
      if (await row.count()) {
        await scrollUnderChrome(row)
        await wait(400)
      }
    }

    /**
     * The test account can be behind a Terms bump. Agree once on its behalf so
     * the capture can proceed; that is a test account, not a person.
     */
    async function passTermsGate() {
      const gate = page.getByRole("dialog", { name: "Agree to the Terms and Conditions" })
      if ((await gate.count()) === 0) return false
      console.log("  · accepting the current Terms for the test account")
      await gate.getByRole("checkbox").check()
      await gate.getByRole("button", { name: "I agree" }).click()
      await wait(2000)
      return true
    }

    /**
     * Wait for the shell behind the account session, passing a Terms bump.
     * The first render is the app (AuthGate paints children before the session
     * check), so a bare `.cogs-mobile-app` can be the flash before the gate.
     * Require the Home tabs, which only exist after the gate has cleared.
     */
    async function waitForEntry() {
      const deadline = Date.now() + 90000
      while (Date.now() < deadline) {
        if (await passTermsGate()) {
          await wait(1500)
          continue
        }
        const app = await page.locator(".cogs-mobile-app").count()
        const tabs = await page.locator(".cogs-mobile-body [role=tab]").count()
        if (app && tabs) return
        if (await page.locator("[data-testid=login-screen]").count()) {
          throw new Error("The app shows the account login. The seeded test session did not take.")
        }
        await wait(500)
      }
      throw new Error("The mobile shell did not appear within 90 s.")
    }

    /**
     * A sheet that swallows Escape leaves the shell aria-hidden behind it, so
     * the next topbar key cannot be clicked. Each sheet starts from a fresh
     * shell instead of trusting its dismiss path. The phone session and the
     * account session are both storage, so the login does not come back.
     */
    async function resetShell() {
      await page.goto(`${BASE}/mobile/`, { waitUntil: "domcontentloaded", timeout: 240000 })
      await waitForEntry()
      await wait(1200)
      await page.evaluate(() => window.scrollTo(0, 0))
    }

    async function goMobile() {
      await page.goto(`${BASE}/mobile/`, { waitUntil: "domcontentloaded", timeout: 240000 })
      await waitForEntry()
    }

    console.log(`iPhone ${BASE}/mobile/`)
    await goMobile()
    if (await page.locator("[data-testid=login-screen]").count()) {
      throw new Error("The app shows the account login. Sign in as the test account first (docs/TEST_ACCOUNT.md).")
    }
    await page.locator(".cogs-mobile-app").waitFor({ timeout: 60000 })
    await page.locator(".cogs-mobile-body").getByRole("tab", { name: "Habits", exact: true }).first().waitFor({ timeout: 120000 })
    await wait(2200)
    await page.evaluate(() => window.scrollTo(0, 0))
    await capture(page, tmpDir, SHOTS.home)

    await homeTab("Habits")
    await subTab(/^Daily/)
    await settleTabs()
    await showHabitRows()
    await capture(page, tmpDir, SHOTS.habitsDaily)
    await subTab(/^Weekly/)
    await showHabitRows()
    await capture(page, tmpDir, SHOTS.habitsWeekly)
    await subTab(/^Monthly/)
    await showHabitRows()
    await capture(page, tmpDir, SHOTS.habitsMonthly)

    await homeTab("Plan")
    await subTab("Month")
    await settleTabs()
    await capture(page, tmpDir, SHOTS.plan)
    await subTab("Day")
    await wait(800)
    await capture(page, tmpDir, SHOTS.planDay)

    await homeTab("To Do")
    await subTab("Day")
    await settleTabs()
    await capture(page, tmpDir, SHOTS.todo)
    await subTab("Week")
    await wait(900)
    await capture(page, tmpDir, SHOTS.todoWeek)

    await homeTab("Goals")
    await settleTabs()
    await capture(page, tmpDir, SHOTS.goals)

    await homeTab("Tracking")
    await settleTabs()
    await capture(page, tmpDir, SHOTS.tracking)
    await subTab("Activity Log")
    await wait(900)
    await capture(page, tmpDir, SHOTS.trackingActivity)

    await nav().getByRole("button", { name: "Lists", exact: true }).click()
    await wait(2400)
    await scrollUnderChrome(page.locator(".cogs-mobile-lists"))
    await capture(page, tmpDir, SHOTS.lists)

    await nav().getByRole("button", { name: "Inventory", exact: true }).click()
    await wait(2400)
    await scrollUnderChrome(page.locator(".inv-phone"))
    await capture(page, tmpDir, SHOTS.inventory)

    await nav().getByRole("button", { name: "BIM", exact: true }).click()
    await wait(2400)
    await scrollUnderChrome(page.locator(".bim-phone"))
    await capture(page, tmpDir, SHOTS.bim)

    await nav().getByRole("button", { name: "Plan", exact: true }).click()
    await wait(2400)
    await scrollUnderChrome(page.locator(".pb-chat"))
    await capture(page, tmpDir, SHOTS.planBimby)

    await nav().getByRole("button", { name: "Home", exact: true }).click()
    await wait(1400)
    await page.evaluate(() => window.scrollTo(0, 0))

    const sheets = [
      ["Quick Add", SHOTS.quickAdd],
      [/^Inbox/, SHOTS.inbox],
      ["Bulk Add", SHOTS.bulkAdd],
      ["From Notes", SHOTS.fromNotes],
      ["Phone Notes", SHOTS.phoneNotes],
      [/^Rituals/, SHOTS.rituals],
    ]
    for (const [name, meta] of sheets) {
      if (!want(meta.name)) continue
      try {
        await resetShell()
        await topbar().getByRole("button", { name }).click()
        await wait(900)
        await capture(page, tmpDir, meta)
      } catch (error) {
        failed.push(meta.name)
        console.warn(`  ! ${meta.name}: ${error.message.split("\n")[0]}`)
      }
    }

    if (want(SHOTS.item.name)) {
      try {
        await resetShell()
        await homeTab("To Do")
        await subTab("Day")
        await wait(900)
        await page.getByRole("button", { name: /Finish Saturday catalog/ }).first().click()
        await wait(1300)
        await capture(page, tmpDir, SHOTS.item)
      } catch (error) {
        failed.push(SHOTS.item.name)
        console.warn(`  ! ${SHOTS.item.name}: ${error.message.split("\n")[0]}`)
      }
    }

    for (const [meta, url] of [
      [SHOTS.hub, "/mobile/hub/"],
      [SHOTS.nfcHub, "/mobile/nfc/"],
      [SHOTS.read, "/mobile/read/"],
    ]) {
      if (!want(meta.name)) continue
      try {
        await page.goto(`${BASE}${url}`, { waitUntil: "domcontentloaded", timeout: 240000 })
        await wait(2800)
        await capture(page, tmpDir, meta)
      } catch (error) {
        failed.push(meta.name)
        console.warn(`  ! ${meta.name}: ${error.message.split("\n")[0]}`)
      }
    }

    if (want(SHOTS.desk.name)) {
      await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded", timeout: 240000 })
      await wait(3000)
      if (await page.locator("[data-testid=login-screen]").count()) {
        throw new Error("The desk shows the account login; the seeded test session did not take.")
      }
      await page.evaluate(() => window.scrollTo(0, 0))
      await capture(page, tmpDir, SHOTS.desk)
    }
  } finally {
    await browser.close().catch(() => {})
    rmSync(tmpDir, { recursive: true, force: true })
    if (saved.length) {
      const reel = writeReelIndex(OUT)
      console.log(`Reel — ${reel.shotCount} shots, ${reel.frameCount} frames`)
    }
  }

  console.log(`\nSaved ${saved.length} iPhone captures.`)
  if (failed.length) console.log(`Incomplete: ${failed.join(", ")}`)
  if (pageError) console.warn("Some pages logged errors; review the frames.")
}

main().catch((err) => {
  console.error(err.message || err)
  process.exit(1)
})
