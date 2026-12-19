import AppIntents
import SwiftUI
import WidgetKit

// ─────────────────────────────────────────────────────────────────────────
// Steuerelemente (iOS 18+): Kontrollzentrum und Sperrbildschirm des iPhones, ab watchOS 26
// auch Kontrollzentrum, Smart Stack und Action-Taste der Apple Watch Ultra — ohne Uhr-App.
// Wird per plugins/withAnyvoRestingLiveActivity.js in das Widget-Target `LiveActivity`
// kopiert und im WidgetBundle registriert (nur ab iOS 18).
//
// Jeder Knopf löst AnyvoWatchActionIntent mit einem FESTEN Befehl aus. Der Intent läuft
// als LiveActivityIntent im App-Prozess und öffnet die App nicht (sonst zeigt die Uhr das
// Steuerelement nicht an). Wirkung nur während einer laufenden Aufnahme; sonst passiert nichts.
// Kein Beenden, kein Start einer Aufnahme, keine Daten im Widget.
// ─────────────────────────────────────────────────────────────────────────

@available(iOS 18.0, *)
struct AnyvoItemControl: ControlWidget {
  var body: some ControlWidgetConfiguration {
    StaticControlConfiguration(kind: "com.anyvo.app.control.item") {
      ControlWidgetButton(action: AnyvoWatchActionIntent(action: "item", sessionKey: "")) {
        Label("ctl.item", systemImage: "diamond.fill")
      }
    }
    .displayName("ctl.item")
    .description("ctl.itemDescription")
  }
}

@available(iOS 18.0, *)
struct AnyvoPauseControl: ControlWidget {
  var body: some ControlWidgetConfiguration {
    StaticControlConfiguration(kind: "com.anyvo.app.control.pause") {
      ControlWidgetButton(action: AnyvoWatchActionIntent(action: "pauseToggle", sessionKey: "")) {
        Label("ctl.pause", systemImage: "playpause.fill")
      }
    }
    .displayName("ctl.pause")
    .description("ctl.pauseDescription")
  }
}

@available(iOS 18.0, *)
struct AnyvoPeeControl: ControlWidget {
  var body: some ControlWidgetConfiguration {
    StaticControlConfiguration(kind: "com.anyvo.app.control.pee") {
      ControlWidgetButton(action: AnyvoWatchActionIntent(action: "pee", sessionKey: "")) {
        Label("ctl.pee", systemImage: "drop.fill")
      }
    }
    .displayName("ctl.pee")
    .description("ctl.peeDescription")
  }
}

@available(iOS 18.0, *)
struct AnyvoPooControl: ControlWidget {
  var body: some ControlWidgetConfiguration {
    StaticControlConfiguration(kind: "com.anyvo.app.control.poo") {
      ControlWidgetButton(action: AnyvoWatchActionIntent(action: "poo", sessionKey: "")) {
        Label("ctl.poo", systemImage: "circle.fill")
      }
    }
    .displayName("ctl.poo")
    .description("ctl.pooDescription")
  }
}

/// Alle Steuerelemente; im Haupt-Bundle hinter `if #available(iOS 18.0, *)` eingehängt.
@available(iOS 18.0, *)
struct AnyvoControlsBundle: WidgetBundle {
  var body: some Widget {
    AnyvoItemControl()
    AnyvoPauseControl()
    AnyvoPeeControl()
    AnyvoPooControl()
  }
}
