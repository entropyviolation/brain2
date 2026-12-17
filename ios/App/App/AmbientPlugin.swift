//
//  AmbientPlugin.swift — The Ambient BIMBY's ears: always-on listening (docs/phone-sync/07-ambient.md)
//
//  While on, the phone listens all the time and keeps four kinds of row in a
//  journal file on the phone. No audio is kept: only what was understood.
//   - speech: words heard, transcribed on the phone (SFSpeechRecognizer with
//     on-device recognition only; nothing is sent to Apple). On iOS 26 a
//     SpeechTranscriber stays open and is asked to finish the latest words
//     every 15 s, so a minute in the background does not end the day. Older
//     systems still rotate a task, and that rotation runs off the main thread:
//     a backgrounded app does not service a main-thread timer, which is why
//     listening used to die about a minute after the app was opened. Each row has a
//     voice: "me" when it matches the owner's voice print, "other" when it
//     clearly does not, "unknown" between, or with no print yet.
//   - sound: a run of one sound class (music, laughter, dog, applause, …) from
//     SoundAnalysis' built-in classifier, kept when it lasts 3 s or more.
//     Speech and silence are left out; speech rows cover speech.
//   - song: a Shazam match while music plays (ShazamKit). A free personal team
//     cannot turn the ShazamKit app service on, so matching may fail; the
//     error is kept in status and music time is still kept as a sound row.
//   - call: a phone or FaceTime call, start to end (CallKit's CXCallObserver).
//     iOS takes the microphone from every other app during a call, so a call
//     has no words; it only marks that the talk was on the phone.
//   - gap: listening stopped and why: call, interrupted (Siri, another app), route
//     (AirPods, a car or another mic changed the audio route) or stalled (the
//     watchdog found no mic buffers for 30 s).
//
//  The voice print (user 1 only): mean and spread of 12 MFCCs over voiced
//  frames, from about 20 s of the owner reading aloud (`enrollVoice`). A speech
//  row's frames are scored against it by cosine similarity. It is a coarse
//  print, not a speaker model: good at "me, close to the phone" against "a
//  different voice", weak in noise. Others are not named, only "other".
//
//  Background: UIBackgroundModes audio keeps the engine running with the app
//  in the background once it started in the front. iOS will not start a
//  recording from the background, so `keepOn()` runs each time the app comes
//  forward, and an interruption that ends restarts it.
//
//  JS side: lib/mobile/ambient-bridge.ts (jsName "BrainAmbient"). Registered in
//  AppViewController.swift; AppDelegate calls keepOn().
//

import Accelerate
import UIKit
import AVFoundation
import CallKit
import Capacitor
import Foundation
import ShazamKit
import SoundAnalysis
import Speech
import CoreMedia
import UIKit

// MARK: - Rows

/// One journal row. Times are epoch ms. Fields not used by a kind stay nil.
struct HeardRow: Codable {
    var kind: String // speech | sound | song | call | gap
    var id: String
    var at: Double
    var end: Double?
    var text: String?
    var voice: String? // me | other | unknown
    var me: Double? // similarity to the owner's print, 0...1
    var db: Double? // loudness, dBFS
    var onCall: Bool?
    var label: String?
    var conf: Double?
    var title: String?
    var artist: String?
    var appleMusicId: String?
    var isrc: String?
    var outgoing: Bool?
    var why: String?
}

private struct HeardJournalRow: Codable {
    var seq: Int
    var row: HeardRow
}

// MARK: - Voice print (MFCC statistics)

@available(iOS 16.0, *)
final class VoicePrinter {
    static let coeffs = 12

    private let n: Int
    private let log2n: vDSP_Length
    private let setup: FFTSetup
    private let window: [Float]
    private let filters: [[Float]] // mel filters over n/2 bins
    private let dct: [[Float]] // coeffs x mel
    private var pending: [Float] = []

    init(sampleRate: Double) {
        // About 21 ms frames, a power of two.
        var size = 256
        while Double(size) < sampleRate * 0.021 { size *= 2 }
        n = size
        log2n = vDSP_Length(log2(Double(size)))
        setup = vDSP_create_fftsetup(log2n, FFTRadix(kFFTRadix2))!
        window = vDSP.window(ofType: Float.self, usingSequence: .hanningDenormalized, count: size, isHalfWindow: false)
        let mels = 26
        let half = size / 2
        let mel = { (hz: Double) in 2595 * log10(1 + hz / 700) }
        let hz = { (m: Double) in 700 * (pow(10, m / 2595) - 1) }
        let lo = mel(100), hi = mel(min(7000, sampleRate / 2 - 1))
        let points = (0...(mels + 1)).map { hz(lo + (hi - lo) * Double($0) / Double(mels + 1)) }
        let bins = points.map { Int(($0 / (sampleRate / 2)) * Double(half - 1)) }
        filters = (1...mels).map { m in
            var f = [Float](repeating: 0, count: half)
            let a = bins[m - 1], b = max(bins[m], a + 1), c = max(bins[m + 1], b + 1)
            for k in a..<min(b, half) { f[k] = Float(k - a) / Float(b - a) }
            for k in b..<min(c, half) { f[k] = Float(c - k) / Float(c - b) }
            return f
        }
        // DCT-II rows 1...12 (c0 is loudness, left out).
        dct = (1...Self.coeffs).map { i in
            (0..<mels).map { j in Float(cos(Double.pi * Double(i) * (Double(j) + 0.5) / Double(mels))) }
        }
    }

    deinit { vDSP_destroy_fftsetup(setup) }

    /// MFCC frames for the voiced parts of `samples` (mono). Quiet frames are skipped.
    func frames(_ samples: [Float]) -> [[Float]] {
        pending.append(contentsOf: samples)
        var out: [[Float]] = []
        while pending.count >= n {
            let frame = Array(pending[0..<n])
            pending.removeFirst(n)
            let rms = vDSP.rootMeanSquare(frame)
            if rms < 0.006 { continue } // about -44 dBFS
            out.append(mfcc(frame))
        }
        return out
    }

    private func mfcc(_ frame: [Float]) -> [Float] {
        let half = n / 2
        let windowed = vDSP.multiply(frame, window)
        var real = [Float](repeating: 0, count: half)
        var imag = [Float](repeating: 0, count: half)
        var mags = [Float](repeating: 0, count: half)
        real.withUnsafeMutableBufferPointer { rp in
            imag.withUnsafeMutableBufferPointer { ip in
                var split = DSPSplitComplex(realp: rp.baseAddress!, imagp: ip.baseAddress!)
                windowed.withUnsafeBufferPointer { wp in
                    wp.baseAddress!.withMemoryRebound(to: DSPComplex.self, capacity: half) {
                        vDSP_ctoz($0, 2, &split, 1, vDSP_Length(half))
                    }
                }
                vDSP_fft_zrip(setup, &split, 1, log2n, FFTDirection(FFT_FORWARD))
                vDSP_zvmags(&split, 1, &mags, 1, vDSP_Length(half))
            }
        }
        let energies = filters.map { log(max(vDSP.dot($0, mags), 1e-10)) }
        return dct.map { vDSP.dot($0, energies) }
    }

