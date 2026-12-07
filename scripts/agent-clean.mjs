#!/usr/bin/env node
/**
 * scripts/agent-clean.mjs — A clean-room checkout for a coding agent.
 *
 * The private docs library (docs/, readme/, every README) and the design rules
 * live only in the main checkout. This makes a second git worktree beside it
 * where an agent sees the code and a tiny map, and nothing else:
 *
 *   - no docs, no READMEs, no design rule files (.cursor/rules is removed here)
 *   - CLAUDE.md and AGENTS.md are replaced by a short map plus the test account
 *   - node_modules is linked from the main checkout
 *   - .claude/settings.local.json denies reads of every other checkout's docs
 *
 * The swapped files are marked skip-worktree, so they never show as changes and
 * are never committed. Work in the clean room goes on its own branch.
 *
 *   node scripts/agent-clean.mjs [name]            make or repair ../<repo>-<name> (default name: clean)
 *   node scripts/agent-clean.mjs [name] --sync     fast-forward its branch to main first
 *   node scripts/agent-clean.mjs [name] --launch   then start `claude` there
 *
 * The deny rules stop the Read, Grep and Glob tools. A shell command can still
 * cat a file by absolute path, so the map tells the agent not to look.
 */
import { execFileSync, spawnSync } from "node:child_process"
import fs from "node:fs"
import path from "node:path"

const args = process.argv.slice(2)
const flags = new Set(args.filter((a) => a.startsWith("--")))
const name = args.find((a) => !a.startsWith("--")) ?? "clean"
if (!/^[a-z0-9][a-z0-9-]*$/i.test(name)) {
  console.error("[agent-clean] The name may use letters, digits and dashes only.")
  process.exit(1)
}

