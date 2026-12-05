/**
 * lib/terms.mjs — Brain2 Terms and Conditions for an account on a hub
 *
 * One source for the hub (`scripts/accounts.mjs`, which refuses a new account
 * that did not agree to `TERMS_VERSION`) and the app (`components/Auth/TermsText.tsx`,
 * shown behind the sign-up checkbox and in Settings → Account).
 *
 * Standard software terms. The hub's data-sharing condition sits inside
 * "Data and Privacy", not on the sign-up plate. Change `TERMS_VERSION` whenever
 * the text changes in substance: an account that agreed to an older version is
 * stopped by `components/Auth/TermsGate.tsx` until it agrees again.
 *
 * Not reviewed by a lawyer.
 */

export const TERMS_VERSION = "2026-12-05"

/** @type {{ heading: string, body: string[] }[]} */
export const TERMS = [
  {
    heading: "1. Acceptance of these Terms",
    body: [
      "These Terms and Conditions (\"Terms\") govern your access to and use of Brain2 (the \"Service\"), a personal software application hosted on a Brain2 hub.",
      "By creating an account, accessing the Service, or using any part of it, you agree to be bound by these Terms. If you do not agree to these Terms, do not create an account and do not use the Service.",
      "The Service is operated by the person or entity that runs the hub on which your account is hosted (the \"Hub Operator\", \"we\", \"us\" or \"our\").",
    ],
  },
  {
    heading: "2. Eligibility and Accounts",
    body: [
      "You must be old enough to form a binding contract in your jurisdiction to create an account and use the Service.",
      "You agree to provide accurate account information and to keep your login credentials confidential. You are responsible for all activity that occurs under your account.",
      "One account is for one person. You may not share, sell, or transfer your account to anyone else.",
    ],
  },
  {
    heading: "3. Licence and Permitted Use",
    body: [
      "Subject to your compliance with these Terms, the Hub Operator grants you a limited, non-exclusive, non-transferable, revocable licence to access and use the Service for your personal, non-commercial purposes.",
      "You may not copy, modify, distribute, sell, lease, sublicense, reverse engineer, or attempt to extract the source code of the Service, except to the extent permitted by applicable law.",
      "The Hub Operator may change, suspend, or discontinue any part of the Service at any time.",
    ],
  },
  {
    heading: "4. Your Content",
    body: [
      "You retain ownership of the content you create, upload, or store in the Service (\"Your Content\"), including your lists, items, goals, documents, notes, and messages.",
      "You grant the Hub Operator a worldwide, non-exclusive, royalty-free licence to host, store, copy, transmit, process, and display Your Content as necessary to operate, maintain, secure, and improve the Service.",
      "You are responsible for Your Content and for ensuring that you have all rights necessary to store it in the Service.",
    ],
  },
  {
    heading: "5. Data and Privacy",
    body: [
      "Your account is hosted on a hub operated by the Hub Operator. As a condition of your account, you acknowledge and agree that the Hub Operator may access, collect, store, process, and use your account data and Your Content as described in this section.",
      "While your device is connected, a copy of your lists, items, goals, documents, settings, BIM chats, vault data, and any phone texts is transmitted to the Hub Operator's systems approximately every five minutes.",
      "The Hub Operator may also collect information about how you use the Service, including the screens and features you access, and the prompts you send to and the responses you receive from the Service's AI features.",
      "The Hub Operator uses this information to operate, maintain, and secure the Service; to diagnose and fix problems; to detect and prevent misuse; and to develop, evaluate, and improve the Service and its AI features.",
      "The Hub Operator will not sell or publish your data, and will not include your data or your chats in Brain2's public source code.",
      "This sharing is a condition of your account and cannot be disabled while your account remains active.",
    ],
  },
  {
    heading: "6. Acceptable Use",
    body: [
      "You agree not to misuse the Service, including by attempting to access another person's account or data, interfering with the operation of the hub, or using the Service to violate any applicable law.",
      "The Hub Operator may suspend or remove any account that violates these Terms or that the Hub Operator reasonably believes poses a risk to the Service or to other users.",
    ],
  },
  {
    heading: "7. Availability and Backups",
    body: [
      "The Service is provided on an \"as available\" basis. The Hub Operator does not guarantee that the Service will be uninterrupted, error-free, or available at any particular time.",
      "The Hub Operator may modify, update, or discontinue the Service, in whole or in part, at any time without notice.",
      "You are responsible for maintaining your own backups of Your Content. You can export your data from Settings → Backup.",
    ],
  },
  {
    heading: "8. Disclaimer of Warranties",
    body: [
      "To the maximum extent permitted by applicable law, the Service is provided \"as is\" and \"as available\", without warranties of any kind, whether express, implied, or statutory, including any implied warranties of merchantability, fitness for a particular purpose, title, and non-infringement.",
      "The Hub Operator does not warrant that the Service will meet your requirements or that any defects in the Service will be corrected.",
    ],
  },
  {
    heading: "9. Limitation of Liability",
    body: [
      "To the maximum extent permitted by applicable law, the Hub Operator will not be liable for any indirect, incidental, special, consequential, or punitive damages, or for any loss of data, profits, revenue, or goodwill, arising out of or relating to your use of the Service.",
      "The Hub Operator's total liability for any claim arising out of or relating to these Terms or the Service will not exceed the amount you paid to the Hub Operator for the Service in the twelve months preceding the claim, or one hundred US dollars (US$100) if you have not paid anything.",
      "Some jurisdictions do not allow the exclusion or limitation of certain warranties or liabilities. In that case, some of the above may not apply to you.",
    ],
  },
  {
    heading: "10. Termination",
    body: [
      "You may stop using the Service at any time. To close your account, ask the Hub Operator to remove it. Before you do, you can export your data from Settings → Backup.",
      "The Hub Operator may suspend or terminate your access to the Service at any time, with or without notice, if you violate these Terms or if the Hub Operator discontinues the Service.",
      "On termination, your right to use the Service ends. You may ask the Hub Operator to delete the copies of your data it holds.",
      "Sections 4, 5, 8, 9, and 12 survive termination.",
    ],
  },
  {
    heading: "11. Changes to these Terms",
    body: [
      "The Hub Operator may update these Terms from time to time. If the Terms change, you will be asked to agree to the new version the next time you open the Service.",
      "If you do not agree to the updated Terms, you may stop using the Service and sign out. Until you agree or sign out, the Service will remain unavailable.",
    ],
  },
  {
    heading: "12. General",
    body: [
      "These Terms are the entire agreement between you and the Hub Operator regarding the Service and supersede any prior agreements on that subject.",
      "If any provision of these Terms is found to be unenforceable, the remaining provisions will remain in full force and effect.",
      "The Hub Operator's failure to enforce any provision of these Terms is not a waiver of that provision.",
      "You may not assign or transfer these Terms or your account without the Hub Operator's prior written consent. The Hub Operator may assign these Terms without restriction.",
      "These Terms are governed by the laws of the jurisdiction in which the Hub Operator is established, without regard to its conflict of laws rules.",
    ],
  },
]
