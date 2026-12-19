import AppIntents
import Foundation

// ─────────────────────────────────────────────────────────────────────────
// Uhr-Taste der grossen Live-Aktivität (Apple Watch, Smart Stack, ab iOS 18 / watchOS 11)
// und Befehl der Steuerelemente (Kontrollzentrum, Smart Stack, Action-Taste der Ultra; ab
// watchOS 26 auch ohne Uhr-App, ausgeführt auf dem iPhone; plugins/ios/widget/AnyvoWatchControls.swift).
// Liegt im App-Target UND im Widget-Target `LiveActivity` (plugins/withAnyvoRestingLiveActivity.js):
// Das Widget braucht den Typ für Button(intent:), ausgeführt wird perform() als
// LiveActivityIntent im App-Prozess, also dort, wo die Aufnahme läuft.
//
// perform() gibt nur einen festen Befehl ("item" | "pause" | "resume" | "pauseToggle" | "pee" | "poo")
// und die Kennung der
// Aufnahme (bei Steuerelementen leer) weiter (NotificationCenter → Modul anyvo-session-activity → Ereignis onWatchAction
// → dieselbe Funktion wie die Taste in der App). Kein Beenden, keine Orts- oder Kontodaten,
// nichts wird hier gespeichert. Unbekannte Befehle werden ignoriert.
// ─────────────────────────────────────────────────────────────────────────

enum AnyvoWatchAction {
  /// Gleicher Name wie AnyvoWatchActionNames im Modul (anderes Target).
  static let notification = Notification.Name("anyvo.watchAction")
  static let allowed: Set<String> = ["item", "pause", "resume", "pauseToggle", "pee", "poo"]
}

@available(iOS 17.0, *)
struct AnyvoWatchActionIntent: LiveActivityIntent {
  static var title: LocalizedStringResource = "intent.watchAction.title"
  /// Nicht in Kurzbefehlen/Spotlight anbieten: nur für die Taste in der Live-Aktivität.
  static var isDiscoverable: Bool = false

  @Parameter(title: "intent.watchAction.action")
  var action: String

  @Parameter(title: "intent.watchAction.session")
  var sessionKey: String

  init() {}

  init(action: String, sessionKey: String) {
    self.action = action
    self.sessionKey = sessionKey
  }

  func perform() async throws -> some IntentResult {
    guard AnyvoWatchAction.allowed.contains(action) else { return .result() }
    let info: [String: String] = ["action": action, "sessionKey": sessionKey]
    await MainActor.run {
      NotificationCenter.default.post(name: AnyvoWatchAction.notification, object: nil, userInfo: info)
    }
    return .result()
  }
}
