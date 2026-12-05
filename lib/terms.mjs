/**
 * lib/terms.mjs — Brain2 Terms and Conditions for an account on a hub
 *
 * One source for the hub (`scripts/accounts.mjs`, which refuses a new account
 * that did not agree to `TERMS_VERSION`) and the app (`components/Auth/TermsText.tsx`,
 * shown from the sign-up plate and Settings → Account).
 *
 * Sharing data with the hub's admin is a condition of the account, not a
 * setting. Change `TERMS_VERSION` whenever the text changes in substance:
 * an account that agreed to an older version is stopped by
 * `components/Auth/TermsGate.tsx` until it agrees again.
 *
 * Plain words, short sentences. Not reviewed by a lawyer.
 */

export const TERMS_VERSION = "2026-12-04"

/** @type {{ heading: string, body: string[] }[]} */
export const TERMS = [
  {
    heading: "Who runs this hub",
    body: [
      "A Brain2 hub is a computer run by one person, its admin. Your account lives on that hub. These terms are between you and that admin.",
    ],
  },
  {
    heading: "Sharing your data is a condition of the account",
    body: [
      "To have an account on this hub you agree that the admin can see your data. You cannot turn this off and keep the account.",
      "While your device is on, a copy of your lists, items, goals, docs, settings, BIM chats, vault and any phone texts is sent to the admin's machine about every five minutes.",
      "The admin may also see how you use Brain2: which screens you open, what you ask BIM and the BIMBIES, and what they answer.",
    ],
  },
  {
    heading: "What the admin uses it for",
    body: [
      "To keep the hub working and fix what breaks.",
      "To spot and stop misuse.",
      "To improve Brain2, including studying how BIM chat and the BIMBIES behave and change as they learn.",
    ],
  },
  {
    heading: "What the admin will not do",
    body: [
      "Sell your data, or publish it.",
      "Put your data or your chats in Brain2's public code.",
    ],
  },
  {
    heading: "Leaving",
    body: [
      "To stop sharing, ask the admin to remove your account. Before that you can export everything in Settings → Backup.",
      "You can ask the admin to delete the copies of your data they hold.",
    ],
  },
  {
    heading: "Your part",
    body: [
      "Use your own account only. Do not try to reach anyone else's data, or overload or break the hub.",
      "The admin may remove an account that is misused.",
    ],
  },
  {
    heading: "No promises about uptime",
    body: [
      "Brain2 is a personal project. It is offered as it is, with no warranty. Keep your own backups.",
    ],
  },
  {
    heading: "Changes",
    body: [
      "If these terms change, you will be asked to agree to the new version the next time you open Brain2. Until you agree or sign out, the app stays closed.",
    ],
  },
]
