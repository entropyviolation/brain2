//
//  NotesPlugin.swift — BrainNotes: open the iPhone Notes reader shortcut
//
//  iOS does not let an app read Notes. The Brain2 Docs Notes shortcut does.
//  openReader runs it with the one-time Mac URL. installReader adds the
//  signed shortcut shipped in this app.
//
//  JS side: lib/mobile/notes-bridge.ts. Registered in AppViewController.swift.
//

import Capacitor
import UIKit

@objc(NotesPlugin)
public class NotesPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "NotesPlugin"
    public let jsName = "BrainNotes"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "openReader", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "installReader", returnType: CAPPluginReturnPromise),
    ]

    @objc func openReader(_ call: CAPPluginCall) {
        guard let urlString = call.getString("url")?.trimmingCharacters(in: .whitespacesAndNewlines), !urlString.isEmpty else {
            call.reject("Missing the notes address")
            return
        }
        var allowed = CharacterSet.alphanumerics
        allowed.insert(charactersIn: "-._~")
        guard let text = urlString.addingPercentEncoding(withAllowedCharacters: allowed),
              let link = URL(string: "shortcuts://run-shortcut?name=Brain2%20Docs%20Notes&input=text&text=\(text)") else {
            call.reject("Could not build the Notes link")
            return
        }
        DispatchQueue.main.async {
            UIApplication.shared.open(link, options: [:]) { ok in
                if ok {
                    call.resolve()
                } else {
                    call.reject("The Brain2 Docs Notes shortcut is not installed. Tap Install reader.")
                }
            }
        }
    }

    @objc func installReader(_ call: CAPPluginCall) {
        guard let file = Bundle.main.url(forResource: "Brain2 Docs Notes", withExtension: "shortcut") else {
            call.reject("This build does not include the Notes reader.")
            return
        }
        DispatchQueue.main.async {
            UIApplication.shared.open(file, options: [:]) { ok in
                if ok {
                    call.resolve()
                } else {
                    call.reject("Could not open the reader shortcut.")
                }
            }
        }
    }
}
