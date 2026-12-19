import ActivityKit
import Foundation

// ─────────────────────────────────────────────────────────────────────────
// Grosse Live-Aktivität für laufende Aufnahmen (Zughund-Lauf, Fährte legen,
// Fährte suchen) — EINZIGE Schema-Definition. Wird unverändert zusätzlich in
// das Widget-Target `LiveActivity` kopiert (plugins/withAnyvoRestingLiveActivity.js).
//
// Nur Darstellung. KEINE GPS-Punkte, Route, Konto-ID, Tokens oder Pfade.
// Alle Texte kommen fertig formatiert und übersetzt aus der App.
// Die Aktivität ist nie Quelle für den Aufnahme-Zustand.
// ─────────────────────────────────────────────────────────────────────────
@available(iOS 16.1, *)
struct AnyvoSessionActivityAttributes: ActivityAttributes {
  public struct ContentState: Codable, Hashable {
    var title: String
    var value: String
    var unit: String
    var side: String
    var detail: String
    var chip: String
    /// Beginn der laufenden Uhr (jetzt minus bisherige Zeit ohne Pausen); nil = pausiert.
    var timerStart: Date?
    var elapsedText: String
    var paused: Bool
    var pausedLabel: String
    /// 0…1, -1 = kein Balken.
    var progress: Double
    var progressStart: String
    var progressEnd: String
    var points: [Double]
    /// Nur Apple Watch (Smart Stack, ab iOS 18): Befehl der Doppeltippen-Taste, "item" | "pause" | "resume".
    /// nil = keine Taste. Optional, damit ältere Zustände ohne diese Felder weiter lesbar sind.
    var watchAction: String?
    /// Übersetzte Beschriftung der Uhr-Taste, z. B. «Gegenstand».
    var watchActionLabel: String?
  }

  /// "lauf" | "legen" | "suche"
  var kind: String
  var sessionKey: String
  var deepLinkUrl: String
}
