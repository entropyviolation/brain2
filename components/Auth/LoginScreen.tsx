/**
 * components/Auth/LoginScreen.tsx — Log in or create a Brain2 account
 *
 * Shown by `AuthGate` on a device with no session: right after install, on a
 * new browser, or after Sign out. One screen, two keys: **Log in** (email or
 * username + password) and **Create account** (email, username, password).
 * The hub address is never asked up front. The app already knows its hub:
 * this page's origin, the downloaded desktop build's `release.json`, or the
 * iPhone build's bundled `mobile-hub.json` (`defaultHubUrl` in `lib/auth.ts`).
 * The **Hub address** field appears only when that hub does not answer, or
 * when the person presses **Use another hub**. Once shown it stays, so it
 * does not vanish mid-typing.
 *
 * Create account needs one small **I agree to the Terms and Conditions**
 * checkbox (`lib/terms.mjs`). The terms stay closed behind **Read the terms**
 * until asked for; the hub refuses a sign up without the current terms version.
 *
 * Create account never offers "I'm user 1". The hub refuses that claim from
 * a browser (`scripts/auth-api.mjs`). On the hub's Mac, when this computer
 * already has Brain2 data, the first account chooses **Keep the existing
 * data as mine** or **Start empty**. Keeping it leaves every file where it
 * is, as that new person (`legacyScope` in `scripts/accounts.mjs`). Starting
 * empty leaves those files where they are and opens a new vault. A Mac with
 * no vault yet just creates the account.
 *
 * Behind the plate is the databrain ocean lobby (`ocean-lobby.tsx`): the
 * bouncing cube, the water plane, and the sky, full screen. Dragging the
 * sky still orbits. **Hide** takes the whole plate away so the lobby can be
 * used; **Sign in** brings it back, with whatever was typed still in the
 * fields. The plate is a milled fascia (`login-card.css`). Log in and Create
 * account are latching keycaps; the submit key is the same silver cap
 * (`components/chrome`).
 */
"use client"

import { useEffect, useState, type FormEvent } from "react"
import { Keycap, Nameplate } from "@/components/chrome"
import { authStatus, cleanHubUrl, defaultHubUrl, logIn, signUp, type AuthStatus } from "@/lib/auth"
import { TERMS_VERSION } from "@/lib/terms.mjs"
import { TermsText } from "@/components/Auth/TermsText"
import { OceanLobby } from "@/components/Auth/ocean-lobby"
import "./login-card.css"

type Mode = "login" | "signup"

