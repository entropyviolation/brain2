#!/usr/bin/env node
/**
 * scripts/accounts-cli.mjs — Manage Brain2 accounts from the Mac that runs the hub
 *
 *   npm run accounts -- list
 *   npm run accounts -- reset-password <email-or-username>   (asks for the new password)
 *   npm run accounts -- sign-out <email-or-username>          (ends every session)
 *
 * Restart the hub after a change so its in-memory copy reloads.
 */
import readline from "node:readline"
import { listAccounts, resetPassword, signOutEverywhere } from "./accounts.mjs"

const [cmd, login] = process.argv.slice(2)

function ask(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
  return new Promise((resolve) => rl.question(question, (a) => (rl.close(), resolve(a))))
}

if (cmd === "list") {
  for (const a of listAccounts()) console.log(`${a.id}\t${a.username}\t${a.email}\t${a.sessions} session(s)`)
} else if (cmd === "reset-password" && login) {
  const r = resetPassword(login, await ask("New password: "))
  console.log(r.ok ? "Password changed. Every device for this account must log in again." : r.error)
  process.exitCode = r.ok ? 0 : 1
} else if (cmd === "sign-out" && login) {
  const r = signOutEverywhere(login)
  console.log(r.ok ? "Signed out on every device." : r.error)
  process.exitCode = r.ok ? 0 : 1
} else {
  console.log("Usage: npm run accounts -- list | reset-password <login> | sign-out <login>")
  process.exitCode = 1
}
