# Keycap deck, text menu, selection handles, crash log

_Split from `components/Mobile/README.md` on 2026-12-02._ Paths are from the repo root unless they start with `keyboard/` (that is `components/Mobile/keyboard/`).

## Keycap deck: dropped letters and sudden closes

_Last mapped: 2026-11-01._ Seen in BIM Chat on the iPhone app. Three bugs: a letter missed now and then, the deck closing mid-typing, and then BIM Chat itself closing. What changed:

- **Companion strips.** _Last mapped: 2026-12-01._ A strip that rides on the deck marks itself `data-m-kb-companion` (`DECK_COMPANION_ATTR` in `keyboard/keyboard-logic.ts`). A tap there is treated as a tap on the deck: it does not count as leaving the field, and its click does not close the deck. A key inside it marked `data-m-kb-leave` does close the deck. The Docs format bar is the first one.
- **No dead gaps.** The deck takes every touch, not each cap (`onDeckDown` in `keyboard/mobile-keyboard.tsx`). A tap in the 5–6px gap between caps, or on the deck's edge, goes to the nearest cap (`nearestKey` in `keyboard-logic.ts`, which weighs a vertical miss more than a sideways one). Caps register their action in a `WeakMap`; they no longer have their own pointer handlers. A pressed cap gets `.is-down`, because cancelled touches leave iOS `:active` unreliable.
- **Fingers are counted.** The old `holding` flag went off 80 ms after any key lifted. The timer was never cleared, so with two thumbs it could go off while the next key was still down, and a blur then closed the deck. Each pointer is now tracked by id and leaves the set 80 ms after it lifts.
- **Grace close.** A blur that hide, return, or a closed field did not ask for leaves the deck up for 350 ms. A key tap in that time refocuses the field and types. Before this, the deck vanished and the next keystroke hit the dialog scrim, which Radix read as a tap outside, so BIM Chat closed.
- **Bottom edge.** While the deck is open, `BrainKeyboard` (in `ios/App/App/AppViewController.swift`, JS `lib/mobile/keyboard-bridge.ts`) defers the bottom screen edge. iOS then stops holding bottom-row taps while it checks for a home swipe. Home takes a second swipe while the deck is up. Reachability is not covered.
- **BIM log memoized.** `ChatLog` in `components/Bim/console/bim-console.tsx` no longer re-renders on each keystroke.

Second pass, same day:

- **Space shows at once.** A focused field is now typed through `document.execCommand` (`insertText`, `delete`), the browser's own editor. Setting `.value` left the iOS caret before a trailing space until the next key. The value setter stays as the fallback. Undo now works too.
- **No screen jerk.** In the iPhone app every field is armed (`inputmode=none`) as it lands in the page, by a `MutationObserver`, and stays armed after blur. Quick Add focuses its box on open; before, that summoned the system keyboard for a moment, and iOS shoved the whole screen down under the status bar. `revealField` no longer calls `scrollIntoView`; it scrolls only the field's nearest scrolling box, and the page only when the field is outside a fixed layer.
- _Last mapped: 2026-12-02._ `revealField` follows the caret line (`caretRevealBottom` in `keyboard-logic.ts`). `recover()` and the shield after an unasked close put the caret back from memory; they jump to the end only when nothing was saved.
- **Slides up.** The deck rises from the bottom edge (260 ms). Reduced motion turns it off. It does not slide down yet.
- **Mic cap.** A mic glyph at rest. While listening the cap stays pushed in, with a red square LED (`.is-live`, `.m-kb-led`), not the green CRT.
- **Dictation keeps earlier words.** After a pause iOS starts a fresh transcript. `SpeechPlugin.swift` now keeps the words before the pause (`committed`), so "hello", a pause, then "world" reads "hello world". A new transcript is spotted three ways: iOS marks the utterance ended (`speechRecognitionMetadata`, iOS 14.5+) and the next text does not continue it; the text shrinks to half or less of a 4+ word transcript; or a partial comes 0.7 s or more after the last one and starts on a different word. The gap rule alone missed fast resets and ones that began on the same word, so long dictation was wiped mid-listening. _Last mapped: 2026-12-05._ Start skips the permission prompts once both are granted, and sets the audio session up on every start (another sound may have changed it).
- **Dictation no longer crashes or wipes words.** `SpeechPlugin.swift` refuses a mic with no valid input format (it threw an uncatchable exception in `installTap`), ignores late callbacks from an ended task (a quick stop then start killed the new session), and keeps the words heard when stop brings an empty last result. `mobile-keyboard.tsx` also skips an empty report once words are written. _Last mapped: 2026-11-09._

