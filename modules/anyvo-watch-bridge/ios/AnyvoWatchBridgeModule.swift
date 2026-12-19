import ExpoModulesCore
import Foundation
import WatchConnectivity

// ─────────────────────────────────────────────────────────────────────────
// Verbindung iPhone ↔ ANYVO-Uhr-App (Apple Watch Paket B).
//
// iPhone → Uhr: nur ANZEIGE-Zustand laufender Aufnahmen als JSON-Text (Titel, grosse Zahl,
//   Zeit, Pause, Tasten-Beschriftungen, Liegezeiten). updateApplicationContext: die Uhr
//   bekommt immer den neusten Stand, auch wenn sie gerade nicht läuft. KEINE GPS-Punkte,
//   Route, Konto- oder Hunde-IDs.
// Uhr → iPhone: nur feste Befehle ("item" | "pause" | "resume" | "pauseToggle" | "pee" | "poo").
//   Sie gehen über denselben Weg wie die Uhr-Taste der Live-Aktivität (#680):
//   NotificationCenter "anyvo.watchAction" → Modul anyvo-session-activity → onWatchAction →
//   dieselbe Funktion wie die Taste in der App. Nie Beenden, nie Start.
// Ohne gekoppelte Uhr oder ohne installierte Uhr-App passiert nichts.
// ─────────────────────────────────────────────────────────────────────────

/// Gleiche Namen wie plugins/ios/shared/AnyvoWatchActionIntent.swift (anderes Target).
private enum WatchBridgeNames {
  static let notification = Notification.Name("anyvo.watchAction")
  static let allowed: Set<String> = ["item", "pause", "resume", "pauseToggle", "pee", "poo"]
  static let stateKey = "state"
  static let actionKey = "action"
}

final class AnyvoWatchSessionDelegate: NSObject, WCSessionDelegate {
  static let shared = AnyvoWatchSessionDelegate()
  /// Zuletzt gewünschter Zustand; wird nach der Aktivierung nachgeschickt.
  private var pendingState: String?

  func activate() {
    guard WCSession.isSupported() else { return }
    let session = WCSession.default
    if session.delegate == nil { session.delegate = self }
    if session.activationState != .activated { session.activate() }
  }

  func push(state: String) {
    guard WCSession.isSupported() else { return }
    let session = WCSession.default
    guard session.activationState == .activated else {
      pendingState = state
      activate()
      return
    }
    pendingState = nil
    guard session.isPaired, session.isWatchAppInstalled else { return }
    try? session.updateApplicationContext([WatchBridgeNames.stateKey: state])
  }

  // MARK: WCSessionDelegate

  func session(_ session: WCSession, activationDidCompleteWith activationState: WCSessionActivationState, error: Error?) {
    guard activationState == .activated, let state = pendingState else { return }
    DispatchQueue.main.async { self.push(state: state) }
  }

  func sessionDidBecomeInactive(_ session: WCSession) {}

  func sessionDidDeactivate(_ session: WCSession) {
    // Uhr gewechselt: neu aktivieren, damit die neue Uhr Befehle schicken kann.
    session.activate()
  }

  func session(_ session: WCSession, didReceiveMessage message: [String: Any], replyHandler: @escaping ([String: Any]) -> Void) {
    replyHandler(["ok": handle(message)])
  }

  func session(_ session: WCSession, didReceiveMessage message: [String: Any]) {
    _ = handle(message)
  }

  /// Nur feste Befehle; alles andere wird ignoriert.
  private func handle(_ message: [String: Any]) -> Bool {
    guard let action = message[WatchBridgeNames.actionKey] as? String,
          WatchBridgeNames.allowed.contains(action) else { return false }
    DispatchQueue.main.async {
      NotificationCenter.default.post(
        name: WatchBridgeNames.notification, object: nil,
        userInfo: ["action": action, "sessionKey": ""]
      )
    }
    return true
  }
}

public class AnyvoWatchBridgeModule: Module {
  public func definition() -> ModuleDefinition {
    Name("AnyvoWatchBridge")

    // Früh aktivieren, damit Befehle der Uhr auch ankommen, bevor JS etwas sendet.
    OnCreate {
      AnyvoWatchSessionDelegate.shared.activate()
    }

    /// true, wenn eine Uhr gekoppelt UND die ANYVO-Uhr-App installiert ist.
    Function("isWatchAppInstalled") { () -> Bool in
      guard WCSession.isSupported() else { return false }
      let s = WCSession.default
      return s.activationState == .activated && s.isPaired && s.isWatchAppInstalled
    }

    /// Anzeige-Zustand als JSON-Text (max. 8 KB, sonst verworfen).
    Function("setState") { (json: String) in
      guard json.utf8.count <= 8192 else { return }
      DispatchQueue.main.async { AnyvoWatchSessionDelegate.shared.push(state: json) }
    }
  }
}
