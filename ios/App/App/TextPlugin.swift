//
//  TextPlugin.swift — Spelling and the clipboard for Brain2's own text menu
//
//  The keycap deck arms every field with `inputmode=none`, so iOS never sees
//  the typing and never spell-checks it. The stock Cut / Copy / Paste bubble
//  is also hidden (`BrainWebView`), because the deck draws its own menu
//  (`components/Mobile/keyboard/text-menu.tsx`). This plugin gives that menu
//  what iOS used to: UITextChecker guesses, learning a word, and the pasteboard.
//  JS side: lib/mobile/text-bridge.ts (jsName `BrainText`).
//

import Capacitor
import UIKit
import WebKit

/// The app's web view. The stock edit menu is off: Brain2 draws its own.
/// Long-press still selects; only the bubble and its items are gone.
class BrainWebView: WKWebView {
    override func canPerformAction(_ action: Selector, withSender sender: Any?) -> Bool {
        false
    }

    override func buildMenu(with builder: UIMenuBuilder) {
        super.buildMenu(with: builder)
        for menu: UIMenu.Identifier in [.standardEdit, .replace, .lookup, .share, .learn, .speech, .format, .textStyle, .spelling, .substitutions, .transformations] {
            builder.remove(menu: menu)
        }
    }
}

@objc(TextPlugin)
public class TextPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "TextPlugin"
    public let jsName = "BrainText"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "check", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "learn", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "copy", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "paste", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "canPaste", returnType: CAPPluginReturnPromise),
    ]

    private let checker = UITextChecker()

    /// The checker's name for the phone's language: "en-US" → "en_US", else the first of its family, else en_US.
    private func language() -> String {
        let have = UITextChecker.availableLanguages
        for wanted in Locale.preferredLanguages {
            let code = wanted.replacingOccurrences(of: "-", with: "_")
            if have.contains(code) { return code }
            let family = String(code.prefix(while: { $0 != "_" }))
            if let near = have.first(where: { $0 == family || $0.hasPrefix(family + "_") }) { return near }
        }
        return have.contains("en_US") ? "en_US" : (have.first ?? "en_US")
    }

    /// One word: is it misspelled, and the checker's first guesses.
    @objc func check(_ call: CAPPluginCall) {
        let word = call.getString("word") ?? ""
        DispatchQueue.main.async {
            let text = word as NSString
            let lang = self.language()
            let miss = self.checker.rangeOfMisspelledWord(
                in: word, range: NSRange(location: 0, length: text.length), startingAt: 0, wrap: false, language: lang)
            guard miss.location != NSNotFound else {
                call.resolve(["misspelled": false, "guesses": []])
                return
            }
            let guesses = self.checker.guesses(forWordRange: miss, in: word, language: lang) ?? []
            call.resolve(["misspelled": true, "guesses": Array(guesses.prefix(3))])
        }
    }

    @objc func learn(_ call: CAPPluginCall) {
        let word = call.getString("word") ?? ""
        DispatchQueue.main.async {
            if !word.isEmpty { UITextChecker.learnWord(word) }
            call.resolve()
        }
    }

    @objc func copy(_ call: CAPPluginCall) {
        let text = call.getString("text") ?? ""
        DispatchQueue.main.async {
            UIPasteboard.general.string = text
            call.resolve()
        }
    }

    /// Reading text another app copied asks "Allow Paste" unless Settings → BRAIN2 → Paste from Other Apps is Allow.
    @objc func paste(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            call.resolve(["text": UIPasteboard.general.string ?? ""])
        }
    }

    /// Whether there is text to paste. Does not read it, so it never asks.
    @objc func canPaste(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            call.resolve(["text": UIPasteboard.general.hasStrings])
        }
    }
}