    /// Mean and spread of each coefficient: the print, 24 numbers. Nil with too few frames.
    static func summary(_ frames: [[Float]]) -> [Float]? {
        guard frames.count >= 20 else { return nil }
        var mean = [Float](repeating: 0, count: coeffs)
        var sq = [Float](repeating: 0, count: coeffs)
        for f in frames {
            for i in 0..<coeffs {
                mean[i] += f[i]
                sq[i] += f[i] * f[i]
            }
        }
        let count = Float(frames.count)
        let m = mean.map { $0 / count }
        let s = (0..<coeffs).map { sqrt(max(sq[$0] / count - m[$0] * m[$0], 0)) }
        return m + s
    }

    static func similarity(_ a: [Float], _ b: [Float]) -> Double {
        guard a.count == b.count, !a.isEmpty else { return 0 }
        let dot = vDSP.dot(a, b)
        let na = sqrt(vDSP.sumOfSquares(a)), nb = sqrt(vDSP.sumOfSquares(b))
        guard na > 0, nb > 0 else { return 0 }
        return Double(dot / (na * nb))
    }
}

// MARK: - Continuous speech (iOS 26)

private final class LiveBox {
    var value: Any?
}

@available(iOS 26.0, *)
private final class LiveSpeech: @unchecked Sendable {
    private let transcriber: SpeechTranscriber
    private let analyzer: SpeechAnalyzer
    private let continuation: AsyncStream<AnalyzerInput>.Continuation
    private var converter: AVAudioConverter?
    private let outFormat: AVAudioFormat
    private let sessionStart = Date()
    private var fed = 0.0
    private var sinceFinalize = 0.0
    private var accepting = true
    private var lastText = ""
    private var consume: Task<Void, Never>?
    private let onWords: @Sendable (String, TimeInterval, TimeInterval) -> Void
    private let onFailure: @Sendable (String) -> Void

    private init(transcriber: SpeechTranscriber, analyzer: SpeechAnalyzer, continuation: AsyncStream<AnalyzerInput>.Continuation, outFormat: AVAudioFormat, converter: AVAudioConverter?, onWords: @escaping @Sendable (String, TimeInterval, TimeInterval) -> Void, onFailure: @escaping @Sendable (String) -> Void) {
        self.transcriber = transcriber
        self.analyzer = analyzer
        self.continuation = continuation
        self.outFormat = outFormat
        self.converter = converter
        self.onWords = onWords
        self.onFailure = onFailure
    }

    static func start(format: AVAudioFormat, onWords: @escaping @Sendable (String, TimeInterval, TimeInterval) -> Void, onFailure: @escaping @Sendable (String) -> Void) async throws -> LiveSpeech {
        let locale = await SpeechTranscriber.supportedLocale(equivalentTo: Locale.current) ?? Locale(identifier: "en-US")
        let transcriber = SpeechTranscriber(locale: locale, preset: .progressiveTranscription)
        // An app must hold a reservation for the locale it analyzes. Installing assets can take one, but a model
        // already on the phone skips that, and analyzing an unreserved locale may trap inside Speech.
        let held = await AssetInventory.reservedLocales
        if !held.contains(where: { $0.identifier(.bcp47) == locale.identifier(.bcp47) }) {
            try await AssetInventory.reserve(locale: locale)
        }
        let status = await AssetInventory.status(forModules: [transcriber])
        if status == .unsupported { throw CocoaError(.featureUnsupported) }
        if status != .installed {
            guard let request = try await AssetInventory.assetInstallationRequest(supporting: [transcriber]) else {
                throw CocoaError(.featureUnsupported)
            }
            try await request.downloadAndInstall()
        }
        let analyzer = SpeechAnalyzer(modules: [transcriber], options: SpeechAnalyzer.Options(priority: .userInitiated, modelRetention: .processLifetime))
        // Always feed the analyzer its own best format. prepareToAnalyze accepts the raw mic format without
        // throwing, and the analyzer then traps on the first buffer (preRunRecognition), killing the app at launch.
        guard let best = await SpeechAnalyzer.bestAvailableAudioFormat(compatibleWith: [transcriber], considering: format) else {
            throw CocoaError(.featureUnsupported)
        }
        var converter: AVAudioConverter?
        if best != format {
            guard let made = AVAudioConverter(from: format, to: best) else { throw CocoaError(.featureUnsupported) }
            converter = made
        }
        let out = best
        try await analyzer.prepareToAnalyze(in: best)
        let (stream, continuation) = AsyncStream.makeStream(of: AnalyzerInput.self)
        let live = LiveSpeech(transcriber: transcriber, analyzer: analyzer, continuation: continuation, outFormat: out, converter: converter, onWords: onWords, onFailure: onFailure)
        try await analyzer.start(inputSequence: stream)
        live.consumeResults()
        return live
    }

    func append(_ buffer: AVAudioPCMBuffer) {
        guard accepting, let ready = render(buffer), ready.frameLength > 0 else { return }
        let start = CMTime(seconds: fed, preferredTimescale: 600)
        let seconds = Double(ready.frameLength) / ready.format.sampleRate
        fed += seconds
        continuation.yield(AnalyzerInput(buffer: ready, bufferStartTime: start))
        sinceFinalize += seconds
        guard sinceFinalize >= 15 else { return }
        sinceFinalize = 0
        let through = CMTime(seconds: max(fed - 0.2, 0), preferredTimescale: 600)
        let analyzer = self.analyzer
        Task { try? await analyzer.finalize(through: through) }
    }

    func stop() {
        accepting = false
        continuation.finish()
        let analyzer = self.analyzer
        Task { try? await analyzer.finalizeAndFinishThroughEndOfInput() }
    }

    private func consumeResults() {
        consume = Task { [weak self] in
            guard let self else { return }
            do {
                for try await result in self.transcriber.results {
                    guard result.isFinal else { continue }
                    let raw = String(result.text.characters).trimmingCharacters(in: .whitespacesAndNewlines)
                    guard raw.count > 1 else { continue }
                    var piece = raw
                    if !self.lastText.isEmpty, raw.hasPrefix(self.lastText) {
                        piece = String(raw.dropFirst(self.lastText.count)).trimmingCharacters(in: .whitespacesAndNewlines)
                    }
                    self.lastText = raw
                    guard piece.count > 1 else { continue }
                    let a = CMTimeGetSeconds(result.range.start)
                    let b = CMTimeGetSeconds(result.range.end)
                    guard a.isFinite, b.isFinite, b > a else { continue }
                    self.onWords(piece, self.sessionStart.addingTimeInterval(a).timeIntervalSince1970, self.sessionStart.addingTimeInterval(b).timeIntervalSince1970)
                }
            } catch {
                self.onFailure(error.localizedDescription)
            }
        }
    }

