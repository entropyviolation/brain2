import path from "node:path"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vitest/config"
import { privateAliases } from "./lib/private-alias.mjs"

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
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
    // Root `e2e/` is Playwright. `lib/e2e/` is vitest chains and runs here.
    exclude: ["**/node_modules/**", "e2e/**", "**/.mobile-build/**", "**/.claude/**"],
    // Every run is kept for the Tests page (`/lab/tests`); see the reporter.
    reporters: ["default", "./tests/test-run-reporter.ts"],
  },
  resolve: {
    alias: {
      ...privateAliases(__dirname),
      "@": path.resolve(__dirname, "."),
      "next/font/google": path.resolve(__dirname, "tests/next-font-google-mock.ts"),
    },
  },
})
