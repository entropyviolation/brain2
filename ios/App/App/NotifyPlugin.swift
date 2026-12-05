//
//  NotifyPlugin.swift — BrainNotify: reminders and BIM's messages as iPhone notifications
//
//  Two paths, both without Apple push (a personal team cannot sign it):
//
//  1. Reminders. The page hands over every reminder time for the next two weeks
//     (`schedule`). iOS keeps them and rings each one with the app closed. Ids
//     start `rem-`; each call replaces the whole `rem-` set.
//  2. BIM. `PhoneFeed` polls the Mac's `/api/phone-feed?after=<id>` and posts each
//     new notice (a Coach BIMBY brief, a reminder set on the Mac, any BIMBY's POST).
//     It polls every minute while the app runs, which is often in the background
//     (always-on listening, location), and on each iOS background refresh.
//     The page sets the Mac address and its auth headers with `setFeed`.
//
//  A reminder the phone already rang is not shown again from the feed: both use
//  the same id, and the ids scheduled here are kept in a ledger.
//  Banners also show while the app is in front.
//
//  Needs `fetch` in UIBackgroundModes and the refresh id in
//  BGTaskSchedulerPermittedIdentifiers (Info.plist). Started from AppDelegate.
//  JS side: lib/mobile/notify-bridge.ts. Registered in AppViewController.swift.
//

import BackgroundTasks
import Capacitor
import Foundation
import UserNotifications

final class PhoneFeed: NSObject, UNUserNotificationCenterDelegate {
    static let shared = PhoneFeed()
    static let refreshTaskId = "com.cogs.mobile.phone-feed"

    private let defaults = UserDefaults.standard
    private let urlKey = "brain2.phoneFeed.url"
    private let headersKey = "brain2.phoneFeed.headers"
    private let lastKey = "brain2.phoneFeed.last"
    private let ledgerKey = "brain2.phoneFeed.scheduled"
    private var timer: Timer?
    private var polling = false

    /// Call once from didFinishLaunching: the refresh task must be registered before launch ends.
    func start() {
        UNUserNotificationCenter.current().delegate = self
        BGTaskScheduler.shared.register(forTaskWithIdentifier: Self.refreshTaskId, using: nil) { task in
            guard let task = task as? BGAppRefreshTask else { return }
            self.handleRefresh(task)
        }
        keepOn()
    }

    /// Poll now, keep the minute timer running, and ask iOS for the next background refresh.
    func keepOn() {
        if timer == nil {
            let t = Timer(timeInterval: 60, repeats: true) { [weak self] _ in self?.poll() }
            RunLoop.main.add(t, forMode: .common)
            timer = t
        }
        poll()
        scheduleRefresh()
    }

    func configure(url: String, headers: [String: String]) {
        let trimmed = url.trimmingCharacters(in: .whitespaces)
        if trimmed != defaults.string(forKey: urlKey) { defaults.removeObject(forKey: lastKey) }
        defaults.set(trimmed, forKey: urlKey)
        defaults.set(headers, forKey: headersKey)
    }

    var configured: Bool { !(defaults.string(forKey: urlKey) ?? "").isEmpty }

    // MARK: reminders scheduled on the phone

    func noteScheduled(_ fires: [String: Double]) {
        let now = Date().timeIntervalSince1970
        var ledger = (defaults.dictionary(forKey: ledgerKey) as? [String: Double]) ?? [:]
        ledger = ledger.filter { $0.value > now - 3 * 86_400 }
        for (id, at) in fires { ledger[id] = at }
        defaults.set(ledger, forKey: ledgerKey)
    }

    private func rangHere(_ id: String) -> Bool {
        guard let ledger = defaults.dictionary(forKey: ledgerKey) as? [String: Double], let at = ledger[id] else { return false }
        return at <= Date().timeIntervalSince1970 + 60
    }

    // MARK: the Mac's feed

