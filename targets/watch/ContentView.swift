import SwiftUI

private let anyvoAccent = Color("anyvoAccent")
private let anyvoPause = Color("anyvoPause")

struct ContentView: View {
  @Environment(WatchSessionStore.self) private var store

  var body: some View {
    NavigationStack {
      content
    }
  }

  @ViewBuilder private var content: some View {
    let state = store.state
    let resting = state?.resting ?? []
    if let state, let rec = state.recording {
      if resting.isEmpty {
        RecordingView(rec: rec, sentAt: state.sentAt)
      } else {
        // Aufnahme und Liegezeit gleichzeitig: mit der Krone blättern.
        TabView {
          RecordingView(rec: rec, sentAt: state.sentAt)
          RestingView(resting: resting)
        }
        .tabViewStyle(.verticalPage)
      }
    } else if !resting.isEmpty {
      RestingView(resting: resting)
    } else {
      IdleView()
    }
  }
}

// MARK: Laufende Aufnahme

struct RecordingView: View {
  let rec: WatchRecording
  let sentAt: Date
  @Environment(WatchSessionStore.self) private var store

  var body: some View {
    let buttons = rec.safeButtons
    let start = rec.clockStart(sentAt: sentAt)
    ScrollView {
      VStack(alignment: .leading, spacing: 6) {
        Label {
          Text(rec.title).lineLimit(1)
        } icon: {
          Image(systemName: rec.symbol).foregroundStyle(anyvoAccent)
        }
        .font(.footnote.weight(.semibold))

        HStack(alignment: .firstTextBaseline, spacing: 4) {
          Text(rec.value)
            .font(.system(size: 40, weight: .semibold, design: .rounded))
            .monospacedDigit()
            .minimumScaleFactor(0.6)
            .lineLimit(1)
          Text(rec.unit)
            .font(.footnote)
            .foregroundStyle(.secondary)
        }

        HStack(spacing: 6) {
          // Läuft auf der Uhr selbst weiter, ohne dass das iPhone jede Sekunde senden muss.
          Text(timerInterval: start...start.addingTimeInterval(86_400),
               pauseTime: rec.paused ? sentAt : nil,
               countsDown: false)
            .font(.title3.weight(.medium))
            .monospacedDigit()
          if rec.paused {
            Label(rec.pausedLabel, systemImage: "pause.fill")
              .font(.footnote.weight(.semibold))
              .foregroundStyle(anyvoPause)
              .lineLimit(1)
          }
        }

        if !rec.side.isEmpty {
          Text(rec.side).font(.footnote).foregroundStyle(.secondary).lineLimit(2)
        }

        ForEach(Array(buttons.enumerated()), id: \.element) { index, button in
          CommandButton(button: button, primary: index == 0)
        }

        FeedbackLine()
        StaleLine(sentAt: sentAt)
      }
      .frame(maxWidth: .infinity, alignment: .leading)
    }
  }
}

/// Taste für einen festen Befehl. Die erste Taste ist die Hauptaktion:
/// Doppeltippen (Daumen + Zeigefinger) löst sie aus, ohne den Bildschirm zu berühren.
struct CommandButton: View {
  let button: WatchButton
  let primary: Bool
  @Environment(WatchSessionStore.self) private var store

  var body: some View {
    let busy = store.busyAction != nil
    if primary {
      Button { send() } label: {
        Label(button.label, systemImage: symbol).frame(maxWidth: .infinity)
      }
      .buttonStyle(.borderedProminent)
      .tint(anyvoAccent)
      .foregroundStyle(.black)
      .disabled(busy)
      .handGestureShortcut(.primaryAction)
    } else {
      Button { send() } label: {
        Label(button.label, systemImage: symbol).frame(maxWidth: .infinity)
      }
      .buttonStyle(.bordered)
      .disabled(busy)
    }
  }

  private func send() {
    Task { await store.send(button.action) }
  }

  private var symbol: String {
    switch button.action {
    case "item": return "flag.fill"
    case "pause": return "pause.fill"
    case "resume": return "play.fill"
    case "pauseToggle": return "playpause.fill"
    case "pee": return "drop.fill"
    case "poo": return "leaf.fill"
    default: return "circle"
    }
  }
}

/// Rückmeldung nach dem Tippen: angekommen oder iPhone nicht erreichbar.
struct FeedbackLine: View {
  @Environment(WatchSessionStore.self) private var store

  var body: some View {
    switch store.feedback {
    case .ok:
      Label("watch.feedback.ok", systemImage: "checkmark.circle.fill")
        .font(.footnote).foregroundStyle(anyvoAccent)
    case .ignored:
      Label("watch.feedback.ignored", systemImage: "exclamationmark.circle")
        .font(.footnote).foregroundStyle(.secondary)
    case .unreachable:
      Label("watch.feedback.unreachable", systemImage: "iphone.slash")
        .font(.footnote).foregroundStyle(anyvoPause)
    case nil:
      if !store.reachable {
        Label("watch.unreachable", systemImage: "iphone.slash")
          .font(.footnote).foregroundStyle(.secondary)
      }
    }
  }
}

/// Hinweis, wenn der Stand alt ist (z. B. App auf dem iPhone beendet).
struct StaleLine: View {
  let sentAt: Date

  var body: some View {
    TimelineView(.periodic(from: .now, by: 60)) { context in
      if context.date.timeIntervalSince(sentAt) > 15 * 60 {
        HStack(spacing: 3) {
          Text("watch.stale")
          Text(sentAt, style: .relative)
        }
        .font(.caption2)
        .foregroundStyle(.secondary)
      }
    }
  }
}

// MARK: Liegezeit

struct RestingView: View {
  let resting: [WatchResting]

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 10) {
        ForEach(resting, id: \.self) { item in
          VStack(alignment: .leading, spacing: 2) {
            Label {
              Text(verbatim: "\(item.dogName) · \(item.label)").lineLimit(1)
            } icon: {
              Image(systemName: "hourglass").foregroundStyle(anyvoAccent)
            }
            .font(.footnote.weight(.semibold))
            Text(timerInterval: item.startedAt...item.startedAt.addingTimeInterval(86_400), countsDown: false)
              .font(.system(size: 34, weight: .semibold, design: .rounded))
              .monospacedDigit()
            HStack(spacing: 3) {
              Text(item.sinceLabel)
              Text(item.startedAt, style: .time)
            }
            .font(.footnote)
            .foregroundStyle(.secondary)
          }
        }
      }
      .frame(maxWidth: .infinity, alignment: .leading)
    }
  }
}

// MARK: Nichts läuft

struct IdleView: View {
  var body: some View {
    VStack(spacing: 8) {
      Image(systemName: "pawprint.fill")
        .font(.title)
        .foregroundStyle(anyvoAccent)
      Text("watch.idle.title")
        .font(.headline)
      Text("watch.idle.hint")
        .font(.footnote)
        .foregroundStyle(.secondary)
        .multilineTextAlignment(.center)
    }
    .padding(.horizontal, 4)
  }
}