Third pass, 2026-11-02 (closes still happened, only inside pop-ups):

- **Deck taps stop at the deck.** `onDeckDown` stops `pointerdown` from reaching `document`. A Radix dialog hears it there, waits for a click for touch, and the deck swallows that click. Once the deck re-rendered or closed, the dialog judged a tap on a node that was gone as outside and closed the whole pop-up.
- **The page's own blur no longer closes the deck.** Only a blur within 900 ms of a tap outside the deck starts the 350 ms close. Any other blur (a re-render, a dialog moving focus) leaves it up, and the next key refocuses the field (`revive` now always runs). A tap on the page with no field focused puts it away.
- **Return no longer arms a close.** `closing` was set by any return except a newline and cleared only on blur, so after a submit (a chat box) the next stray blur closed the deck with no safety net. Only a return that blurs sets it, and it expires after 500 ms.
- **Mic cap.** Icon and LED are centered on the face. Listening is the same pressed modifier cap as any held key, with a brick-red LED (`#7A3C31` to `#78292E`).

Fourth pass, 2026-12-02 (_Last mapped: 2026-12-02_). Still seen: the deck dropping mid-typing in BIM Chat, and Quick Add closing outright. Both start with the deck closing while you type: your next tap then lands on the dialog's scrim, and Radix closes the window. A headless run (iPhone user agent, the Capacitor flag, the test account from `docs/TEST_ACCOUNT.md`) typed 1,000+ letters through three phone reloads from the Mac without a close, so the reload is not it. It did close the deck each time Send took the focus. What changed:

- **A key beside the field keeps the deck.** A tap on a button in the same pop-up (Send, a quick key, an answer chip) that pulls focus off the field no longer closes the deck: the field gets the focus back (`tapKeepsField` in `keyboard-logic.ts`). Close, minimize, hide, cancel, back, links and the deck's leave keys still leave.
- **A field drawn again is found again.** A focused field that a re-render removes used to close the deck at once, or leave it typing into nothing (WebKit and Chromium fire no blur for a removed field). The deck now remembers what the field is called (`fieldName`: tag, label, id, name, pop-up) and types on in the copy drawn in its place, caret at the end (`findFieldNamed`). It waits 400 ms for that copy before it gives up.
- **A shield after a close nobody asked for.** When the deck closes on its own (the field is gone for good, or a stray blur ran out its grace), a clear pad where it stood catches taps for 700 ms (`.m-keyboard-shield`). A finger already on its way to a key no longer closes the pop-up behind; the tap brings the field back if it is still there.
- **Each such close is noted.** The last 30 go to `localStorage` `m-kb-close-log` (off the vault): time, reason, field. Read them in Safari's Web Inspector on the phone when a close still happens.
- **BIM chat key sound.** While BIM Chat is open and its speaker key is on, the deck's keys click like the console's keys (`foleyHere`, `keyDown` / `keyUp` in `lib/key-foley.ts`). The first deck `touchend` starts Web Audio (`unlockFoley`): iOS allows it only there.

Fifth pass, 2026-12-02 (_Last mapped: 2026-12-02_). A screen recording showed the deck dropping in BIM Chat right after "123" then "." while replying to a card. The cause was not proven from the recording. What changed:

- **A page click needs a page touch.** The deck puts itself away on a click on the page only when a touch outside the deck began it (within 900 ms, on the same element). A click on a cap that a board swap (123, ABC) took out of the page, or a click iOS sends with no outside touch, no longer closes it.
- **Every close goes to the Mac.** Each close nobody asked for, and each close from a page tap, now also records the board, the time since the last outside touch, what that touch hit, and what had focus. In the iPhone app it is posted to the Mac's `POST /api/phone-kb-log` (`scripts/persist-api.mjs`, same LAN and token gate as `/api/persist`) and appended to `data/phone-kb-close-log.jsonl` (gitignored). The next close can be read on the Mac without Safari's Web Inspector.

Sixth pass, 2026-12-02 (_Last mapped: 2026-12-02_). A screen recording showed the deck dropping in BIM Chat right after a top-row key, then coming back in capitals. The Mac log from the fifth pass stayed empty: the dev server was started before `/api/phone-kb-log` existed, so the phone's posts got a 404 (restart `npm run dev` after editing `scripts/persist-api.mjs`). Read from the video: a thumb going for the top row lands a few pixels above the deck, on the chat well's padding. That counted as a tap outside, the box blurred, and the grace close put the deck away. The next key hit the shield. What changed:

