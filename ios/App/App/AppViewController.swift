//
//  AppViewController.swift — The Capacitor bridge, plus Brain2's app-local plugins
//
//  Main.storyboard uses this class instead of CAPBridgeViewController.
//  Capacitor 7 finds npm plugins on its own; plugins that live in this app
//  target are registered here.
//
//  BrainKeyboard lives here too. While the keycap deck is up, the bottom edge
//  is deferred, so iOS stops holding taps on the bottom row while it checks
//  for a home swipe. Home then takes a second swipe, the same as a game.
//  JS side: lib/mobile/keyboard-bridge.ts.
//
//  BrainStatusInk sets the status bar's ink (dark while BIM chat's silver
//  runs up under it). JS side: lib/mobile/status-ink.ts.
//
//  For the deck's crash log (components/Mobile/keyboard/deck-log.ts) the app
//  notes an uncaught native exception and iOS memory warnings in UserDefaults.
//  The next start reads them with `BrainKeyboard.lastExit`, which clears them.
//  It also tells the page when the iOS keyboard shows or hides and when the app
//  leaves or regains active, so the deck's close log shows what iOS did just
//  before a close (`brain2SystemKeyboardShow` / `Hide`, `brain2AppResign` / `Active`).
//

import Capacitor
import UIKit
import WebKit

/// Serves the Next static export by its folders. Capacitor's own router sends
/// every path without an extension to the root `index.html`, so
/// `capacitor://localhost/mobile/` painted the desktop page and the phone shell
/// (and its Mac vault load) never ran.
struct StaticExportRouter: Router {
    var basePath: String = ""

    func route(for path: String) -> String {
        let pathUrl = URL(fileURLWithPath: path)
        guard pathUrl.pathExtension.isEmpty else { return basePath + path }
        let trimmed = path.hasSuffix("/") ? String(path.dropLast()) : path
        if !trimmed.isEmpty {
            for candidate in [trimmed + "/index.html", trimmed + ".html"] {
                if FileManager.default.fileExists(atPath: basePath + candidate) {
                    return basePath + candidate
                }
            }
        }
        return basePath + "/index.html"
    }
}

class AppViewController: CAPBridgeViewController {
    var deckOpen = false {
        didSet {
            guard deckOpen != oldValue else { return }
            setNeedsUpdateOfScreenEdgesDeferringSystemGestures()
        }
    }

    override var preferredScreenEdgesDeferringSystemGestures: UIRectEdge {
        deckOpen ? .bottom : []
    }

    override func router() -> Router {
        StaticExportRouter()
    }

    /// `BrainWebView` hides the stock Cut / Copy / Paste bubble; the deck draws Brain2's own (TextPlugin.swift).
    override func webView(with frame: CGRect, configuration: WKWebViewConfiguration) -> WKWebView {
        BrainWebView(frame: frame, configuration: configuration)
    }

    /// A memory warning is noted for the next start and told to the page now (`brain2MemoryWarning`).
    override func didReceiveMemoryWarning() {
        super.didReceiveMemoryWarning()
        DeckExitNotes.noteMemoryWarning()
        bridge?.triggerWindowJSEvent(eventName: "brain2MemoryWarning")
    }

    /// iOS events the deck's close log wants in its trail. Each becomes a window event in the page.
    private func watchSystemForDeckLog() {
        let pairs: [(Notification.Name, String)] = [
            (UIResponder.keyboardWillShowNotification, "brain2SystemKeyboardShow"),
            (UIResponder.keyboardWillHideNotification, "brain2SystemKeyboardHide"),
            (UIApplication.willResignActiveNotification, "brain2AppResign"),
            (UIApplication.didBecomeActiveNotification, "brain2AppActive"),
        ]
        for (name, event) in pairs {
            NotificationCenter.default.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in
                self?.bridge?.triggerWindowJSEvent(eventName: event)
            }
        }
    }

    override func capacitorDidLoad() {
        DeckExitNotes.install()
        watchSystemForDeckLog()
        bridge?.registerPluginInstance(LocationPlugin())
        bridge?.registerPluginInstance(NfcPlugin())
        bridge?.registerPluginInstance(HealthPlugin())
        bridge?.registerPluginInstance(SpeechPlugin())
        bridge?.registerPluginInstance(RemindersPlugin())
        bridge?.registerPluginInstance(KeyboardPlugin())
        bridge?.registerPluginInstance(TextPlugin())
        bridge?.registerPluginInstance(NotesPlugin())
        bridge?.registerPluginInstance(StatusInkPlugin())
        bridge?.registerPluginInstance(AmbientPlugin())
        bridge?.registerPluginInstance(NotifyPlugin())
    }
}

/// The ink of the clock, signal and battery. BIM chat paints its silver up under the status bar, so while it is
/// open the page asks for dark ink; closing it gives the bar back to iOS (`.default`, light ink in dark mode).
/// JS side: lib/mobile/status-ink.ts.
@objc(StatusInkPlugin)
public class StatusInkPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "StatusInkPlugin"
    public let jsName = "BrainStatusInk"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "set", returnType: CAPPluginReturnPromise),
    ]

    @objc func set(_ call: CAPPluginCall) {
        let dark = call.getBool("dark") ?? false
        DispatchQueue.main.async {
            (self.bridge?.viewController as? CAPBridgeViewController)?.setStatusBarStyle(dark ? .darkContent : .default)
            call.resolve()
        }
    }
}

@objc(KeyboardPlugin)
public class KeyboardPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "KeyboardPlugin"
    public let jsName = "BrainKeyboard"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "setDeck", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "lastExit", returnType: CAPPluginReturnPromise),
    ]

    @objc func setDeck(_ call: CAPPluginCall) {
        let open = call.getBool("open") ?? false
        DispatchQueue.main.async {
            (self.bridge?.viewController as? AppViewController)?.deckOpen = open
            call.resolve()
        }
    }

    /// What the app noted natively since the last read: an uncaught exception, recent memory warnings.
    @objc func lastExit(_ call: CAPPluginCall) {
        call.resolve(DeckExitNotes.take())
    }
}

/// Native notes for the deck's crash log. Written as things happen, read and cleared on the next start.
enum DeckExitNotes {
    static let exceptionKey = "brain2.deck.lastException"
    static let memoryKey = "brain2.deck.memoryWarnings"

    static func install() {
        NSSetUncaughtExceptionHandler { exception in
            let stack = exception.callStackSymbols.prefix(8).joined(separator: " / ")
            let text = "\(exception.name.rawValue): \(exception.reason ?? "") | \(stack)"
            UserDefaults.standard.set(String(text.prefix(900)), forKey: "brain2.deck.lastException")
            UserDefaults.standard.synchronize()
        }
    }

    static func noteMemoryWarning() {
        var list = UserDefaults.standard.stringArray(forKey: memoryKey) ?? []
        list.append(ISO8601DateFormatter().string(from: Date()))
        UserDefaults.standard.set(Array(list.suffix(5)), forKey: memoryKey)
    }

    static func take() -> [String: Any] {
        var notes: [String: Any] = [:]
        if let exception = UserDefaults.standard.string(forKey: exceptionKey) { notes["exception"] = exception }
        if let list = UserDefaults.standard.stringArray(forKey: memoryKey), !list.isEmpty { notes["memoryWarnings"] = list }
        UserDefaults.standard.removeObject(forKey: exceptionKey)
        UserDefaults.standard.removeObject(forKey: memoryKey)
        return notes
    }
}
