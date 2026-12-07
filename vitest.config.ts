import fs from "node:fs"
import path from "node:path"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vitest/config"
import { privateAliases } from "./lib/private-alias.mjs"

// `lib/` tests that need jsdom. Everything else in `lib/` runs under node, which is much faster.
const jsdomLib = fs
  .readFileSync(path.resolve(__dirname, "tests/jsdom-tests.txt"), "utf8")
  .split("\n")
  .filter((l) => l.trim() && !l.startsWith("#"))

const common = {
  setupFiles: ["./vitest.setup.ts"],
  // Local vs. UTC date keys are a recurring source of off-by-one-day bugs, so
  // tests run in a fixed negative-offset zone rather than the machine's.
  env: {
    TZ: "America/Los_Angeles",
    // Stand-ins from the approved example list. The app reads each user's own People rows; env is the owner's fallback (`lib/close-names.ts`).
    NEXT_PUBLIC_BRAIN2_CLOSE_NAMES: "carl",
    NEXT_PUBLIC_BRAIN2_FOLDER_ACTIVITIES: "carl/foxtide=Foxtide work",
    NEXT_PUBLIC_BRAIN2_APP_ACTIVITIES: "instagram=scrolling;photoshop=Foxtide work",
  },
  globals: true,
  css: true,
}
const skip = ["**/node_modules/**", "e2e/**", "**/.mobile-build/**", "**/.claude/**"]
const ext = "{ts,tsx,mjs}"

const alias = {
  ...privateAliases(__dirname),
  "@": path.resolve(__dirname, "."),
  "next/font/google": path.resolve(__dirname, "tests/next-font-google-mock.ts"),
}

// Three projects: `unit` (pure `lib/`, node), `integration` (`tests/integration`, jsdom),
// `ui` (components, hooks, app, electron, scripts, and the `lib/` tests listed above; jsdom).
// Root `e2e/` is Playwright. `lib/e2e/` is vitest chains and runs in `unit`.
export default defineConfig({
  plugins: [react()],
  resolve: { alias },
  test: {
    // Every run is kept for the Tests page (`/lab/tests`); see the reporter.
    reporters: ["default", "./tests/test-run-reporter.ts"],
    projects: [
      {
        extends: true,
        test: {
          ...common,
          name: "unit",
          environment: "node",
          include: [`lib/**/*.test.${ext}`],
          exclude: [...skip, ...jsdomLib],
        },
      },
      {
        extends: true,
        test: {
          ...common,
          name: "integration",
          environment: "jsdom",
          include: [`tests/integration/**/*.test.${ext}`],
          exclude: skip,
        },
      },
      {
        extends: true,
        test: {
          ...common,
          name: "ui",
          environment: "jsdom",
          include: [
            `{app,components,electron,extensions,hooks,scripts}/**/*.test.${ext}`,
            ...jsdomLib,
          ],
          exclude: skip,
        },
      },
    ],
  },
})