- **A strip above the deck.** `.m-keyboard::before` reaches 20px above the top row. A touch there is a deck touch and goes to the nearest top-row cap. The Docs format bar sits above it (z-index 14001) and keeps its taps.
- **A slip while typing is not leaving.** A tap off the deck within 1.2 s of the last key, or within 20px above the deck, is a slip (`typingSlip`, `TYPING_MS`, `NEAR_DECK_PX` in `keyboard-logic.ts`). The deck stays and the field gets the focus back. A close, hide or back key, a link, a deck leave key (`leaveKey`), or another field still leaves.
- **Caret at the end after the shield.** A tap on the shield that brings the field back puts the caret at the end. Before, it could land at 0, and the deck showed capitals.
- **No focus ring while the deck is up.** `html.m-keyboard-open` drops the navy focus outline on every field (`mobile-keyboard.css`). The desk keeps it.

Look, 2026-12-02 (_Last mapped: 2026-12-02_). Shift is the iOS arrow (`ShiftArrow` in `keyboard/mobile-keyboard.tsx`): an outline on the modifier cap at rest, filled on the pale letter face when on, and a bar under it for caps lock. It was a word cap that turned CRT green. Legends are Chakra Petch 600 (21px letters, 15px modifiers), the user's pick, loaded by `lib/fonts/deck-face.ts` and set on the deck root; they were SF Pro Rounded bold.

Seventh pass, 2026-12-02 (_Last mapped: 2026-12-02_). The Mac log (`data/phone-kb-close-log.jsonl`) finally caught the closes. Four of five were "tapped the page" inside BIM Chat: the Settings key, the sound key, "How BIM got here", and a chat message. The fourth pass let a key beside the field keep the deck, but only in the blur handler. The page-click handler never asked, so the click that followed closed the deck anyway. What changed:

- **The click asks the same question as the blur.** `onClick` returns when `tapKeepsField` says the tap stays.
- **Inside a pop-up, only leaving leaves.** `tapKeepsField` now keeps the deck for plain text in the field's pop-up too, not only keys. A close, hide or back key, a link, another field, or anything outside the pop-up still puts it away. On the bare page a tap on text still does.

Eighth pass, 2026-12-02 (_Last mapped: 2026-12-02_). The deck still closes unasked often enough to get in the way. The Mac log had 14 lines, all from BIM Chat. Seven came before the seventh pass fixed page taps. Three came after tapping a conversation in the drawer, and the drawer row was gone by the blur. A removed node is in no pop-up, so `tapKeepsField` said leave. What changed:

- **Keep is judged at the touch.** `onPointer` asks `tapKeepsField` while the target is still in the page (`outsideKeeps`). The blur uses that answer when the target is gone. A conversation pick or a chip that removes itself keeps the deck.
- **One removal, one close.** The observer and the blur both started `awaitRedraw`, so a removed field closed and logged twice. Now one wait runs at a time.
- **Every close is logged.** Each line has `kind: "close"`, the last 12 crumbs from `deck-log.ts` (`recentCrumbs`), and `sinceKeyMs`. Hide and a blurring return log with `asked: true`, so a gap tap that resolves to hide shows up. A close that no code path claims logs as `no reason recorded`.
- **What iOS did.** `AppViewController.swift` posts `brain2SystemKeyboardShow` / `Hide` and `brain2AppResign` / `Active` to the page, and they land in the crumbs. The iOS keyboard showing while the deck is up sends a `system-keyboard` report: a field got focus before it was armed.
- **Away from the Mac.** A line the Mac does not take waits in `localStorage` `m-kb-unsent` (last 40) and goes with the next send or the next start.
- **Read it.** `npm run kb:log` (`scripts/kb-close-report.mjs`) counts closes by reason and outside tap, and prints the last ones with their crumbs. Use `--since <ISO time>` to see only lines after a fix, and `--last N` to set how many it prints.

Ninth pass, 2026-12-02 (_Last mapped: 2026-12-02_). The first evening of the eighth-pass log answered it. All 11 closes after the install were the deck's own hide key, logged `asked: true`. Each came 7–500 ms after a letter, a space or a board key, in the middle of a sentence. The hide cap sat between space and return, and `nearestKey` gave it any tap that missed them. The one `exit` that evening was the reinstall closing the app, not a crash. What changed:

- **Hide moved.** It now sits just right of the board key: `123 · hide · mic · space · return` on letters, `ABC · hide · space · return` on symbols, `ABC · hide · return` on the phone pad. The order was the user's pick.
- **Hide right after another key is a slip.** A hide tap within 900 ms of another key does nothing and leaves `hide ignored mid-typing` in the crumbs (`hideIsSlip`, `HIDE_SLIP_MS` in `keyboard-logic.ts`). A second hide tap, or hide after a pause, still closes the deck.
- **Mic right after another key is a slip too.** The mic cap now sits at the far left of the bottom row, away from space. A mic tap that would start dictation within 900 ms of another key does nothing and leaves `mic ignored mid-typing` in the crumbs (`micIsSlip` in `keyboard-logic.ts`). Stopping dictation always works. A second mic tap, or one after a pause, starts it. _Last mapped: 2026-12-02_