export function LoginScreen() {
  const [mode, setMode] = useState<Mode>("login")
  const [hub, setHub] = useState("")
  const [served, setServed] = useState(true)
  const [reach, setReach] = useState<"checking" | "ok" | "down">("checking")
  const [askHub, setAskHub] = useState(false)
  const [status, setStatus] = useState<AuthStatus | null>(null)
  const [login, setLogin] = useState("")
  const [email, setEmail] = useState("")
  const [username, setUsername] = useState("")
  const [password, setPassword] = useState("")
  const [confirm, setConfirm] = useState("")
  const [keep, setKeep] = useState<boolean | null>(null)
  const [agree, setAgree] = useState(false)
  const [showTerms, setShowTerms] = useState(false)
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [plate, setPlate] = useState(true)

  useEffect(() => {
    const start = defaultHubUrl()
    setHub(start)
    const isServed = /^https?:$/.test(window.location.protocol) && start === window.location.origin
    setServed(isServed)
    if (!start && !isServed) setAskHub(true)
  }, [])

  useEffect(() => {
    if (!hub) return
    let live = true
    setReach("checking")
    void authStatus(cleanHubUrl(hub)).then((s) => {
      if (!live) return
      setStatus(s.ok ? s : null)
      setReach(s.ok ? "ok" : "down")
      if (!s.ok && !served) setAskHub(true)
      if (s.ok && s.accounts === 0) setMode("signup")
    })
    return () => {
      live = false
    }
  }, [hub, served])

  const keepChoice = mode === "signup" && status?.canClaimOwner === true && status?.legacyVault === true

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError("")
    if (mode === "signup") {
      if (password !== confirm) return setError("The two passwords differ.")
      if (keepChoice && keep === null) return setError("Choose what happens to the data already on this Mac.")
      if (!agree) return setError("Agree to the Terms and Conditions to create an account.")
    }
    setBusy(true)
    const r =
      mode === "login"
        ? await logIn(hub, login, password)
        : await signUp(hub, {
            email,
            username,
            password,
            owner: false,
            keepExisting: keepChoice && keep === true,
            acceptTerms: TERMS_VERSION,
          })
    setBusy(false)
    if (!r.ok) setError(r.error ?? "That did not work.")
  }

  return (
    <div className="fixed inset-0 z-[1000]" data-testid="login-screen">
      <OceanLobby />
      <div className={plate ? "login-stage" : "login-stage is-away"}>
      {plate ? (
      <form
        onSubmit={submit}
        className="login-plate pointer-events-auto"
        aria-label={mode === "login" ? "Log in to Brain2" : "Create a Brain2 account"}
      >
        <div className="login-head">
          <Nameplate as="h1" face="smooth" lamp="on">BRAIN2</Nameplate>
          <Keycap type="button" plastic="mod" onClick={() => setPlate(false)}>
            Hide
          </Keycap>
        </div>
        <p className="login-note">
          {mode === "login"
            ? "Log in once. This device stays logged in."
            : "Your account keeps your own items, lists, goals, docs, settings and BIM chats."}
        </p>

        <div className="login-modes" role="group" aria-label="Log in or create account">
          <Keycap latched={mode === "login"} aria-pressed={mode === "login"} onClick={() => setMode("login")}>
            Log in
          </Keycap>
          <Keycap latched={mode === "signup"} aria-pressed={mode === "signup"} onClick={() => setMode("signup")}>
            Create account
          </Keycap>
        </div>

        {askHub ? (
          <label className="login-label">
            Hub address
            <input className="login-field" value={hub} onChange={(e) => setHub(e.target.value)} placeholder="192.168.1.20:3000" autoCapitalize="none" autoCorrect="off" />
            <span className="login-hint">
              {reach === "down"
                ? "No Brain2 Mac answers there. Check that it is on, or type its address."
                : "The Mac that runs Brain2."}
            </span>
          </label>
        ) : null}

        {mode === "login" ? (
          <label className="login-label">
            Email or username
            <input className="login-field" value={login} onChange={(e) => setLogin(e.target.value)} autoComplete="username" autoCapitalize="none" autoCorrect="off" required />
          </label>
        ) : (
          <>
            <label className="login-label">
              Email
              <input className="login-field" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
            </label>
            <label className="login-label">
              Username
              <input className="login-field" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" autoCapitalize="none" autoCorrect="off" required />
            </label>
          </>
        )}

        <label className="login-label">
          Password
          <input
            className="login-field"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete={mode === "login" ? "current-password" : "new-password"}
            minLength={mode === "signup" ? 8 : undefined}
            required
          />
        </label>
        {mode === "signup" ? (
          <label className="login-label">
            Password again
            <input className="login-field" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" required />
          </label>
        ) : null}

        {keepChoice ? (
          <fieldset className="login-who">
            <legend>This Mac already holds Brain2 data.</legend>
            <label className="login-choice">
              <input type="radio" name="keep" checked={keep === true} onChange={() => setKeep(true)} />
              <span>Keep the existing data as mine.</span>
            </label>
            <label className="login-choice">
              <input type="radio" name="keep" checked={keep === false} onChange={() => setKeep(false)} />
              <span>Start empty.</span>
            </label>
            <p className="login-hint">Keeping it leaves every item, list, note, and file on this computer as this account. Starting empty leaves those files where they are and opens a new vault.</p>
          </fieldset>
        ) : null}

        {mode === "signup" ? (
          <div className="login-agree">
            <label className="login-choice">
              <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} required />
              <span>I agree to the Terms and Conditions.</span>
            </label>
            <button type="button" className="login-link" onClick={() => setShowTerms((v) => !v)} aria-expanded={showTerms}>
              {showTerms ? "Hide the terms" : "Read the terms"}
            </button>
            {showTerms ? <TermsText className="login-terms" /> : null}
          </div>
        ) : null}

        {error ? (
          <p role="alert" className="login-alert">
            {error}
          </p>
        ) : null}

        <Keycap type="submit" className="login-go" disabled={busy}>
          {busy ? "One moment" : mode === "login" ? "Log in" : "Create account"}
        </Keycap>
        {!served && !askHub && reach === "ok" ? (
          <button type="button" className="login-link" onClick={() => setAskHub(true)}>
            Use another hub
          </button>
        ) : null}
      </form>
      ) : (
        <Keycap type="button" className="login-restore pointer-events-auto" onClick={() => setPlate(true)}>
          Sign in
        </Keycap>
      )}
      </div>
    </div>
  )
}
