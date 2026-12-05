/**
 * components/Auth/TermsText.tsx — The Terms and Conditions, as text
 *
 * Renders `lib/terms.mjs` (the one copy the hub also checks against). Shown
 * behind the **Terms and Conditions** link on the sign-up plate and in
 * Settings → Account.
 */
import { TERMS, TERMS_VERSION } from "@/lib/terms.mjs"

export function TermsText({ className }: { className?: string }) {
  return (
    <div className={className} data-testid="terms-text">
      <p className="font-semibold">Terms and Conditions</p>
      <p className="opacity-70">Last updated {TERMS_VERSION}</p>
      {TERMS.map((section) => (
        <section key={section.heading} className="mt-2">
          <p className="font-semibold">{section.heading}</p>
          {section.body.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </section>
      ))}
    </div>
  )
}