    private func render(_ buffer: AVAudioPCMBuffer) -> AVAudioPCMBuffer? {
        guard let copy = Self.copy(buffer) else { return nil }
        guard let converter else { return copy }
        let ratio = outFormat.sampleRate / copy.format.sampleRate
        let cap = AVAudioFrameCount((Double(copy.frameLength) * ratio).rounded(.up)) + 32
        guard let out = AVAudioPCMBuffer(pcmFormat: outFormat, frameCapacity: max(cap, 1)) else { return nil }
        var err: NSError?
        var used = false
        converter.convert(to: out, error: &err) { _, status in
            if used {
                status.pointee = .noDataNow
                return nil
            }
            used = true
            status.pointee = .haveData
            return copy
        }
        return err == nil && out.frameLength > 0 ? out : nil
    }

    private static func copy(_ src: AVAudioPCMBuffer) -> AVAudioPCMBuffer? {
        guard let dst = AVAudioPCMBuffer(pcmFormat: src.format, frameCapacity: src.frameLength) else { return nil }
        dst.frameLength = src.frameLength
        let n = Int(src.frameLength)
        let channels = Int(src.format.channelCount)
        if let from = src.floatChannelData, let to = dst.floatChannelData {
            for c in 0..<channels { to[c].update(from: from[c], count: n) }
            return dst
        }
        if let from = src.int16ChannelData, let to = dst.int16ChannelData {
            for c in 0..<channels { to[c].update(from: from[c], count: n) }
            return dst
        }
        return nil
    }
}

// MARK: - Recorder

@available(iOS 16.0, *)
final class AmbientRecorder: NSObject, CXCallObserverDelegate, SNResultsObserving, SHSessionDelegate {
    static let shared = AmbientRecorder()

    static let maxJournal = 20000
    /// A recognition task is closed and a new one opened this often, so rows land through the day.
    static let taskSeconds: TimeInterval = 50
    /// A pause this long inside one task splits it into two speech rows.
    static let rowPause: TimeInterval = 1.5

    private enum Key {
        static let enabled = "brain2.ambient.enabled"
        static let voicePrint = "brain2.ambient.voicePrint"
        static let meAt = "brain2.ambient.meAt" // similarity at or over this is "me"
        static let journalSeq = "brain2.ambient.journalSeq"
        static let lastError = "brain2.ambient.lastError"
        static let songError = "brain2.ambient.songError"
        static let speechError = "brain2.ambient.speechError"
        // The long transcriber traps inside Apple's Speech code, which no catch can stop. Armed while it starts and
        // for its first seconds of audio; found still armed at the next start means it killed the app, so this build
        // uses the older recognizer instead. A new install tries the transcriber again.
        static let analyzerArmed = "brain2.ambient.analyzerArmed"
        static let analyzerOffBuild = "brain2.ambient.analyzerOffBuild"
        static let lastRowAt = "brain2.ambient.lastRowAt"
        static let songs = "brain2.ambient.songs"
    }

    private let defaults = UserDefaults.standard
    private let work = DispatchQueue(label: "brain2.ambient")
    private let analysis = DispatchQueue(label: "brain2.ambient.analysis")
    private let engine = AVAudioEngine()
    private let calls = CXCallObserver()

    private var running = false
    private var recognizer: SFSpeechRecognizer?
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var task: SFSpeechRecognitionTask?
    /// Closed tasks still owed their last words. Held here so a rotation does not drop them before they land.
    private var closing: [SFSpeechRecognitionTask] = []
    private var taskStart = Date()
    private var taskTimer: Timer?
    /// Speech restarts live here, not on the main run loop. The main run loop does not run while the app is
    /// backgrounded, so a Timer there never opened the next minute of recognition.
    private let speechQueue = DispatchQueue(label: "brain2.ambient.speech")
    private var speechTimer: DispatchSourceTimer?
    /// iOS 26 transcriber is taking the buffers. The one-minute recognizer is stopped.
    private var useAnalyzer = false
    /// Holds a `LiveSpeech` on iOS 26. A stored property cannot be marked available.
    private let liveBox = LiveBox()
    private var lastPlainEnd: TimeInterval = 0
    /// The open task's generation. A callback from an older task does nothing.
    private var liveGen = 0
    /// Generation whose words were already written. The partial and the final share one generation.
    private var landedGen = -1
    /// Newest words for the open task. Written when the final result never arrives.
    private var pendingTranscript: SFTranscription?
    private var pendingStarted: Date?
    /// True while a task is finishing and the next one is not taking buffers yet.
    /// Buffers in that gap are kept and fed to the next task, in order.
    private var closingTask = false
    private var closeTimer: Timer?
    private var held: [AVAudioPCMBuffer] = []
    /// When the open task started. An error that returns at once waits before the next task.
    private var taskOpened = Date.distantPast

    private var printer: VoicePrinter?
    /// Voiced MFCC frames with their time (epoch s), the last two minutes.
    private var frames: [(t: Double, f: [Float])] = []
    /// Loudness per tap buffer (epoch s, dBFS), the last two minutes.
    private var levels: [(t: Double, db: Float)] = []
    private var enrolling: (until: Date, frames: [[Float]], done: (Result<Int, Error>) -> Void)?

    private var analyzer: SNAudioStreamAnalyzer?
    private var soundRun: (label: String, from: Double, to: Double, conf: Double)?
    private var musicUntil = 0.0

    private var shazam: SHSession?
    private var shazamFrom = 0.0
    private var lastSongAt = 0.0
    private var lastSongKey = ""

    private var callStarts: [UUID: (at: Double, outgoing: Bool)] = [:]
    private var gapFrom: (at: Double, why: String)?

    /// Last tap buffer (epoch s). Touched on `work` only. The watchdog restarts when it goes stale.
    private var lastBufferAt = 0.0
    /// No mic buffers for this long while `running` means the engine died quietly.
    static let stallSeconds: Double = 30
    /// A restart is already queued (main only), so a burst of engine changes makes one restart.
    private var restartQueued = false
    /// Tries left after an interruption (main only). iOS often sends no "ended" after Siri, an alarm or another
    /// app's recording, and a first try can fail while the other app lets go.
    private var retriesLeft = 0
    /// Background time held while those tries run, so the app is not suspended with the mic off.
    private var retryTask: UIBackgroundTaskIdentifier = .invalid

