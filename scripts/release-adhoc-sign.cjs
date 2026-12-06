/**
 * scripts/release-adhoc-sign.cjs — electron-builder `afterPack` for `npm run release`
 *
 * A free Apple ID has no Developer ID, so electron-builder skips signing. On an
 * Apple-chip Mac an unsigned bundle whose resources changed reads as
 * "damaged" and has no Open Anyway. An ad-hoc signature (`codesign -s -`)
 * makes it a plain "unidentified developer" app that Privacy & Security can
 * open once. Runs before the zip and dmg are made, so both carry it.
 *
 * No hardened runtime: library validation refuses ad-hoc frameworks.
 */
const { execFileSync } = require("child_process")
const path = require("path")

exports.default = async function adhocSign(context) {
  if (context.electronPlatformName !== "darwin") return
  const app = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`)
  execFileSync("/usr/bin/codesign", ["--force", "--deep", "--sign", "-", app], { stdio: "inherit" })
  execFileSync("/usr/bin/codesign", ["--verify", "--deep", "--strict", app], { stdio: "inherit" })
  console.log(`  • ad-hoc signed  ${app}`)
}