A pop-up of the pressed letter, a haptic tap, and a slide-down on close are **Planned**.

## Text menu and spelling

_Last mapped: 2026-12-02._ The phone's text menu was the stock iOS bubble, and with the deck up (`inputmode=none`) it offered no spelling guesses. The iPhone app now hides that bubble: `BrainWebView` in `ios/App/App/TextPlugin.swift` answers no to every edit action and strips the edit menus, and `AppViewController` builds it as the app's web view. Long-press still selects. The deck draws its own menu instead (`keyboard/text-menu.tsx`, logic in `keyboard/text-menu-logic.ts`) in the desk spell menu's face (`components/spell-menu.css`: silver plate, the misspelled word on a CRT strip, guesses in their own case, commands in caps), with 44px rows and a pointer at the tap. It is mounted beside the deck as a companion strip, so its taps keep the field and the deck.

- **Spelling.** A tap on a misspelled word offers up to three guesses and **Learn**. iOS still draws the red underline under misspelled words. One misspelled word selected does the same. A guess replaces the word in place. The words come from UITextChecker in the phone's language through `BrainText` (`lib/mobile/text-bridge.ts`); answers are cached for the session.
- **Edit keys.** A tap on the caret offers Paste, Select, Select All. A selection that has stood still for 320 ms offers Cut, Copy, Paste, Select All. Paste shows only when the pasteboard holds text (`canPaste` never reads it). Pasting text another app copied asks Allow Paste unless Settings → BRAIN2 → Paste from Other Apps is Allow.
- **Where it sits.** Above the tap, or below it under the status bar, never under the deck (`menuSpot`). Inputs and textareas give no rect for a selection, so the menu goes at the last touch; a contenteditable uses its selection rect.
- Typing, a scroll, a blur, or any other tap puts it away.
- _Last mapped: 2026-12-02._ **Handles stay free.** A selection menu sits 34px off the touch (`HANDLE_GAP`), clear of the knob iOS draws on each handle; at 14px it covered the start knob. A touch on the strip outside its keys puts it away and goes through.

## Selection handles in a dialog

_Last mapped: 2026-12-02._ In BIM Chat (and any modal pop-up) a long-press selected text, but neither handle would move. The dialog's scroll lock (`react-remove-scroll`, under Radix) cancels every `touchmove` that no box under the finger can scroll that way. A handle drag is mostly sideways over plain text, so each one was cancelled. `keyboard/selection-handles.ts` stops a one-finger `touchmove` at the window, before the lock, while some text is selected. The body stays locked by the lock's `overflow: hidden`. The deck installs it on mount, so it runs on the desk page in the iPhone app and in the phone shell. A hold on a chat line that selected text no longer opens the line menu (`line-menu.tsx`). Not yet tried on the phone.

## Deck crash log

_Last mapped: 2026-12-02._ To find why the deck crashes, `keyboard/deck-log.ts` keeps a flight recorder: field opens and closes, board swaps, key kinds (`letter`, `glyph`, or a modifier's name, never the text), the mic, text menu picks, app hide and show, iOS memory warnings. It sends reports to the Mac on the same pipe as the close log (`/api/phone-kb-log` → `data/phone-kb-close-log.jsonl`, with a `kind`), and keeps the last 20 in `localStorage` `m-kb-crash-log`.

- **`exit`**: the last page ended without `pagehide`. A web view content crash (Capacitor reloads the page) or a kill leaves the alive mark `m-kb-alive` behind; the next start reports it with that page's crumbs. `hidden: true` means it ended in the background. The native side (`DeckExitNotes` in `ios/App/App/AppViewController.swift`, `BrainKeyboard.lastExit`, `lastExitNotes` in `lib/mobile/keyboard-bridge.ts`) adds an uncaught native exception and recent memory warnings.
- **`js-error`**: an uncaught error or rejection while the deck is up or used in the last 10 s.
- **`deck-error`**: a key, its repeat, the key sound, the text menu, or the mic threw. It is caught, noted, and the deck carries on. A render error is caught by the `MobileKeyboard` boundary, which starts the deck over closed (three tries, then off) instead of blanking the page.

A Swift crash that is not an exception (a force unwrap, `fatalError`) still shows only as an `exit`; its stack is in Xcode → Devices → View Device Logs.

Spelling outside the iPhone app is **Planned**.