    func poll(_ done: ((Bool) -> Void)? = nil) {
        guard !polling, let base = defaults.string(forKey: urlKey), !base.isEmpty,
              var comps = URLComponents(string: base.hasSuffix("/") ? String(base.dropLast()) + "/api/phone-feed" : base + "/api/phone-feed")
        else {
            done?(false)
            return
        }
        let after = defaults.object(forKey: lastKey) as? Int
        if let after { comps.queryItems = [URLQueryItem(name: "after", value: String(after))] }
        guard let url = comps.url else {
            done?(false)
            return
        }
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 20)
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        for (name, value) in (defaults.dictionary(forKey: headersKey) as? [String: String]) ?? [:] {
            request.setValue(value, forHTTPHeaderField: name)
        }
        polling = true
        URLSession.shared.dataTask(with: request) { [weak self] data, response, _ in
            guard let self else { return }
            let finish: (Bool) -> Void = { ok in
                DispatchQueue.main.async {
                    self.polling = false
                    done?(ok)
                }
            }
            guard let http = response as? HTTPURLResponse, http.statusCode == 200, let data,
                  let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                  let last = (json["last"] as? NSNumber)?.intValue
            else {
                finish(false)
                return
            }
            let notices = (json["notices"] as? [[String: Any]]) ?? []
            self.post(notices) {
                self.defaults.set(last, forKey: self.lastKey)
                finish(true)
            }
        }.resume()
    }

    private func post(_ notices: [[String: Any]], then: @escaping () -> Void) {
        guard !notices.isEmpty else {
            then()
            return
        }
        let center = UNUserNotificationCenter.current()
        center.getDeliveredNotifications { delivered in
            let shown = Set(delivered.map { $0.request.identifier })
            let group = DispatchGroup()
            for notice in notices {
                guard let key = notice["key"] as? String, let body = notice["body"] as? String, !body.isEmpty else { continue }
                if shown.contains(key) || self.rangHere(key) { continue }
                let content = UNMutableNotificationContent()
                content.title = (notice["title"] as? String) ?? "BIM"
                content.body = body
                content.sound = .default
                content.threadIdentifier = (notice["kind"] as? String) ?? "bim"
                group.enter()
                center.add(UNNotificationRequest(identifier: key, content: content, trigger: nil)) { _ in group.leave() }
            }
            group.notify(queue: .main, execute: then)
        }
    }

    // MARK: background refresh

    private func scheduleRefresh() {
        let request = BGAppRefreshTaskRequest(identifier: Self.refreshTaskId)
        request.earliestBeginDate = Date(timeIntervalSinceNow: 15 * 60)
        try? BGTaskScheduler.shared.submit(request)
    }

    private func handleRefresh(_ task: BGAppRefreshTask) {
        scheduleRefresh()
        task.expirationHandler = { task.setTaskCompleted(success: false) }
        DispatchQueue.main.async {
            self.poll { ok in task.setTaskCompleted(success: ok) }
        }
    }

    // MARK: UNUserNotificationCenterDelegate

    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification,
                                withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        completionHandler([.banner, .list, .sound])
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
                                withCompletionHandler completionHandler: @escaping () -> Void) {
        completionHandler()
    }
}

@objc(NotifyPlugin)
public class NotifyPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "NotifyPlugin"
    public let jsName = "BrainNotify"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "getStatus", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestAccess", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "schedule", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setFeed", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "pollFeed", returnType: CAPPluginReturnPromise),
    ]

    /// iOS keeps at most 64 pending; leave room.
    private static let maxPending = 60
    private static let reminderPrefix = "rem-"

    private static func permissionName(_ status: UNAuthorizationStatus) -> String {
        switch status {
        case .notDetermined: return "notDetermined"
        case .denied: return "denied"
        case .authorized, .provisional, .ephemeral: return "granted"
        @unknown default: return "unknown"
        }
    }

    @objc func getStatus(_ call: CAPPluginCall) {
        UNUserNotificationCenter.current().getNotificationSettings { settings in
            call.resolve(["permission": Self.permissionName(settings.authorizationStatus)])
        }
    }

    @objc func requestAccess(_ call: CAPPluginCall) {
        let center = UNUserNotificationCenter.current()
        center.requestAuthorization(options: [.alert, .sound, .badge]) { _, _ in
            center.getNotificationSettings { settings in
                call.resolve(["permission": Self.permissionName(settings.authorizationStatus)])
            }
        }
    }

    /// `{ items: [{ id, title, body, at }] }`, `at` in epoch ms. Replaces every pending `rem-` notification.
    @objc func schedule(_ call: CAPPluginCall) {
        let items = (call.getArray("items") as? [[String: Any]]) ?? []
        let center = UNUserNotificationCenter.current()
        center.getPendingNotificationRequests { pending in
            let old = pending.map { $0.identifier }.filter { $0.hasPrefix(Self.reminderPrefix) }
            center.removePendingNotificationRequests(withIdentifiers: old)
            let now = Date()
            var fires: [String: Double] = [:]
            let group = DispatchGroup()
            for item in items {
                if fires.count >= Self.maxPending { break }
                guard let id = item["id"] as? String, id.hasPrefix(Self.reminderPrefix),
                      let ms = (item["at"] as? NSNumber)?.doubleValue else { continue }
                let at = Date(timeIntervalSince1970: ms / 1000)
                if at <= now { continue }
                let content = UNMutableNotificationContent()
                content.title = (item["title"] as? String) ?? "Reminder"
                content.body = (item["body"] as? String) ?? ""
                content.sound = .default
                content.threadIdentifier = "reminder"
                let parts = Calendar.current.dateComponents([.year, .month, .day, .hour, .minute, .second], from: at)
                let trigger = UNCalendarNotificationTrigger(dateMatching: parts, repeats: false)
                fires[id] = at.timeIntervalSince1970
                group.enter()
                center.add(UNNotificationRequest(identifier: id, content: content, trigger: trigger)) { _ in group.leave() }
            }
            group.notify(queue: .main) {
                PhoneFeed.shared.noteScheduled(fires)
                call.resolve(["scheduled": fires.count])
            }
        }
    }

    /// `{ url, headers }`: where the Mac answers and how to sign in. An empty url stops the feed.
    @objc func setFeed(_ call: CAPPluginCall) {
        let url = call.getString("url") ?? ""
        let headers = (call.getObject("headers") as? [String: String]) ?? [:]
        DispatchQueue.main.async {
            PhoneFeed.shared.configure(url: url, headers: headers)
            if url.isEmpty {
                call.resolve(["ok": true])
                return
            }
            PhoneFeed.shared.poll { ok in call.resolve(["ok": ok]) }
        }
    }

    @objc func pollFeed(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            PhoneFeed.shared.poll { ok in call.resolve(["ok": ok]) }
        }
    }
}