const git = (cwd, ...a) => execFileSync("git", a, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim()

const here = git(process.cwd(), "rev-parse", "--show-toplevel")
const main = path.resolve(here, git(here, "rev-parse", "--git-common-dir"), "..")
const dest = path.join(path.dirname(main), `${path.basename(main)}-${name}`)
const branch = `clean/${name}`

/** Tracked files that the clean room replaces or removes. */
const SWAPPED = ["CLAUDE.md", "AGENTS.md"]
const REMOVED_DIRS = [".cursor/rules"]

const MAP = `# Brain2 (clean room)

This checkout has no docs, no READMEs and no design rules on purpose. Work from the code and from what you see running. Do not go looking for the author's notes: do not read other Brain2 checkouts (siblings of this folder, \`../*/docs\`, \`readme/\`, any \`*.md\` there). If a task seems to need a design brief, decide from the code and say what you chose.

## Map

- \`app/\` Next.js routes and global CSS. \`app/page.tsx\` is the main screen.
- \`components/<Room>/\` one folder per room (Lists, Tracking, Scheduler, Reviews, Inventory, People, Settings, Bim, Mobile…). Shared pieces sit beside them in \`components/\`.
- \`lib/\` logic, stores and types. \`lib/bim-flow/\` is the routed-line engine; \`lib/demo-vault.ts\` and \`lib/demo-corpus/\` are the demo data.
- \`hooks/\` React hooks. \`types/\` shared types.
- \`scripts/\` node tools, hub APIs and their tests. \`tests/\`, \`e2e/\` extra tests.
- \`electron/\`, \`ios/\`, \`extensions/\`, \`deploy/\` the desktop, phone, browser and server shells.
- \`data/\` local hub data. It is gitignored; never commit it.

Tests sit beside the code as \`*.test.ts(x)\`. Run the ones for what you changed: \`npx vitest run path/to/file.test.ts\`. Lint: \`npm run lint\`.

## Run the app

\`\`\`bash
PORT=3010 BRAIN2_ALLOW_SECOND_SERVER=1 npm run dev
\`\`\`

Use port 3010 so it never fights the owner's server on 3000. This checkout has its own empty \`data/\`.

## Test account

Use it to sign in. Username \`testpilot\`, email \`testpilot@brain2.test\`. It is a normal account (not the owner) that holds demo fiction only: the River Hale persona, lists, habits, a week of plans. No real person or data.

With your dev server running on 3010:

\`\`\`bash
BRAIN2_TEST_HUB=http://127.0.0.1:3010 node scripts/test-account.mjs create   # once; saves a generated password to this checkout's .env.local
BRAIN2_TEST_HUB=http://127.0.0.1:3010 node scripts/test-account.mjs seed     # load the demo vault; safe to re-run
\`\`\`

Then open the app, choose Log in, and use the username and the \`BRAIN2_TEST_PASSWORD\` from \`.env.local\`. For a script, \`import { testSession } from "./scripts/test-account.mjs"\` returns \`{ token, account }\`; send the token as the \`X-Brain2-Session\` header on \`/api/*\`. Never paste the password into a file, a commit or chat.

## Keep safe

- The repo is public. No real person's name, real chat line or private place in code, tests or copy. Example people come from famous names (Ada Lovelace, Carl Jung, Marilyn Monroe).
- No AI attribution lines in commit messages.
- Do not commit \`.env*\`, \`data/\`, or the swapped \`CLAUDE.md\` and \`AGENTS.md\` here. They are marked skip-worktree.
- Work on branch \`${branch}\`. Do not push without being asked.
`

function exists(p) {
  try {
    fs.lstatSync(p)
    return true
  } catch {
    return false
  }
}

function otherCheckouts() {
  const out = git(main, "worktree", "list", "--porcelain")
  return out
    .split("\n")
    .filter((l) => l.startsWith("worktree "))
    .map((l) => l.slice("worktree ".length))
    .filter((p) => path.resolve(p) !== path.resolve(dest))
}

function swappedPaths() {
  const rules = git(dest, "ls-files", ".cursor/rules").split("\n").filter(Boolean)
  return [...SWAPPED, ...rules]
}

function release() {
  // Put the tracked files back so a sync or a checkout sees a clean tree.
  const paths = swappedPaths()
  git(dest, "update-index", "--no-skip-worktree", "--", ...paths)
  git(dest, "checkout", "--", ...paths)
}

function prepare() {
  const paths = swappedPaths()
  fs.writeFileSync(path.join(dest, "CLAUDE.md"), MAP)
  fs.writeFileSync(path.join(dest, "AGENTS.md"), MAP)
  for (const dir of REMOVED_DIRS) fs.rmSync(path.join(dest, dir), { recursive: true, force: true })
  git(dest, "update-index", "--skip-worktree", "--", ...paths)

  const nm = path.join(dest, "node_modules")
  if (!exists(nm) && exists(path.join(main, "node_modules"))) fs.symlinkSync(path.join(main, "node_modules"), nm)

  const deny = []
  for (const root of otherCheckouts()) {
    for (const tail of ["docs/**", "readme/**", "**/readme/**", "old_plans/**", "**/*.md"]) deny.push(`Read(/${root}/${tail})`)
  }
  const settingsDir = path.join(dest, ".claude")
  fs.mkdirSync(settingsDir, { recursive: true })
  fs.writeFileSync(path.join(settingsDir, "settings.local.json"), JSON.stringify({ permissions: { deny } }, null, 2) + "\n")

  // Keep the local settings out of git without touching the tracked .gitignore.
  const exclude = path.resolve(main, git(main, "rev-parse", "--git-common-dir"), "info", "exclude")
  const line = ".claude/settings.local.json"
  const have = exists(exclude) ? fs.readFileSync(exclude, "utf8") : ""
  if (!have.split("\n").includes(line)) {
    fs.mkdirSync(path.dirname(exclude), { recursive: true })
    fs.writeFileSync(exclude, have.replace(/\n*$/, have ? "\n" : "") + line + "\n")
  }
}

if (!exists(dest)) {
  const branchExists = (() => {
    try {
      git(main, "rev-parse", "--verify", "--quiet", `refs/heads/${branch}`)
      return true
    } catch {
      return false
    }
  })()
  if (branchExists) git(main, "worktree", "add", dest, branch)
  else git(main, "worktree", "add", "-b", branch, dest, "main")
  console.log(`[agent-clean] Made ${dest} on ${branch}.`)
} else if (flags.has("--sync")) {
  release()
  const dirty = git(dest, "status", "--porcelain")
  if (dirty) {
    console.error(`[agent-clean] ${dest} has uncommitted work. Commit or stash it, then run --sync again.`)
    prepare()
    process.exit(1)
  }
  git(dest, "merge", "--ff-only", "main")
  console.log(`[agent-clean] ${branch} now matches main.`)
}

prepare()
console.log(`[agent-clean] Ready: ${dest}`)
console.log(`[agent-clean] Start an agent there:  cd "${dest}" && claude`)

if (flags.has("--launch")) {
  const r = spawnSync("claude", [], { cwd: dest, stdio: "inherit" })
  process.exit(r.status ?? 0)
}
