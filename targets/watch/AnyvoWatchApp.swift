import SwiftUI

// ANYVO auf der Apple Watch (Paket B): zeigt die laufende Aufnahme des iPhones
// (Lauf, Fährte legen/suchen, Gassi) und laufende Liegezeiten, mit festen Tasten
// (Gegenstand, Pause/Weiter, Pipi, Kot). Das iPhone bleibt das Aufnahmegerät.
@main
struct AnyvoWatchApp: App {
  @State private var store = WatchSessionStore.shared

  var body: some Scene {
    WindowGroup {
      ContentView()
        .environment(store)
        .onAppear { store.start() }
    }
  }
}
