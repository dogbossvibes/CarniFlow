import AppIntents

// ─────────────────────────────────────────────────────────────────────────
// Siri auf der Uhr («Gegenstand in ANYVO», «Pause in ANYVO», «Pipi in ANYVO», «Kot in ANYVO»).
// Läuft in der Uhr-App und schickt denselben festen Befehl wie die Taste ans iPhone.
// Nur wenn gerade eine Aufnahme läuft, die diesen Befehl anbietet. Nie Beenden, nie Start.
// ─────────────────────────────────────────────────────────────────────────

@MainActor
enum WatchIntentRunner {
  private static func dialog(_ key: String.LocalizationValue) -> IntentDialog {
    IntentDialog(LocalizedStringResource(key))
  }

  static func run(_ wanted: String) async -> IntentDialog {
    let store = WatchSessionStore.shared
    guard await store.ensureActivated() else {
      return dialog("watch.intent.unreachable")
    }
    guard let rec = store.state?.recording else {
      return dialog("watch.intent.noRecording")
    }
    guard let command = rec.command(for: wanted) else {
      return dialog("watch.intent.notAvailable")
    }
    switch await store.send(command) {
    case .ok: return dialog("watch.intent.done")
    case .ignored: return dialog("watch.intent.notAvailable")
    case .unreachable: return dialog("watch.intent.unreachable")
    }
  }
}

struct AnyvoWatchItemIntent: AppIntent {
  static var title: LocalizedStringResource = "watch.intent.item.title"
  static var description = IntentDescription("watch.intent.item.description")
  static var openAppWhenRun: Bool = false

  func perform() async throws -> some IntentResult & ProvidesDialog {
    .result(dialog: await WatchIntentRunner.run("item"))
  }
}

struct AnyvoWatchPauseIntent: AppIntent {
  static var title: LocalizedStringResource = "watch.intent.pause.title"
  static var description = IntentDescription("watch.intent.pause.description")
  static var openAppWhenRun: Bool = false

  func perform() async throws -> some IntentResult & ProvidesDialog {
    .result(dialog: await WatchIntentRunner.run("pauseToggle"))
  }
}

struct AnyvoWatchPeeIntent: AppIntent {
  static var title: LocalizedStringResource = "watch.intent.pee.title"
  static var description = IntentDescription("watch.intent.pee.description")
  static var openAppWhenRun: Bool = false

  func perform() async throws -> some IntentResult & ProvidesDialog {
    .result(dialog: await WatchIntentRunner.run("pee"))
  }
}

struct AnyvoWatchPooIntent: AppIntent {
  static var title: LocalizedStringResource = "watch.intent.poo.title"
  static var description = IntentDescription("watch.intent.poo.description")
  static var openAppWhenRun: Bool = false

  func perform() async throws -> some IntentResult & ProvidesDialog {
    .result(dialog: await WatchIntentRunner.run("poo"))
  }
}

struct AnyvoWatchShortcuts: AppShortcutsProvider {
  static var appShortcuts: [AppShortcut] {
    AppShortcut(
      intent: AnyvoWatchItemIntent(),
      phrases: ["Mark item in \(.applicationName)", "Item in \(.applicationName)"],
      shortTitle: "watch.intent.item.short",
      systemImageName: "flag.fill"
    )
    AppShortcut(
      intent: AnyvoWatchPauseIntent(),
      phrases: ["Pause \(.applicationName)", "Resume \(.applicationName)"],
      shortTitle: "watch.intent.pause.short",
      systemImageName: "playpause.fill"
    )
    AppShortcut(
      intent: AnyvoWatchPeeIntent(),
      phrases: ["Pee in \(.applicationName)"],
      shortTitle: "watch.intent.pee.short",
      systemImageName: "drop.fill"
    )
    AppShortcut(
      intent: AnyvoWatchPooIntent(),
      phrases: ["Poo in \(.applicationName)"],
      shortTitle: "watch.intent.poo.short",
      systemImageName: "leaf.fill"
    )
  }
}
