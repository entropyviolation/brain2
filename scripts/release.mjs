#!/usr/bin/env node
/**
 * scripts/release.mjs — `npm run release`: publish a new Brain2 build on this hub
 *
 * One command, run on the hub Mac after a change:
 *   1. Stamps a version from the clock (`1.YYYYMMDD.HHMM`) and writes
 *      `electron/release.json` (version, build time, this hub's address, the
 *      release public key, and, when set, the relay friends' chats use). The
 *      app reads it to know where to look for updates. The relay fields are
 *      `BRAIN2_CAPTURE_BOX_URL`, `BRAIN2_CAPTURE_UPLOAD_TOKEN` and
 *      `BRAIN2_CAPTURE_PUBLIC_KEY` (env, else `.env.local`). The public key
 *      can also be derived from `~/.brain2/capture-private.key`. They stay in
 *      the packaged app; the window only sees version, time and hub address.
 *   2. Builds the web export (`npm run build`), syncs it into the iPhone
 *      project, and packs the Mac app with electron-builder (zip for the
 *      updater, dmg for the download page). Ad-hoc signed: a free Apple ID has
 *      no Developer ID.
 *   3. Packs the iPhone kit: the Xcode project and its pods, without the web
 *      export. The desktop app already carries `out/` and copies it in, so the
 *      kit is a few MB instead of 430.
 *   4. Copies the files into `data/releases/<version>/`, writes a manifest
 *      with sizes and SHA-512s, signs it with the hub's Ed25519 key, and swaps
 *      `data/releases/latest.json`. The hub serves that folder
 *      (`scripts/releases-api.mjs`) and the page at `/get`.
 *
 * The signing key is made on the first run in `~/.brain2/release-signing-key.pem`
 * (mode 600, never in the repo). Lose it and installed apps stop taking updates
 * until they are downloaded again from `/get`.
 *
 * Flags: --hub <url>   address friends' apps reach this hub at (default: the
 *                      last release's, else BRAIN2_RELEASE_HUB_URL, else this Mac's LAN address)
 *        --notes <text> what changed (default: commit subjects since the last release)
 *        --skip-build   reuse `out/` and the synced iPhone project
 *        --intel        also build for Intel Macs
 *        --no-ios       skip the iPhone kit
 *        --keep <n>     releases to keep (default 3)
 *        --dry-run      print the plan, build nothing
 */
import { spawnSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { createRequire } from "node:module"
import { fileURLToPath } from "node:url"
import { brain2Env, brain2EnvLine } from "../lib/brain2-env.mjs"
import { bestLanAddress } from "./lan-address.mjs"

const require = createRequire(import.meta.url)
const { makeKeyPair, signManifest, sha512File, verifyManifest } = require("../electron/release-sign.js")

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
/** Where builds are published. `BRAIN2_RELEASES_DIR` is for a trial run that the hub does not serve. */
export const RELEASES_DIR = process.env.BRAIN2_RELEASES_DIR || path.join(ROOT, "data", "releases")
export const KEY_FILE = path.join(os.homedir(), ".brain2", "release-signing-key.pem")
const RELEASE_JSON = path.join(ROOT, "electron", "release.json")
const PORT = 3000

/** `1.YYYYMMDD.HHMM` in local time, HHMM as a plain number (semver has no leading zeros). */
export function releaseVersion(date = new Date()) {
  const p = (n) => String(n).padStart(2, "0")
  const day = `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}`
  return `1.${day}.${date.getHours() * 100 + date.getMinutes()}`
}

/** Where friends' apps reach this hub: flag, then env, then the last release, then this Mac's LAN address. */
export function pickHubUrl({ flag = "", env = "", previous = "", lan = "" } = {}) {
  const raw = [flag, env, previous].map((s) => String(s || "").trim()).find(Boolean) || (lan ? `http://${lan}:${PORT}` : "")
  if (!raw) return ""
  try {
    return new URL(/^https?:\/\//i.test(raw) ? raw : `http://${raw}`).origin
  } catch {
    return ""
  }
}

/**
 * The relay a downloaded build posts sealed BIM chats to, or null when any piece is missing.
 * `url` is the capture box (`BRAIN2_CAPTURE_BOX_URL`), `uploadToken` the add-only token,
 * `publicKey` the X25519 key from `node scripts/capture-keygen.mjs` (not the release signing key).
 */
export function pickRelay({ url = "", uploadToken = "", publicKey = "" } = {}) {
  const next = String(url || "").trim().replace(/\/+$/, "")
  const token = String(uploadToken || "").trim()
  const key = String(publicKey || "").trim()
  if (!/^https?:\/\//.test(next) || !token || !key) return null
  return { url: next, uploadToken: token, publicKey: key }
}

/** The capture public key for a private key from `scripts/capture-keygen.mjs` (base64 PKCS8). */
export function capturePublicKey(privateKeyB64) {
  const crypto = require("node:crypto")
  const priv = crypto.createPrivateKey({ key: Buffer.from(String(privateKeyB64 || "").trim(), "base64"), format: "der", type: "pkcs8" })
  return crypto.createPublicKey(priv).export({ type: "spki", format: "der" }).toString("base64")
}

/**
 * What `electron/release.json` holds. The relay is omitted when this hub has none.
 * @param {{ version: string, builtAt: string, hubUrl: string, signingKey: string, relay?: { url: string, uploadToken: string, publicKey: string } | null }} stamp
 */
export function releaseStamp({ version, builtAt, hubUrl, signingKey, relay = null }) {
  return { version, builtAt, hubUrl, publicKey: signingKey, ...(relay ? { relay } : {}) }
}

/** One capture setting: the env, else the same line in `.env.local` or `.env`. */
function captureSetting(suffix, env, root) {
  const fromEnv = brain2Env(suffix, env)
  if (fromEnv !== undefined && String(fromEnv).trim() !== "") return String(fromEnv).trim()
  for (const name of [".env.local", ".env"]) {
    try {
      const value = brain2EnvLine(fs.readFileSync(path.join(root, name), "utf8"), suffix)
      if (value) return value
    } catch {
      /* no file */
    }
  }
  return ""
}

/** Version folders to delete so only the newest `keep` remain. Folder names sort by build time. */
export function releasesToPrune(names, keep = 3) {
  const versions = names.filter((n) => /^1\.\d{8}\.\d{1,4}$/.test(n))
  const key = (v) => {
    const [, day, hm] = v.split(".")
    return Number(day) * 10000 + Number(hm)
  }
  return versions.sort((a, b) => key(b) - key(a)).slice(Math.max(0, keep))
}

/** Files in the iPhone project's `public/` that the web export does not have (Capacitor's cordova shims). */
export function kitExtras(publicFiles, outFiles) {
  const out = new Set(outFiles)
  return publicFiles.filter((f) => !out.has(f))
}

function arg(argv, name) {
  const i = argv.indexOf(name)
  return i >= 0 ? argv[i + 1] ?? "" : ""
}

function run(cmd, args, opts = {}) {
  console.log(`[release] $ ${cmd} ${args.join(" ")}`)
  const r = spawnSync(cmd, args, { stdio: "inherit", cwd: ROOT, ...opts })
  if (r.status !== 0) throw new Error(`${cmd} ${args[0] ?? ""} failed (exit ${r.status ?? r.signal})`)
}

function git(args) {
  const r = spawnSync("git", args, { cwd: ROOT, encoding: "utf8" })
  return r.status === 0 ? r.stdout.trim() : ""
}

function walk(dir, base = dir, out = []) {
  if (!fs.existsSync(dir)) return out
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p, base, out)
    else if (e.isFile()) out.push(path.relative(base, p))
  }
  return out
}

/** Move a build file (a rename on one disk). A build is over 1 GB; a copy would need that much free again. */
function moveFile(from, to) {
  try {
    fs.renameSync(from, to)
  } catch (err) {
    if (err?.code !== "EXDEV") throw err
    fs.copyFileSync(from, to)
    fs.rmSync(from, { force: true })
  }
}

export function readLatest(dir = RELEASES_DIR) {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, "latest.json"), "utf8"))
  } catch {
    return null
  }
}

/** The hub's signing key pair. Made once; the private half never leaves `~/.brain2`. */
export function loadOrMakeKey(file = KEY_FILE) {
  if (fs.existsSync(file)) {
    const privateKey = fs.readFileSync(file, "utf8")
    const crypto = require("node:crypto")
    const publicKey = crypto.createPublicKey(privateKey).export({ type: "spki", format: "pem" }).toString()
    return { privateKey, publicKey, made: false }
  }
  const pair = makeKeyPair()
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, pair.privateKey, { mode: 0o600 })
  return { ...pair, made: true }
}

function releaseNotes(flag, previous) {
  if (flag) return flag.split(/\n|;\s*/).map((s) => s.trim()).filter(Boolean).slice(0, 15)
  const since = previous?.commit && git(["cat-file", "-t", previous.commit]) === "commit" ? `${previous.commit}..HEAD` : "-5"
  const log = git(["log", "--format=%s", "-n", "15", ...(since === "-5" ? [] : [since])])
  return log ? log.split("\n").filter(Boolean) : []
}