    private override init() {
        super.init()
        calls.setDelegate(self, queue: work)
        let center = NotificationCenter.default
        center.addObserver(self, selector: #selector(interrupted(_:)), name: AVAudioSession.interruptionNotification, object: nil)
        center.addObserver(self, selector: #selector(servicesReset), name: AVAudioSession.mediaServicesWereResetNotification, object: nil)
        // AirPods, a car, the mic key's own engine or the web view's mic change the audio route. The engine then
        // stops itself with no interruption, and nothing restarted it: the listener looked on and heard nothing.
        center.addObserver(self, selector: #selector(engineChanged), name: .AVAudioEngineConfigurationChange, object: engine)
    }

    /// The engine is really taking sound in, not only marked on.
    private var hearing: Bool { running && engine.isRunning }

    private static func ms(_ date: Date) -> Double { (date.timeIntervalSince1970 * 1000).rounded() }
    private static func nowS() -> Double { Date().timeIntervalSince1970 }

    // MARK: Permission

    static func micGranted() -> Bool {
        if #available(iOS 17.0, *) { return AVAudioApplication.shared.recordPermission == .granted }
        return AVAudioSession.sharedInstance().recordPermission == .granted
    }

    func requestPermission(_ done: @escaping (String?) -> Void) {
        SFSpeechRecognizer.requestAuthorization { status in
            guard status == .authorized else { return done("Speech recognition is off for Brain2 in Settings.") }
            AVAudioSession.sharedInstance().requestRecordPermission { granted in
                done(granted ? nil : "The microphone is off for Brain2 in Settings.")
            }
        }
    }

    // MARK: On and off

    /// Called when the app comes forward: start again if it should be on and is not.
    func keepOn() {
        DispatchQueue.main.async {
            guard self.defaults.bool(forKey: Key.enabled), !self.hearing,
                  SFSpeechRecognizer.authorizationStatus() == .authorized, Self.micGranted() else { return }
            if self.running { self.noteGap("stalled") }
            _ = self.begin()
        }
    }

    func start(_ done: @escaping (String?) -> Void) {
        requestPermission { problem in
            DispatchQueue.main.async {
                if let problem { return done(problem) }
                self.defaults.set(true, forKey: Key.enabled)
                done(self.hearing ? nil : self.begin())
            }
        }
    }

    func stop() {
        DispatchQueue.main.async {
            self.defaults.set(false, forKey: Key.enabled)
            self.end()
        }
    }

    /// Start the engine and the listeners. Returns a problem in words, or nil.
    @discardableResult
    private func begin() -> String? {
        end()
        guard let rec = SFSpeechRecognizer(locale: Locale.current) ?? SFSpeechRecognizer(locale: Locale(identifier: "en-US")) else {
            return keepError("Speech recognition is not available for this language.")
        }
        guard rec.supportsOnDeviceRecognition else {
            // Server recognition has a per-minute limit and would send audio to Apple. Always-on needs the phone's own model.
            return keepError("This phone has no on-device speech model for \(rec.locale.identifier). Download it in Settings → General → Keyboard → Dictation.")
        }
        recognizer = rec
        let session = AVAudioSession.sharedInstance()
        do {
            // Already play-and-record (the mic key set it): leave the mode alone, or its engine stops in turn.
            if session.category != .playAndRecord {
                // A2DP only: AirPods keep playing in stereo and the phone's own mic listens. Hands-free Bluetooth moved the mic
                // into the earbuds, so the case or a car changed the route and stopped the engine.
                try session.setCategory(.playAndRecord, mode: .default, options: [.mixWithOthers, .defaultToSpeaker, .allowBluetoothA2DP])
            }
            try session.setActive(true)
        } catch {
            return keepError("Audio would not start: \(error.localizedDescription)")
        }
        let input = engine.inputNode
        let format = input.outputFormat(forBus: 0)
        guard format.sampleRate > 0, format.channelCount > 0 else {
            return keepError("No microphone input right now.")
        }
        // installTap raises an Objective-C exception, which Swift cannot catch, when the tap's format disagrees
        // with the hardware's. After an interruption the cached format can be stale or the mic not there yet, and a
        // retry then killed the app. Refuse here instead: the retry tries again in a few seconds.
        let hardware = input.inputFormat(forBus: 0)
        guard hardware.sampleRate > 0, hardware.channelCount > 0, hardware.sampleRate == format.sampleRate else {
            engine.reset()
            return keepError("The microphone is not ready yet.")
        }
        printer = VoicePrinter(sampleRate: format.sampleRate)
        let stream = SNAudioStreamAnalyzer(format: format)
        if let sounds = try? SNClassifySoundRequest(classifierIdentifier: .version1) {
            try? stream.add(sounds, withObserver: self)
        }
        analyzer = stream
        analysis.async {
            let sh = SHSession()
            sh.delegate = self
            self.shazam = sh
        }

        // A second tap on one bus also raises. Removing none is harmless.
        input.removeTap(onBus: 0)
        input.installTap(onBus: 0, bufferSize: 4096, format: format) { [weak self] buffer, when in
            self?.heard(buffer, when)
        }
        engine.prepare()
        do {
            try engine.start()
        } catch {
            input.removeTap(onBus: 0)
            return keepError("The microphone would not start: \(error.localizedDescription)")
        }
        running = true
        let started = Self.nowS()
        work.async { self.lastBufferAt = started }
        useAnalyzer = false
        // SFSpeechRecognizer crashes if its task is created off the main thread. That ran from speechQueue
        // during launch, so the app died as it opened. iOS 26 does not start that task: the long transcriber does.
        if #available(iOS 26.0, *), analyzerAllowed() {
            let fmt = format
            defaults.set(true, forKey: Key.analyzerArmed)
            Task { await self.startLiveSpeech(format: fmt) }
        } else {
            newTask()
        }
        if let gap = gapFrom {
            write(HeardRow(kind: "gap", id: "gap:\(Int(gap.at * 1000))", at: (gap.at * 1000).rounded(), end: Self.ms(Date()), why: gap.why))
            gapFrom = nil
        }
        defaults.removeObject(forKey: Key.lastError)
        return nil
    }

    private func end() {
        taskTimer?.invalidate()
        taskTimer = nil
        closeTimer?.invalidate()
        closeTimer = nil
        if #available(iOS 26.0, *), let live = liveBox.value as? LiveSpeech { live.stop() }
        if running {
            engine.inputNode.removeTap(onBus: 0)
            engine.stop()
        }
        running = false
        held.removeAll()
        // Speech state is owned by speechQueue. Sync so a restart cannot open a task after the engine has stopped.
        speechQueue.sync {
            self.speechTimer?.cancel()
            self.speechTimer = nil
            if let text = self.pendingTranscript, let started = self.pendingStarted {
                self.landOnce(gen: self.liveGen, text: text, started: started)
            }
            self.pendingTranscript = nil
            self.liveGen += 1
            self.closingTask = false
            self.useAnalyzer = false
            self.request?.endAudio()
            self.request = nil
        }
        liveBox.value = nil
        analysis.async {
            self.analyzer?.completeAnalysis()
            self.analyzer = nil
            self.closeSoundRun()
            self.shazam = nil
        }
    }

    private func keepError(_ text: String) -> String {
        defaults.set(text, forKey: Key.lastError)
        return text
    }

    // MARK: Interruptions

    @objc private func interrupted(_ note: Notification) {
        guard let raw = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
              let type = AVAudioSession.InterruptionType(rawValue: raw) else { return }
        DispatchQueue.main.async {
            switch type {
            case .began:
                guard self.running else { return }
                let onCall = self.calls.calls.contains { !$0.hasEnded }
                self.gapFrom = (Self.nowS(), onCall ? "call" : "interrupted")
                self.end()
                if !onCall { self.retryInBackground() }
            case .ended:
                if self.defaults.bool(forKey: Key.enabled), !self.hearing, self.begin() != nil { self.retryInBackground() }
            @unknown default:
                break
            }
        }
    }

    @objc private func servicesReset() {
        DispatchQueue.main.async {
            if self.defaults.bool(forKey: Key.enabled) { _ = self.begin() }
        }
    }

    @objc private func engineChanged() {
        DispatchQueue.main.async {
            guard self.running else { return }
            self.noteGap("route")
            self.restartSoon()
        }
    }

    /// Main only. Try to start again every few seconds for about half a minute, holding background time so iOS
    /// does not suspend the app first. Before 2026-12-10 the listener waited for an "ended" that often never came,
    /// and stayed off until the app was opened: 36 hours of "interrupted" gaps in four days.
    private func retryInBackground() {
        guard defaults.bool(forKey: Key.enabled) else { return }
        if retryTask == .invalid {
            retryTask = UIApplication.shared.beginBackgroundTask(withName: "brain2.ambient.retry") { [weak self] in self?.releaseRetry() }
        }
        retriesLeft = 7
        retrySoon(after: 2)
    }

    private func retrySoon(after seconds: TimeInterval) {
        DispatchQueue.main.asyncAfter(deadline: .now() + seconds) {
            guard self.retriesLeft > 0, self.defaults.bool(forKey: Key.enabled), !self.hearing,
                  !self.calls.calls.contains(where: { !$0.hasEnded }) else { return self.releaseRetry() }
            self.retriesLeft -= 1
            if self.begin() == nil || self.retriesLeft == 0 { return self.releaseRetry() }
            self.retrySoon(after: 4)
        }
    }

    private func releaseRetry() {
        retriesLeft = 0
        guard retryTask != .invalid else { return }
        UIApplication.shared.endBackgroundTask(retryTask)
        retryTask = .invalid
    }

    /// Main only. Keeps the first reason when a gap is already open.
    private func noteGap(_ why: String) {
        if gapFrom == nil { gapFrom = (Self.nowS(), why) }
    }

    /// Main only. One restart a second after a burst of changes settles. If it fails, `running` is false and
    /// `keepOn()` tries again when the app comes forward; the gap stays open until then.
    private func restartSoon() {
        guard !restartQueued else { return }
        restartQueued = true
        DispatchQueue.main.asyncAfter(deadline: .now() + 1) {
            self.restartQueued = false
            guard self.defaults.bool(forKey: Key.enabled) else { return }
            _ = self.begin()
        }
    }

    // MARK: Calls

    func callObserver(_ callObserver: CXCallObserver, callChanged call: CXCall) {
        // On `work`.
        if call.hasConnected && !call.hasEnded && callStarts[call.uuid] == nil {
            callStarts[call.uuid] = (Self.nowS(), call.isOutgoing)
        } else if call.hasEnded, let start = callStarts.removeValue(forKey: call.uuid) {
            let at = (start.at * 1000).rounded()
            appendNow(HeardRow(kind: "call", id: "call:\(Int(at))", at: at, end: Self.ms(Date()), outgoing: start.outgoing))
            // The call's interruption may never send "ended".
            DispatchQueue.main.async { if !self.hearing { self.retryInBackground() } }
        }
    }

    // MARK: Audio in

    private func heard(_ buffer: AVAudioPCMBuffer, _ when: AVAudioTime) {
        if useAnalyzer {
            if #available(iOS 26.0, *), let live = liveBox.value as? LiveSpeech { live.append(buffer) }
        } else if closingTask {
            // The engine reuses this buffer after the tap returns, so keep a copy.
            if held.count < 40, let copy = Self.copyBuffer(buffer) { held.append(copy) }
        } else {
            if !held.isEmpty {
                let batch = held
                held.removeAll(keepingCapacity: true)
                for b in batch { request?.append(b) }
            }
            request?.append(buffer)
        }
        let t = Self.nowS()
        // Sounds and songs share one queue, so their state is only touched there.
        analysis.async {
            self.analyzer?.analyze(buffer, atAudioFramePosition: when.sampleTime)
            guard t < self.musicUntil, t - self.lastSongAt > 120, let sh = self.shazam else { return }
            if self.shazamFrom == 0 { self.shazamFrom = t }
            sh.matchStreamingBuffer(buffer, at: when)
            if t - self.shazamFrom > 20 { // no match in 20 s: a fresh session, a minute from now
                self.shazamFrom = 0
                self.lastSongAt = t - 60
                let next = SHSession()
                next.delegate = self
                self.shazam = next
            }
        }
        guard let channel = buffer.floatChannelData?[0] else { return }
        let samples = Array(UnsafeBufferPointer(start: channel, count: Int(buffer.frameLength)))
        let rms = vDSP.rootMeanSquare(samples)
        let db = 20 * log10(max(rms, 1e-7))
        work.async {
            self.lastBufferAt = t
            guard let printer = self.printer else { return }
            let found = printer.frames(samples)
            self.levels.append((t, db))
            for f in found { self.frames.append((t, f)) }
            let floor = t - 120
            if let cut = self.frames.firstIndex(where: { $0.t >= floor }), cut > 0 { self.frames.removeFirst(cut) }
            if let cut = self.levels.firstIndex(where: { $0.t >= floor }), cut > 0 { self.levels.removeFirst(cut) }
            if var e = self.enrolling {
                e.frames.append(contentsOf: found)
                self.enrolling = e
                if Date() >= e.until { self.finishEnroll() }
            }
        }
    }

    // MARK: Speech

    private func newTask() {
        if !Thread.isMainThread {
            DispatchQueue.main.async { self.newTask() }
            return
        }
        guard let recognizer, !useAnalyzer else { return }
        liveGen += 1
        let gen = liveGen
        let req = SFSpeechAudioBufferRecognitionRequest()
        req.requiresOnDeviceRecognition = true
        // Partials are what we keep when the final result never arrives. The final, when it comes, is preferred.
        req.shouldReportPartialResults = true
        req.addsPunctuation = true
        request = req
        let started = Date()
        taskStart = started
        pendingStarted = started
        pendingTranscript = nil
        taskOpened = started
        closing.removeAll { $0.state == .completed }
        if let old = task { closing.append(old) }
        task = recognizer.recognitionTask(with: req) { [weak self] result, error in
            guard let self else { return }
            if let result {
                let text = result.bestTranscription
                let final = result.isFinal
                DispatchQueue.main.async {
                    guard gen == self.liveGen else { return }
                    self.pendingTranscript = text
                    self.pendingStarted = started
                    if final { self.finish(gen: gen, final: text) }
                }
            } else if let error {
                let quiet = Self.quietWindow(error)
                let message = error.localizedDescription
                // The task has ended. Open the next one on the main thread: the recognizer crashes off it.
                DispatchQueue.main.async {
                    guard gen == self.liveGen, !self.useAnalyzer else { return }
                    if !quiet { self.defaults.set("Speech: \(message)", forKey: Key.speechError) }
                    let delay: TimeInterval = Date().timeIntervalSince(self.taskOpened) < 1 ? 1 : 0
                    DispatchQueue.main.asyncAfter(deadline: .now() + delay) { self.finish(gen: gen, final: nil) }
                }
            }
        }
        armTimer()
    }

    /// One 50 s window, measured from the task that just opened.
    private func armTimer() {
        speechTimer?.cancel()
        let timer = DispatchSource.makeTimerSource(queue: speechQueue)
        timer.schedule(deadline: .now() + Self.taskSeconds)
        timer.setEventHandler { [weak self] in
            DispatchQueue.main.async { self?.rotate() }
        }
        speechTimer = timer
        timer.resume()
    }

    /// "No speech detected" and a cancel are normal. 301 is the cancel that starting another task used to cause.
    private static func quietWindow(_ error: Error) -> Bool {
        let e = error as NSError
        return e.domain == "kAFAssistantErrorDomain" && [203, 216, 301, 1110].contains(e.code)
    }

    /// Close this task. The next one starts in `finish`, after the words land, so the new task cannot cancel them.
    private func rotate() {
        guard running else { return }
        if !engine.isRunning { return stalled() }
        let now = Self.nowS()
        work.async {
            guard now - self.lastBufferAt > Self.stallSeconds else { return }
            DispatchQueue.main.async { if self.running { self.stalled() } }
        }
        beginClose()
    }

    /// Main only. Ask the open task for its final result, and keep the mic buffers until the next task exists.
    private func beginClose() {
        guard !closingTask else { return }
        closingTask = true
        let gen = liveGen
        request?.endAudio()
        closeTimer?.invalidate()
        closeTimer = nil
        DispatchQueue.main.asyncAfter(deadline: .now() + 2) { [weak self] in
            self?.finish(gen: gen, final: nil)
        }
    }

    /// Main only. Write this task once, then open the next if listening is still on.
    private func finish(gen: Int, final: SFTranscription?) {
        guard gen == liveGen else { return }
        closeTimer?.invalidate()
        closeTimer = nil
        let text = final ?? pendingTranscript
        let started = pendingStarted ?? taskStart
        pendingTranscript = nil
        if let text { landOnce(gen: gen, text: text, started: started) }
        guard running, !useAnalyzer else {
            closingTask = false
            held.removeAll()
            return
        }
        let words = text?.segments.contains { !$0.substring.isEmpty } == true
        if !words && Date().timeIntervalSince(taskOpened) < 1 {
            // Ended at once with nothing. Opening another immediately would spin.
            closingTask = false
            DispatchQueue.main.asyncAfter(deadline: .now() + 2) { [weak self] in
                guard let self, gen == self.liveGen, self.running, !self.useAnalyzer else { return }
                self.closingTask = true
                self.newTask()
                self.closingTask = false
            }
            return
        }
        // Hold buffers across the swap so the next task hears them in order.
        closingTask = true
        newTask()
        closingTask = false
    }

    /// Main only. One write per task. A later final for the same task does not replace a shorter partial:
    /// the journal keeps the first id.
    private func landOnce(gen: Int, text: SFTranscription, started: Date) {
        guard gen != landedGen else { return }
        guard text.segments.contains(where: { !$0.substring.isEmpty }) else { return }
        landedGen = gen
        defaults.removeObject(forKey: Key.speechError)
        landTranscript(text, started: started)
    }

    private static func copyBuffer(_ src: AVAudioPCMBuffer) -> AVAudioPCMBuffer? {
        guard let dst = AVAudioPCMBuffer(pcmFormat: src.format, frameCapacity: src.frameLength) else { return nil }
        dst.frameLength = src.frameLength
        let n = Int(src.frameLength)
        let channels = Int(src.format.channelCount)
        if let from = src.floatChannelData, let to = dst.floatChannelData {
            for c in 0..<channels { to[c].update(from: from[c], count: n) }
            return dst
        }
        if let from = src.int16ChannelData, let to = dst.int16ChannelData {
            for c in 0..<channels { to[c].update(from: from[c], count: n) }
            return dst
        }
        return nil
    }

    /// An id for this install: the app binary's modified time. Changes on every reinstall.
    private static let buildId: String = {
        guard let path = Bundle.main.executablePath,
              let date = (try? FileManager.default.attributesOfItem(atPath: path))?[.modificationDate] as? Date else { return "?" }
        return String(Int(date.timeIntervalSince1970))
    }()

    /// False when the long transcriber crashed the app on this install. Main only.
    private func analyzerAllowed() -> Bool {
        if defaults.bool(forKey: Key.analyzerArmed) {
            defaults.set(false, forKey: Key.analyzerArmed)
            defaults.set(Self.buildId, forKey: Key.analyzerOffBuild)
            defaults.set("Speech: the long transcriber crashed the app, so the older recognizer listens until the next install", forKey: Key.speechError)
        }
        return defaults.string(forKey: Key.analyzerOffBuild) != Self.buildId
    }

    @available(iOS 26.0, *)
    private func startLiveSpeech(format: AVAudioFormat) async {
        do {
            let live = try await LiveSpeech.start(format: format, onWords: { [weak self] text, from, to in
                self?.landPlain(text, from: from, to: to)
            }, onFailure: { [weak self] message in
                guard let self else { return }
                self.defaults.set("Speech: \(message)", forKey: Key.speechError)
                DispatchQueue.main.async {
                    self.useAnalyzer = false
                    self.defaults.set(false, forKey: Key.analyzerArmed)
                    guard self.running, self.request == nil else { return }
                    self.newTask()
                }
            })
            speechQueue.async {
                guard self.running else { live.stop(); return }
                self.liveBox.value = live
                self.useAnalyzer = true
                self.speechTimer?.cancel()
                self.speechTimer = nil
                self.liveGen += 1
                self.request?.endAudio()
                self.request = nil
                self.defaults.removeObject(forKey: Key.speechError)
            }
            // Thirty seconds of audio without a trap: the transcriber is safe on this install.
            DispatchQueue.main.asyncAfter(deadline: .now() + 30) { [weak self] in
                guard let self, self.running, self.useAnalyzer else { return }
                self.defaults.set(false, forKey: Key.analyzerArmed)
            }
        } catch {
            let message = error.localizedDescription
            DispatchQueue.main.async {
                self.defaults.set(false, forKey: Key.analyzerArmed)
                self.defaults.set("Speech: \(message)", forKey: Key.speechError)
                guard self.running, self.request == nil else { return }
                self.newTask()
            }
        }
    }

    /// Words from the long-running transcriber. Same voice print as a recognition-task row.
    private func landPlain(_ text: String, from: TimeInterval, to: TimeInterval) {
        let clean = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard clean.count > 1, to > from else { return }
        let onCall = calls.calls.contains { !$0.hasEnded }
        work.async {
            guard from >= self.lastPlainEnd - 0.3 else { return }
            self.lastPlainEnd = to
            var row = HeardRow(kind: "speech", id: "sp:\(Int((from * 1000).rounded()))", at: (from * 1000).rounded(), end: (to * 1000).rounded(), text: clean)
            let fs = self.frames.filter { $0.t >= from - 0.3 && $0.t <= to + 0.6 }.map(\.f)
            let lv = self.levels.filter { $0.t >= from && $0.t <= to + 0.1 }.map(\.db)
            if !lv.isEmpty { row.db = Double((lv.reduce(0, +) / Float(lv.count) * 10).rounded() / 10) }
            if let print = self.ownerPrint(), let mine = VoicePrinter.summary(fs) {
                let score = VoicePrinter.similarity(print, mine)
                let meAt = self.meThreshold()
                row.me = (score * 1000).rounded() / 1000
                row.voice = score >= meAt ? "me" : score < meAt - 0.08 ? "other" : "unknown"
            } else {
                row.voice = "unknown"
            }
            if onCall { row.onCall = true }
            self.appendNow(row)
        }
    }

    private func stalled() {
        noteGap("stalled")
        restartSoon()
    }

    private func landTranscript(_ t: SFTranscription, started: Date) {
        let segs = t.segments.filter { !$0.substring.isEmpty }
        guard !segs.isEmpty else { return }
        let base = started.timeIntervalSince1970
        var groups: [[SFTranscriptionSegment]] = [[segs[0]]]
        for s in segs.dropFirst() {
            let prev = groups[groups.count - 1].last!
            if s.timestamp - (prev.timestamp + prev.duration) > Self.rowPause { groups.append([s]) } else { groups[groups.count - 1].append(s) }
        }
        let onCall = calls.calls.contains { !$0.hasEnded }
        work.async {
            let print = self.ownerPrint()
            let meAt = self.meThreshold()
            for g in groups {
                let from = base + g.first!.timestamp
                let to = base + g.last!.timestamp + g.last!.duration
                let text = g.map(\.substring).joined(separator: " ").replacingOccurrences(of: " ,", with: ",").replacingOccurrences(of: " .", with: ".")
                guard text.count > 1 else { continue }
                var row = HeardRow(kind: "speech", id: "sp:\(Int((from * 1000).rounded()))", at: (from * 1000).rounded(), end: (to * 1000).rounded(), text: text)
                let fs = self.frames.filter { $0.t >= from - 0.3 && $0.t <= to + 0.6 }.map(\.f)
                let lv = self.levels.filter { $0.t >= from && $0.t <= to + 0.1 }.map(\.db)
                if !lv.isEmpty { row.db = Double((lv.reduce(0, +) / Float(lv.count) * 10).rounded() / 10) }
                if let print, let mine = VoicePrinter.summary(fs) {
                    let score = VoicePrinter.similarity(print, mine)
                    row.me = (score * 1000).rounded() / 1000
                    row.voice = score >= meAt ? "me" : score < meAt - 0.08 ? "other" : "unknown"
                } else {
                    row.voice = "unknown"
                }
                if onCall { row.onCall = true }
                self.appendNow(row)
            }
        }
    }

    // MARK: Sounds

    func request(_ request: SNRequest, didProduce result: SNResult) {
        // On the analyzer's queue.
        guard let result = result as? SNClassificationResult, let top = result.classifications.first, top.confidence >= 0.6 else { return }
        let label = top.identifier
        let t = Self.nowS()
        if Self.isMusic(label) { musicUntil = t + 8 }
        if label == "speech" || label == "silence" { closeSoundRun(); return }
        if var run = soundRun, run.label == label, t - run.to < 4 {
            run.to = t
            run.conf = max(run.conf, top.confidence)
            soundRun = run
        } else {
            closeSoundRun()
            soundRun = (label, t, t, top.confidence)
        }
    }

    func request(_ request: SNRequest, didFailWithError error: Error) {}
    func requestDidComplete(_ request: SNRequest) {}

    private func closeSoundRun() {
        guard let run = soundRun else { return }
        soundRun = nil
        guard run.to - run.from >= 3 else { return }
        let at = (run.from * 1000).rounded()
        let row = HeardRow(kind: "sound", id: "snd:\(Int(at)):\(run.label)", at: at, end: (run.to * 1000).rounded(), label: run.label, conf: (run.conf * 100).rounded() / 100)
        work.async { self.appendNow(row) }
    }

    private static func isMusic(_ label: String) -> Bool {
        label == "music" || label == "singing" || label.contains("music") || label.hasSuffix("_guitar") || label == "piano" || label == "drum_kit" || label == "rapping"
    }

    // MARK: Songs

    func session(_ session: SHSession, didFind match: SHMatch) {
        guard let item = match.mediaItems.first else { return }
        let key = "\(item.title ?? "")|\(item.artist ?? "")"
        let t = Self.nowS()
        analysis.async {
            let again = key == self.lastSongKey && t - self.lastSongAt < 600
            self.lastSongAt = t
            self.shazamFrom = 0
            self.lastSongKey = key
            if !again { self.landSong(item, t) }
        }
        defaults.removeObject(forKey: Key.songError)
    }

    private func landSong(_ item: SHMatchedMediaItem, _ t: Double) {
        let at = (t * 1000).rounded()
        var row = HeardRow(kind: "song", id: "song:\(Int(at))", at: at, title: item.title, artist: item.artist)
        row.appleMusicId = item.appleMusicID
        row.isrc = item.isrc
        work.async { self.appendNow(row) }
    }

    func session(_ session: SHSession, didNotFindMatchFor signature: SHSignature, error: Error?) {
        if let error { defaults.set("Song names: \(error.localizedDescription)", forKey: Key.songError) }
    }

    // MARK: Voice

    private func ownerPrint() -> [Float]? {
        (defaults.array(forKey: Key.voicePrint) as? [NSNumber])?.map { $0.floatValue }
    }

    private func meThreshold() -> Double {
        let v = defaults.double(forKey: Key.meAt)
        return v > 0 ? v : 0.9
    }

    /// Listen for `seconds` while the owner reads aloud, then keep the print. Starts listening if it was off.
    func enroll(seconds: Double, _ done: @escaping (Result<Int, Error>) -> Void) {
        start { problem in
            if let problem { return done(.failure(NSError(domain: "BrainAmbient", code: 1, userInfo: [NSLocalizedDescriptionKey: problem]))) }
            self.work.async {
                self.enrolling = (Date().addingTimeInterval(seconds), [], done)
            }
        }
    }

    private func finishEnroll() {
        guard let e = enrolling else { return }
        enrolling = nil
        guard let print = VoicePrinter.summary(e.frames), e.frames.count >= 200 else {
            return e.done(.failure(NSError(domain: "BrainAmbient", code: 2, userInfo: [NSLocalizedDescriptionKey: "Too little voice heard (\(e.frames.count) frames). Read aloud, closer to the phone, and try again."])))
        }
        defaults.set(print.map { NSNumber(value: $0) }, forKey: Key.voicePrint)
        e.done(.success(e.frames.count))
    }

    func setThreshold(_ value: Double) {
        if value > 0 && value < 1 { defaults.set(value, forKey: Key.meAt) }
    }

    func forgetVoice() {
        defaults.removeObject(forKey: Key.voicePrint)
    }

    // MARK: Journal

    private lazy var journalURL: URL? = {
        guard let dir = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first else { return nil }
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        var url = dir.appendingPathComponent("brain2-ambient-journal.jsonl")
        // Words heard stay on this phone and the Mac: no iCloud backup.
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        if !FileManager.default.fileExists(atPath: url.path) { FileManager.default.createFile(atPath: url.path, contents: nil) }
        try? url.setResourceValues(values)
        return url
    }()

    private func write(_ row: HeardRow) {
        work.async { self.appendNow(row) }
    }

    /// Append one row. On `work`.
    private func appendNow(_ row: HeardRow) {
        guard let url = journalURL else { return }
        let seq = defaults.integer(forKey: Key.journalSeq) + 1
        guard var line = try? JSONEncoder().encode(HeardJournalRow(seq: seq, row: row)) else { return }
        line.append(0x0A)
        guard let handle = try? FileHandle(forWritingTo: url) else { return }
        defer { try? handle.close() }
        _ = try? handle.seekToEnd()
        try? handle.write(contentsOf: line)
        defaults.set(seq, forKey: Key.journalSeq)
        defaults.set(row.at, forKey: Key.lastRowAt)
        if row.kind == "song" { defaults.set(defaults.integer(forKey: Key.songs) + 1, forKey: Key.songs) }
        if seq % 500 == 0 { trimNow() }
    }

    private func readAll() -> [HeardJournalRow] {
        guard let url = journalURL, let data = try? Data(contentsOf: url) else { return [] }
        let decoder = JSONDecoder()
        return data.split(separator: 0x0A).compactMap { try? decoder.decode(HeardJournalRow.self, from: Data($0)) }
    }

    private func trimNow() {
        let rows = readAll()
        guard rows.count > Self.maxJournal, let url = journalURL else { return }
        let keep = rows.suffix(Self.maxJournal * 3 / 4)
        let encoder = JSONEncoder()
        var out = Data()
        for r in keep {
            if let line = try? encoder.encode(r) { out.append(line); out.append(0x0A) }
        }
        try? out.write(to: url, options: .atomic)
    }

    func journal(after: Int, limit: Int, _ done: @escaping ([String: Any]) -> Void) {
        work.async {
            let all = self.readAll().filter { $0.seq > after }
            let page = Array(all.prefix(limit))
            let rows: [Any] = page.compactMap { r in
                guard let data = try? JSONEncoder().encode(r.row) else { return nil }
                return try? JSONSerialization.jsonObject(with: data)
            }
            done(["rows": rows, "lastSeq": page.last?.seq ?? after, "more": all.count > page.count])
        }
    }

    // MARK: Status

    func status(_ done: @escaping ([String: Any]) -> Void) {
        DispatchQueue.main.async {
            let speech: String
            switch SFSpeechRecognizer.authorizationStatus() {
            case .authorized: speech = "granted"
            case .denied, .restricted: speech = "denied"
            default: speech = "notDetermined"
            }
            let mic = Self.micGranted() ? "granted" : (AVAudioSession.sharedInstance().recordPermission == .denied ? "denied" : "notDetermined")
            let running = self.hearing
            self.work.async {
                var out: [String: Any] = [
                    "on": self.defaults.bool(forKey: Key.enabled),
                    "listening": running,
                    "mic": mic,
                    "speech": speech,
                    "voiceKnown": self.ownerPrint() != nil,
                    "meAt": self.meThreshold(),
                    "seq": self.defaults.integer(forKey: Key.journalSeq),
                    "songs": self.defaults.integer(forKey: Key.songs),
                    "enrolling": self.enrolling != nil,
                ]
                let last = self.defaults.double(forKey: Key.lastRowAt)
                if last > 0 { out["lastRowAt"] = last }
                if let error = self.defaults.string(forKey: Key.lastError) { out["lastError"] = error }
                if let error = self.defaults.string(forKey: Key.songError) { out["songError"] = error }
                if let error = self.defaults.string(forKey: Key.speechError) { out["speechError"] = error }
                done(out)
            }
        }
    }
}

// MARK: - Capacitor plugin

@objc(AmbientPlugin)
public class AmbientPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "AmbientPlugin"
    public let jsName = "BrainAmbient"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "getStatus", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "start", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "enrollVoice", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "forgetVoice", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setVoiceThreshold", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "readJournal", returnType: CAPPluginReturnPromise),
    ]

