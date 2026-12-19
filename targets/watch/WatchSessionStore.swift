import Foundation
import Observation
import WatchConnectivity
import WatchKit

// ─────────────────────────────────────────────────────────────────────────
// Verbindung Uhr ↔ iPhone (Gegenstück: modules/anyvo-watch-bridge/ios/AnyvoWatchBridgeModule.swift).
// Empfängt den Anzeige-Zustand (applicationContext "state") und schickt feste Befehle
// mit Rückmeldung (sendMessage). Ist das iPhone nicht erreichbar, sagt die Uhr das
// (Vibration + Hinweis) statt still nichts zu tun.
// ─────────────────────────────────────────────────────────────────────────

enum WatchSendResult: Equatable {
  case ok
  /// iPhone hat den Befehl nicht angenommen (z. B. keine passende Aufnahme).
  case ignored
  case unreachable
}

@MainActor
@Observable
final class WatchSessionStore: NSObject, WCSessionDelegate {
  static let shared = WatchSessionStore()

  private(set) var state: WatchState?
  private(set) var reachable = false
  /// Befehl, der gerade unterwegs ist (Taste kurz gesperrt, damit nichts doppelt geht).
  private(set) var busyAction: String?
  /// Kurze Rückmeldung unter den Tasten, verschwindet nach 3 s.
  private(set) var feedback: WatchSendResult?

  @ObservationIgnored private var feedbackTask: Task<Void, Never>?

  override private init() {
    super.init()
  }

  func start() {
    guard WCSession.isSupported() else { return }
    let session = WCSession.default
    if session.delegate == nil { session.delegate = self }
    if session.activationState != .activated { session.activate() }
  }

  /// Wartet bis 3 s auf die Aktivierung (z. B. wenn Siri die App im Hintergrund startet).
  func ensureActivated() async -> Bool {
    guard WCSession.isSupported() else { return false }
    start()
    var tries = 0
    while WCSession.default.activationState != .activated && tries < 30 {
      try? await Task.sleep(nanoseconds: 100_000_000)
      tries += 1
    }
    if WCSession.default.activationState == .activated {
      apply(WCSession.default.receivedApplicationContext["state"] as? String)
      reachable = WCSession.default.isReachable
      return true
    }
    return false
  }

  @discardableResult
  func send(_ action: String) async -> WatchSendResult {
    guard WatchCommands.allowed.contains(action), busyAction == nil else { return .ignored }
    busyAction = action
    let result = await deliver(action)
    busyAction = nil
    WKInterfaceDevice.current().play(result == .ok ? .success : .failure)
    show(result)
    return result
  }

  private func deliver(_ action: String) async -> WatchSendResult {
    guard await ensureActivated() else { return .unreachable }
    let session = WCSession.default
    guard session.isReachable else { return .unreachable }
    return await withCheckedContinuation { (cont: CheckedContinuation<WatchSendResult, Never>) in
      session.sendMessage(
        ["action": action],
        replyHandler: { reply in
          cont.resume(returning: (reply["ok"] as? Bool) == true ? .ok : .ignored)
        },
        errorHandler: { _ in
          cont.resume(returning: .unreachable)
        }
      )
    }
  }

  private func show(_ result: WatchSendResult) {
    feedback = result
    feedbackTask?.cancel()
    feedbackTask = Task { [weak self] in
      try? await Task.sleep(nanoseconds: 3_000_000_000)
      guard !Task.isCancelled else { return }
      self?.feedback = nil
    }
  }

  private func apply(_ json: String?) {
    guard let json, let next = WatchState.decode(json) else { return }
    // Ältere Stände nie über neuere legen.
    if let current = state, current.sentAtMs > next.sentAtMs { return }
    state = next
  }

  // MARK: WCSessionDelegate (kommt auf einem Hintergrund-Thread)

  nonisolated func session(_ session: WCSession, activationDidCompleteWith activationState: WCSessionActivationState, error: Error?) {
    let json = session.receivedApplicationContext["state"] as? String
    let isReachable = session.isReachable
    Task { @MainActor in
      self.apply(json)
      self.reachable = isReachable
    }
  }

  nonisolated func session(_ session: WCSession, didReceiveApplicationContext applicationContext: [String: Any]) {
    let json = applicationContext["state"] as? String
    Task { @MainActor in self.apply(json) }
  }

  nonisolated func sessionReachabilityDidChange(_ session: WCSession) {
    let isReachable = session.isReachable
    Task { @MainActor in self.reachable = isReachable }
  }
}