/** Stage the iPhone project without its web export and pack it. Returns the kit path. */
function packIosKit(stageRoot, version) {
  const stage = path.join(stageRoot, "brain2-ios-kit")
  fs.rmSync(stage, { recursive: true, force: true })
  const parts = [
    ["ios/App/", ["--exclude", "App/public/", "--exclude", "DerivedData/", "--exclude", "build/", "--exclude", "xcuserdata/"]],
    ["ios/capacitor-cordova-ios-plugins/", []],
    ["node_modules/@capacitor/ios/", []],
    ["node_modules/@capacitor/barcode-scanner/", []],
  ]
  for (const [rel, excludes] of parts) {
    const dest = path.join(stage, rel)
    fs.mkdirSync(dest, { recursive: true })
    run("rsync", ["-a", "--delete", ...excludes, path.join(ROOT, rel), dest])
  }
  const publicDir = path.join(ROOT, "ios", "App", "App", "public")
  const extras = kitExtras(walk(publicDir), walk(path.join(ROOT, "out")))
  for (const rel of extras) {
    const dest = path.join(stage, "ios", "App", "App", "public", rel)
    fs.mkdirSync(path.dirname(dest), { recursive: true })
    fs.copyFileSync(path.join(publicDir, rel), dest)
  }
  fs.writeFileSync(
    path.join(stage, "kit.json"),
    JSON.stringify({ version, bundleId: "com.cogs.mobile", webFromDesktopApp: true, extras }, null, 2) + "\n",
  )
  const kit = path.join(stageRoot, `Brain2-${version}-iphone-kit.tar.gz`)
  run("tar", ["-czf", kit, "-C", stage, "."])
  return kit
}

export async function main(argv = process.argv.slice(2), env = process.env) {
  const dryRun = argv.includes("--dry-run")
  const skipBuild = argv.includes("--skip-build")
  const withIos = !argv.includes("--no-ios")
  const intel = argv.includes("--intel")
  const keep = Math.max(1, Number(arg(argv, "--keep")) || 3)
  const previous = readLatest()
  const now = new Date()
  const version = releaseVersion(now)
  const hubUrl = pickHubUrl({ flag: arg(argv, "--hub"), env: env.BRAIN2_RELEASE_HUB_URL, previous: previous?.hubUrl, lan: bestLanAddress() })
  if (!hubUrl) throw new Error("No hub address. Pass --hub http://<this-mac>:3000")
  const notes = releaseNotes(arg(argv, "--notes"), previous)
  const commit = git(["rev-parse", "HEAD"])
  const archs = intel ? ["arm64", "x64"] : ["arm64"]

  const relayUrl = captureSetting("CAPTURE_BOX_URL", env, ROOT)
  const relayToken = captureSetting("CAPTURE_UPLOAD_TOKEN", env, ROOT)
  let relayKey = captureSetting("CAPTURE_PUBLIC_KEY", env, ROOT)
  if (!relayKey) {
    const keyFile = captureSetting("CAPTURE_PRIVATE_KEY_FILE", env, ROOT) || path.join(os.homedir(), ".brain2", "capture-private.key")
    try {
      relayKey = capturePublicKey(fs.readFileSync(keyFile, "utf8"))
    } catch {
      relayKey = ""
    }
  }
  const relay = pickRelay({ url: relayUrl, uploadToken: relayToken, publicKey: relayKey })
  const relayGap = [
    !relayUrl ? "BRAIN2_CAPTURE_BOX_URL" : "",
    !relayToken ? "BRAIN2_CAPTURE_UPLOAD_TOKEN" : "",
    !relayKey ? "BRAIN2_CAPTURE_PUBLIC_KEY or ~/.brain2/capture-private.key" : "",
  ].filter(Boolean)
  console.log(`[release] version ${version}, hub ${hubUrl}, Mac ${archs.join(" + ")}${withIos ? ", iPhone kit" : ""}`)
  console.log(relay ? `[release] friends' chats go to ${relay.url}` : `[release] no relay in this build. Still needed: ${relayGap.join(", ")}`)
  if (dryRun) {
    console.log(`[release] notes:\n  ${notes.join("\n  ") || "(none)"}`)
    return 0
  }

  const key = loadOrMakeKey()
  if (key.made) console.log(`[release] made the release signing key: ${KEY_FILE}. Back it up with your other keys.`)
  if (previous && previous.publicKey && previous.publicKey !== key.publicKey) {
    console.warn("[release] the signing key changed since the last release. Installed apps will refuse this update; friends must download again from /get.")
  }

  const releaseInfo = releaseStamp({ version, builtAt: now.toISOString(), hubUrl, signingKey: key.publicKey, relay })
  // Only the packaged app reads it (`electron/updater.js` checks `app.isPackaged`); removed after the build.
  fs.writeFileSync(RELEASE_JSON, JSON.stringify(releaseInfo, null, 2) + "\n")
  try {
    return await buildAndPublish({ argv, env, version, hubUrl, notes, commit, archs, withIos, skipBuild, keep, key, releaseInfo })
  } finally {
    fs.rmSync(RELEASE_JSON, { force: true })
  }
}