    @objc func getStatus(_ call: CAPPluginCall) {
        guard #available(iOS 16.0, *) else { return call.resolve(["on": false, "listening": false, "unsupported": true]) }
        AmbientRecorder.shared.status { call.resolve($0) }
    }

    @objc func start(_ call: CAPPluginCall) {
        guard #available(iOS 16.0, *) else { return call.reject(Self.tooOld) }
        AmbientRecorder.shared.start { problem in
            if let problem { call.reject(problem) } else { call.resolve() }
        }
    }

    @objc func stop(_ call: CAPPluginCall) {
        if #available(iOS 16.0, *) { AmbientRecorder.shared.stop() }
        call.resolve()
    }

    @objc func enrollVoice(_ call: CAPPluginCall) {
        guard #available(iOS 16.0, *) else { return call.reject(Self.tooOld) }
        let seconds = min(60, max(8, call.getDouble("seconds") ?? 20))
        AmbientRecorder.shared.enroll(seconds: seconds) { result in
            switch result {
            case .success(let frames): call.resolve(["frames": frames])
            case .failure(let error): call.reject(error.localizedDescription)
            }
        }
    }

    @objc func forgetVoice(_ call: CAPPluginCall) {
        if #available(iOS 16.0, *) { AmbientRecorder.shared.forgetVoice() }
        call.resolve()
    }

    @objc func setVoiceThreshold(_ call: CAPPluginCall) {
        if #available(iOS 16.0, *) { AmbientRecorder.shared.setThreshold(call.getDouble("value") ?? 0) }
        call.resolve()
    }

    @objc func readJournal(_ call: CAPPluginCall) {
        guard #available(iOS 16.0, *) else { return call.resolve(["rows": [], "lastSeq": 0, "more": false]) }
        let after = call.getInt("afterSeq") ?? 0
        let limit = min(2000, max(1, call.getInt("limit") ?? 500))
        AmbientRecorder.shared.journal(after: after, limit: limit) { call.resolve($0) }
    }

    private static let tooOld = "Ambient listening needs iOS 16 or later."
}
