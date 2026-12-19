import Foundation

// ─────────────────────────────────────────────────────────────────────────
// Anzeige-Zustand, den das iPhone schickt (modules/anyvo-watch-bridge/index.ts, WatchState v1).
// Nur fertig übersetzte Texte, Zahlen und Tasten. Keine GPS-Punkte, keine Konto- oder Hunde-IDs.
// ─────────────────────────────────────────────────────────────────────────

/// Feste Befehle, die die Uhr ans iPhone schicken darf. Nie Beenden, nie Start.
enum WatchCommands {
  static let allowed: Set<String> = ["item", "pause", "resume", "pauseToggle", "pee", "poo"]
}

struct WatchButton: Codable, Hashable {
  let action: String
  let label: String
}

struct WatchRecording: Codable, Equatable {
  /// "lauf" | "legen" | "suche" | "gassi"
  let kind: String
  let title: String
  let value: String
  let unit: String
  let side: String
  let elapsedS: Int
  let paused: Bool
  let pausedLabel: String
  /// Erste Taste = Hauptaktion (Doppeltippen).
  let buttons: [WatchButton]

  var safeButtons: [WatchButton] {
    Array(buttons.filter { WatchCommands.allowed.contains($0.action) && !$0.label.isEmpty }.prefix(3))
  }

  /// Passender Befehl für einen Siri-Befehl: «Pause» trifft je nach Aufnahme
  /// pauseToggle, pause oder resume. nil, wenn diese Aufnahme den Befehl nicht anbietet.
  func command(for wanted: String) -> String? {
    let offered = safeButtons.map(\.action)
    if wanted == "pauseToggle" {
      return ["pauseToggle", "pause", "resume"].first { offered.contains($0) }
    }
    return offered.contains(wanted) ? wanted : nil
  }

  var symbol: String {
    switch kind {
    case "lauf": return "figure.run"
    case "legen": return "point.bottomleft.forward.to.point.topright.scurvepath"
    case "suche": return "magnifyingglass"
    case "gassi": return "pawprint.fill"
    default: return "pawprint"
    }
  }
}

struct WatchResting: Codable, Hashable {
  let dogName: String
  let label: String
  let sinceLabel: String
  let startedAtMs: Double

  var startedAt: Date { Date(timeIntervalSince1970: startedAtMs / 1000) }
}

struct WatchState: Codable, Equatable {
  let v: Int
  let sentAtMs: Double
  let recording: WatchRecording?
  let resting: [WatchResting]

  var sentAt: Date { Date(timeIntervalSince1970: sentAtMs / 1000) }

  static func decode(_ json: String) -> WatchState? {
    guard let data = json.data(using: .utf8),
          let state = try? JSONDecoder().decode(WatchState.self, from: data),
          state.v == 1 else { return nil }
    return state
  }
}

extension WatchRecording {
  /// Startzeit der Uhr-Anzeige: Sendezeit minus gelaufene Sekunden (Pausen schon abgezogen).
  func clockStart(sentAt: Date) -> Date { sentAt.addingTimeInterval(-Double(elapsedS)) }
}