async function buildAndPublish({ env, version, hubUrl, notes, commit, archs, withIos, skipBuild, keep, key, releaseInfo }) {

  const buildEnv = { ...env, LANG: "en_US.UTF-8", LC_ALL: "en_US.UTF-8" }
  if (!skipBuild) {
    run("npm", ["run", "build"], { env: buildEnv })
    if (withIos) {
      run("node", ["scripts/mobile-ios-ats.mjs"], { env: buildEnv })
      run("npx", ["cap", "sync", "ios"], { env: buildEnv })
    }
  }
  if (!fs.existsSync(path.join(ROOT, "out", "index.html"))) throw new Error("No web export in out/. Run without --skip-build.")

  const free = fs.statfsSync ? (() => { const st = fs.statfsSync(ROOT); return st.bavail * st.bsize })() : Infinity
  if (free < 4e9) throw new Error(`Only ${(free / 1e9).toFixed(1)} GB free. A release needs about 4 GB while it builds.`)
  const stageRoot = path.join(ROOT, "dist", `release-${version}`)
  fs.rmSync(stageRoot, { recursive: true, force: true })
  run(
    "npx",
    [
      "electron-builder",
      "--mac", "zip", "dmg",
      ...archs.map((a) => `--${a}`),
      "--publish", "never",
      `-c.extraMetadata.version=${version}`,
      `-c.directories.output=${stageRoot}`,
      // No Developer ID: skip electron-builder's signing and ad-hoc sign in afterPack instead.
      "-c.mac.identity=null",
      "-c.mac.hardenedRuntime=false",
      "-c.afterPack=scripts/release-adhoc-sign.cjs",
      "-c.mac.notarize=false",
    ],
    { env: { ...buildEnv, CSC_IDENTITY_AUTO_DISCOVERY: "false" } },
  )

  const files = {}
  const dest = path.join(RELEASES_DIR, version)
  fs.mkdirSync(dest, { recursive: true })
  const built = fs.readdirSync(stageRoot)
  for (const arch of archs) {
    for (const kind of ["zip", "dmg"]) {
      const match = built.find((n) => n.endsWith(`.${kind}`) && (arch === "x64" ? !/arm64/.test(n) : /arm64/.test(n)))
      if (!match) throw new Error(`electron-builder made no ${arch} ${kind} in ${stageRoot}`)
      const name = `Brain2-${version}-mac-${arch}.${kind}`
      moveFile(path.join(stageRoot, match), path.join(dest, name))
      files[`mac-${arch}-${kind}`] = { name }
    }
  }
  if (withIos) {
    const kit = packIosKit(stageRoot, version)
    const name = path.basename(kit)
    moveFile(kit, path.join(dest, name))
    files["iphone-kit"] = { name }
  }
  for (const f of Object.values(files)) {
    const p = path.join(dest, f.name)
    f.size = fs.statSync(p).size
    f.sha512 = await sha512File(fs, p)
  }

  const manifest = signManifest(
    { version, builtAt: releaseInfo.builtAt, hubUrl, commit, notes, files, publicKey: key.publicKey },
    key.privateKey,
  )
  if (!verifyManifest(manifest, key.publicKey)) throw new Error("the new manifest does not verify")
  fs.writeFileSync(path.join(dest, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n")
  const tmp = path.join(RELEASES_DIR, `latest.json.${process.pid}.tmp`)
  fs.writeFileSync(tmp, JSON.stringify(manifest, null, 2) + "\n")
  fs.renameSync(tmp, path.join(RELEASES_DIR, "latest.json"))

  for (const old of releasesToPrune(fs.readdirSync(RELEASES_DIR), keep)) {
    fs.rmSync(path.join(RELEASES_DIR, old), { recursive: true, force: true })
    console.log(`[release] removed old release ${old}`)
  }
  fs.rmSync(stageRoot, { recursive: true, force: true })

  console.log("")
  console.log(`[release] published ${version}`)
  for (const f of Object.values(files)) console.log(`[release]   ${f.name}  ${(f.size / 1e6).toFixed(0)} MB`)
  console.log(`[release] download page: ${hubUrl}/get`)
  console.log("[release] installed apps see the update within 30 minutes, or at once from Settings → Desktop app.")
  return 0
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main().then(
    (code) => process.exit(code),
    (err) => {
      console.error(`[release] ${err instanceof Error ? err.message : err}`)
      process.exit(1)
    },
  )
}
