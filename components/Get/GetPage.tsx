/**
 * components/Get/GetPage.tsx — Download Brain2, keep it updated, put it on the iPhone
 *
 * Served by the hub at `/get` (public, no account). Reads the signed release
 * manifest from `/api/releases/latest` (`scripts/releases-api.mjs`, written by
 * `npm run release`) and offers:
 *
 *   Mac app    the dmg for Apple chips (and Intel, when the release has it),
 *              the build time, and what changed.
 *   First open the one Gatekeeper step an app without an Apple Developer ID
 *              needs, then sign in: the app already knows this hub.
 *   Updates    the Update key in the app (`components/Release/DesktopUpdateHost.tsx`).
 *   iPhone     Xcode and an Apple ID, plug the phone in, one key in the app
 *              (`components/Settings/data/DesktopAppPanel.tsx`).
 *
 * Opened inside the desktop app (`app://`), it asks the app's own hub.
 */
"use client"

import { useEffect, useState } from "react"
import { CrtWell, Nameplate } from "@/components/chrome"
import { buildTimeLabel, desktopRelease, sizeLabel } from "@/lib/desktop-release"
import "./get-page.css"

type ReleaseFile = { name: string; size: number; url: string }
type Latest = {
  ok: boolean
  manifest?: { version: string; builtAt: string; notes?: string[]; hubUrl?: string }
  files?: Record<string, ReleaseFile>
  error?: string
}

function hubOrigin(): string {
  if (typeof window === "undefined") return ""
  if (/^https?:$/.test(window.location.protocol)) return window.location.origin
  return desktopRelease()?.hubUrl ?? ""
}

/** Chrome and Edge can say the chip; Safari cannot, so Apple chip is the default. */
async function looksIntel(): Promise<boolean> {
  const uad = (navigator as unknown as { userAgentData?: { getHighEntropyValues?: (h: string[]) => Promise<{ architecture?: string }> } }).userAgentData
  try {
    const v = await uad?.getHighEntropyValues?.(["architecture"])
    return v?.architecture === "x86"
  } catch {
    return false
  }
}

export function GetPage() {
  const [hub, setHub] = useState("")
  const [latest, setLatest] = useState<Latest | null>(null)
  const [intel, setIntel] = useState(false)
  const [isMac, setIsMac] = useState(true)

  useEffect(() => {
    const origin = hubOrigin()
    setHub(origin)
    setIsMac(/Mac|iPhone|iPad/.test(navigator.userAgent))
    void looksIntel().then(setIntel)
    if (!origin) {
      setLatest({ ok: false, error: "No hub address." })
      return
    }
    fetch(`${origin}/api/releases/latest`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j: Latest) => setLatest(j))
      .catch(() => setLatest({ ok: false, error: `Can't reach the Brain2 hub at ${origin}.` }))
  }, [])

  const files = latest?.files ?? {}
  const arm = files["mac-arm64-dmg"]
  const x64 = files["mac-x64-dmg"]
  const primary = intel && x64 ? x64 : arm ?? x64
  const secondary = primary === arm ? x64 : arm
  const kit = files["iphone-kit"]
  const m = latest?.manifest
  const appHub = m?.hubUrl || hub

  return (
    <main className="get-page" data-testid="get-page">
      <header className="get-plate get-head">
        <Nameplate as="h1" face="smooth" lamp={m ? "on" : "off"}>
          BRAIN2
        </Nameplate>
        <p className="get-lede">The desktop app, its updates, and the iPhone app, from this hub.</p>
      </header>

      <section className="get-plate" aria-labelledby="get-mac">
        <h2 id="get-mac" className="get-h">Mac app</h2>
        {!latest ? (
          <p className="get-note">Asking the hub for the newest build.</p>
        ) : !m || !primary ? (
          <p className="get-note" role="alert">
            {latest.error || "No build is published yet."}
          </p>
        ) : (
          <>
            <div className="get-row">
              <a className="b2-keycap get-key" data-plastic="seafoam" href={`${hub}${primary.url}`} download={primary.name}>
                Download for Mac{primary === x64 ? " (Intel)" : ""}
              </a>
              <CrtWell size="small" aria-label="Build">
                {buildTimeLabel(m.builtAt)}
              </CrtWell>
              <span className="get-note">{sizeLabel(primary.size)}</span>
            </div>
            {secondary ? (
              <p className="get-note">
                <a className="get-link" href={`${hub}${secondary.url}`} download={secondary.name}>
                  {secondary === x64 ? "Intel Mac" : "Apple chip Mac (M1 and later)"} instead
                </a>
              </p>
            ) : null}
            {!isMac ? <p className="get-note">Mac only for now. Windows and Linux builds are not made yet.</p> : null}
            {m.notes?.length ? (
              <details className="get-notes">
                <summary>What changed</summary>
                <ul>
                  {m.notes.slice(0, 15).map((n, i) => (
                    <li key={i}>{n}</li>
                  ))}
                </ul>
              </details>
            ) : null}
          </>
        )}
      </section>

      <section className="get-plate" aria-labelledby="get-first">
        <h2 id="get-first" className="get-h">First open</h2>
        <ol className="get-steps">
          <li>Open the downloaded file and drag Brain2 into Applications.</li>
          <li>
            Open Brain2 from Applications. macOS says it cannot check the developer, because the app is not from the App
            Store. Press Done.
          </li>
          <li>
            Open System Settings → Privacy &amp; Security, scroll to the bottom, press Open Anyway, and enter your Mac
            password. This happens once.
          </li>
          <li>
            Log in, or create an account. The hub address is already filled in{appHub ? <>: <code>{appHub}</code></> : null}.
            Your account lives on this hub, and the hub&apos;s admin sees it, as the terms at sign up say.
          </li>
        </ol>
      </section>

      <section className="get-plate" aria-labelledby="get-updates">
        <h2 id="get-updates" className="get-h">Updates</h2>
        <p>
          When a new build is here, a small Update key appears at the bottom right of Brain2. One press downloads it,
          swaps the app, and opens it again. Your data stays where it is. Settings → Desktop app and iPhone → Check now
          asks at once.
        </p>
      </section>

      <section className="get-plate" aria-labelledby="get-iphone">
        <h2 id="get-iphone" className="get-h">iPhone app</h2>
        {m && !kit ? <p className="get-note">This build has no iPhone kit yet.</p> : null}
        <ol className="get-steps">
          <li>
            Install Xcode from the{" "}
            <a className="get-link" href="macappstore://apps.apple.com/app/xcode/id497799835">
              App Store
            </a>{" "}
            (free, about 10 GB) and open it once. It is Apple&apos;s tool that puts apps on an iPhone.
          </li>
          <li>In Xcode: Settings → Accounts → + → Apple ID. A free Apple ID works.</li>
          <li>Plug the iPhone into the Mac with a cable. Unlock it and tap Trust.</li>
          <li>
            In Brain2: Settings → Desktop app and iPhone. Each lamp lights as a step is done. If the iPhone asks for
            Developer Mode: Settings → Privacy &amp; Security → Developer Mode → On.
          </li>
          <li>Press Install on iPhone. The first build takes a few minutes.</li>
          <li>
            On the iPhone: Settings → General → VPN &amp; Device Management → your Apple ID → Trust. Open Brain2 and
            log in with the same account.
          </li>
        </ol>
        <p className="get-note">
          An app signed with a free Apple ID opens for 7 days. While Brain2 runs on the Mac, it installs the iPhone app
          again by itself when the phone is plugged in or on the same Wi-Fi, and after each Mac update.
        </p>
      </section>
    </main>
  )
}
