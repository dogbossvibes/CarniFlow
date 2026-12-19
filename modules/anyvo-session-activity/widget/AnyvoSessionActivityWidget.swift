import ActivityKit
import AppIntents
import SwiftUI
import WidgetKit

// ─────────────────────────────────────────────────────────────────────────
// Grosse Live-Aktivität für Zughund-Lauf, Fährte legen und Fährte suchen:
// Sperrbildschirm + Dynamic Island (Mockup «A+», Bild 4).
// Wird per plugins/withAnyvoRestingLiveActivity.js in das Widget-Target
// `LiveActivity` kopiert und im WidgetBundle registriert.
// Die Uhr läuft in SwiftUI selbst (Text(timerInterval:)), die App schickt
// nur alle paar Sekunden neue Werte. Alle Texte kommen übersetzt aus der App.
// Antippen öffnet die laufende Aufnahme in der App (widgetURL).
// ─────────────────────────────────────────────────────────────────────────

@available(iOS 16.2, *)
private enum SessionStyle {
  static let mint = Color(red: 21 / 255, green: 230 / 255, blue: 195 / 255)        // #15E6C3
  static let blue = Color(red: 59 / 255, green: 130 / 255, blue: 246 / 255)        // Verlauf links (Mockup)
  static let background = Color(red: 15 / 255, green: 17 / 255, blue: 21 / 255)    // #0F1115
  static let track = Color.white.opacity(0.14)
  static let compactFontSize: CGFloat = 12
  static let compactTimerWidth: CGFloat = 48
  static let compactChipWidth: CGFloat = 58

  static func watchSymbol(_ action: String) -> String {
    switch action {
    case "pause": return "pause.fill"
    case "resume": return "play.fill"
    default: return "diamond.fill"
    }
  }

  static func symbol(_ kind: String) -> String {
    switch kind {
    case "lauf": return "figure.run"
    default: return "pawprint.fill"
    }
  }
}

@available(iOS 16.2, *)
private extension AnyvoSessionActivityAttributes {
  var url: URL? { URL(string: deepLinkUrl) }
}

/// Laufende Uhr; bei Pause der feste Text aus der App.
@available(iOS 16.2, *)
private struct SessionClock: View {
  let state: AnyvoSessionActivityAttributes.ContentState
  var body: some View {
    if let start = state.timerStart, !state.paused {
      // Obergrenze nur technisch nötig: Live-Aktivitäten enden spätestens nach 8 h (Anzeige bis 12 h).
      Text(timerInterval: start...start.addingTimeInterval(24 * 60 * 60), countsDown: false, showsHours: true)
        .monospacedDigit()
    } else {
      Text(state.elapsedText).monospacedDigit()
    }
  }
}

@available(iOS 16.2, *)
private struct SessionProgressBar: View {
  let progress: Double
  let points: [Double]
  var height: CGFloat = 6

  var body: some View {
    GeometryReader { geo in
      let w = geo.size.width
      ZStack(alignment: .leading) {
        Capsule().fill(SessionStyle.track)
        Capsule()
          .fill(LinearGradient(colors: [SessionStyle.blue, SessionStyle.mint], startPoint: .leading, endPoint: .trailing))
          .frame(width: max(height, w * min(1, max(0, progress))))
        ForEach(Array(points.enumerated()), id: \.offset) { _, p in
          Circle()
            .fill(p <= progress ? Color.white : Color.white.opacity(0.35))
            .frame(width: height - 1, height: height - 1)
            .offset(x: min(w - height, max(0, w * p - height / 2)))
        }
      }
    }
    .frame(height: height)
    .accessibilityHidden(true)
  }
}

// Sperrbildschirm: Titel · ANYVO / 2,37 km   12:19 / 5:12 /km / Balken / Start … Ziel
@available(iOS 16.2, *)
private struct SessionLockScreenView: View {
  let attributes: AnyvoSessionActivityAttributes
  let state: AnyvoSessionActivityAttributes.ContentState

  var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      HStack(spacing: 6) {
        Circle()
          .fill(state.paused ? Color.white.opacity(0.5) : SessionStyle.mint)
          .frame(width: 7, height: 7)
          .accessibilityHidden(true)
        Text(state.title)
          .font(.subheadline.weight(.semibold))
          .foregroundStyle(.white)
          .lineLimit(1)
          .truncationMode(.tail)
        Spacer(minLength: 6)
        if state.paused {
          Label(state.pausedLabel, systemImage: "pause.fill")
            .font(.caption2.weight(.bold))
            .foregroundStyle(.black)
            .padding(.horizontal, 7)
            .padding(.vertical, 2)
            .background(Capsule().fill(Color.white.opacity(0.85)))
        } else {
          Text("ANYVO")
            .font(.caption2.weight(.bold))
            .foregroundStyle(.white.opacity(0.55))
            .accessibilityHidden(true)
        }
      }

      HStack(alignment: .lastTextBaseline) {
        HStack(alignment: .lastTextBaseline, spacing: 4) {
          Text(state.value)
            .font(.system(size: 40, weight: .heavy, design: .rounded))
            .monospacedDigit()
            .foregroundStyle(.white)
          Text(state.unit)
            .font(.title3.weight(.semibold))
            .foregroundStyle(.white.opacity(0.6))
        }
        .lineLimit(1)
        .minimumScaleFactor(0.6)
        Spacer(minLength: 8)
        VStack(alignment: .trailing, spacing: 0) {
          SessionClock(state: state)
            .font(.system(.title2, design: .rounded).weight(.bold))
            .foregroundStyle(state.paused ? .white.opacity(0.6) : .white)
            .multilineTextAlignment(.trailing)
            .frame(maxWidth: 110, alignment: .trailing)
            .lineLimit(1)
          if !state.side.isEmpty {
            Text(state.side)
              .font(.caption)
              .foregroundStyle(.white.opacity(0.6))
              .lineLimit(1)
          }
        }
      }

      if state.progress >= 0 {
        SessionProgressBar(progress: state.progress, points: state.points)
        HStack {
          Text(state.progressStart)
          Spacer(minLength: 6)
          Text(state.progressEnd)
        }
        .font(.caption2)
        .foregroundStyle(.white.opacity(0.6))
        .lineLimit(1)
      } else if !state.detail.isEmpty {
        Text(state.detail)
          .font(.caption)
          .foregroundStyle(.white.opacity(0.6))
          .lineLimit(1)
      }
    }
    .padding(.horizontal, 18)
    .padding(.vertical, 14)
    .accessibilityElement(children: .combine)
  }
}

// Apple Watch (Smart Stack, ab iOS 18 / watchOS 11): Titel / grosse Zahl / Zeit · Tempo / Taste.
// Die Taste ist die Hauptaktion für Doppeltippen (Daumen + Zeigefinger, Series 9 / Ultra 2+).
// Sie gibt nur einen festen Befehl ans iPhone (Gegenstand, Pause, Weiter), nie «Beenden».
// Sperrbildschirm und Dynamic Island auf dem iPhone bleiben ohne Knopf (Entscheid #466).
@available(iOS 18.0, *)
private struct SessionWatchView: View {
  let attributes: AnyvoSessionActivityAttributes
  let state: AnyvoSessionActivityAttributes.ContentState

  var body: some View {
    VStack(alignment: .leading, spacing: 3) {
      HStack(spacing: 4) {
        Image(systemName: state.paused ? "pause.fill" : SessionStyle.symbol(attributes.kind))
          .foregroundStyle(SessionStyle.mint)
          .accessibilityHidden(true)
        Text(state.paused ? state.pausedLabel : state.title)
          .font(.caption2.weight(.semibold))
          .foregroundStyle(.white.opacity(0.75))
          .lineLimit(1)
      }
      HStack(alignment: .lastTextBaseline, spacing: 6) {
        HStack(alignment: .lastTextBaseline, spacing: 2) {
          Text(state.value)
            .font(.system(.title3, design: .rounded).weight(.heavy))
            .monospacedDigit()
          Text(state.unit)
            .font(.caption2.weight(.semibold))
            .foregroundStyle(.white.opacity(0.6))
        }
        .lineLimit(1)
        .minimumScaleFactor(0.6)
        Spacer(minLength: 4)
        SessionClock(state: state)
          .font(.system(.caption, design: .rounded).weight(.bold))
          .multilineTextAlignment(.trailing)
          .frame(maxWidth: 70, alignment: .trailing)
          .lineLimit(1)
      }
      .foregroundStyle(.white)
      if let action = state.watchAction, let label = state.watchActionLabel {
        Button(intent: AnyvoWatchActionIntent(action: action, sessionKey: attributes.sessionKey)) {
          Label(label, systemImage: SessionStyle.watchSymbol(action))
            .font(.caption.weight(.bold))
            .lineLimit(1)
            .frame(maxWidth: .infinity)
        }
        .tint(action == "item" ? SessionStyle.mint : Color.white.opacity(0.25))
        .handGestureShortcut(.primaryAction)
      } else if !state.side.isEmpty {
        Text(state.side)
          .font(.caption2)
          .foregroundStyle(.white.opacity(0.6))
          .lineLimit(1)
      }
    }
  }
}

/// iOS 18+: Uhr bekommt die eigene Ansicht, alles andere die bisherige Sperrbildschirm-Ansicht.
@available(iOS 18.0, *)
private struct SessionFamilyView: View {
  @Environment(\.activityFamily) private var family
  let attributes: AnyvoSessionActivityAttributes
  let state: AnyvoSessionActivityAttributes.ContentState

  var body: some View {
    switch family {
    case .small:
      SessionWatchView(attributes: attributes, state: state)
    default:
      SessionLockScreenView(attributes: attributes, state: state)
    }
  }
}

@available(iOS 16.2, *)
private struct SessionContentView: View {
  let attributes: AnyvoSessionActivityAttributes
  let state: AnyvoSessionActivityAttributes.ContentState

  var body: some View {
    if #available(iOS 18.0, *) {
      SessionFamilyView(attributes: attributes, state: state)
    } else {
      SessionLockScreenView(attributes: attributes, state: state)
    }
  }
}

@available(iOS 16.2, *)
private extension WidgetConfiguration {
  /// Uhr-Ansicht im Smart Stack der Apple Watch melden (ab iOS 18, sonst unverändert).
  func anyvoWatchFamilies() -> some WidgetConfiguration {
    if #available(iOS 18.0, *) {
      return self.supplementalActivityFamilies([.small])
    } else {
      return self
    }
  }
}

@available(iOS 16.2, *)
struct AnyvoSessionActivityWidget: Widget {
  var body: some WidgetConfiguration {
    ActivityConfiguration(for: AnyvoSessionActivityAttributes.self) { context in
      SessionContentView(attributes: context.attributes, state: context.state)
        .activityBackgroundTint(SessionStyle.background)
        .activitySystemActionForegroundColor(SessionStyle.mint)
        .widgetURL(context.attributes.url)
    } dynamicIsland: { context in
      let attributes = context.attributes
      let state = context.state
      return DynamicIsland {
        DynamicIslandExpandedRegion(.leading) {
          VStack(alignment: .leading, spacing: 2) {
            HStack(spacing: 4) {
              Circle().fill(state.paused ? Color.white.opacity(0.5) : SessionStyle.mint).frame(width: 6, height: 6)
              Text(state.title).font(.caption.weight(.semibold)).foregroundStyle(SessionStyle.mint).lineLimit(1)
            }
            HStack(alignment: .lastTextBaseline, spacing: 3) {
              Text(state.value).font(.system(.title, design: .rounded).weight(.heavy)).monospacedDigit()
              Text(state.unit).font(.caption.weight(.semibold)).foregroundStyle(.secondary)
            }
            .lineLimit(1)
            .minimumScaleFactor(0.6)
          }
          .padding(.leading, 4)
          .accessibilityElement(children: .combine)
        }
        DynamicIslandExpandedRegion(.trailing) {
          VStack(alignment: .trailing, spacing: 2) {
            SessionClock(state: state)
              .font(.system(.title3, design: .rounded).weight(.bold))
              .multilineTextAlignment(.trailing)
              .frame(maxWidth: 96, alignment: .trailing)
              .lineLimit(1)
              .dynamicTypeSize(...DynamicTypeSize.xxLarge)
            Text(state.paused ? state.pausedLabel : state.side)
              .font(.caption)
              .foregroundStyle(.secondary)
              .lineLimit(1)
          }
          .padding(.trailing, 4)
          .accessibilityElement(children: .combine)
        }
        DynamicIslandExpandedRegion(.bottom) {
          if state.progress >= 0 {
            SessionProgressBar(progress: state.progress, points: state.points, height: 5)
              .padding(.horizontal, 4)
          } else if !state.detail.isEmpty {
            Text(state.detail).font(.caption).foregroundStyle(.secondary).lineLimit(1)
          }
        }
      } compactLeading: {
        HStack(spacing: 3) {
          Image(systemName: state.paused ? "pause.fill" : SessionStyle.symbol(attributes.kind))
          Text(state.chip)
            .font(.system(size: SessionStyle.compactFontSize, weight: .semibold))
            .monospacedDigit()
            .lineLimit(1)
            .minimumScaleFactor(0.7)
        }
        .foregroundStyle(SessionStyle.mint)
        .frame(maxWidth: SessionStyle.compactChipWidth, alignment: .leading)
        .accessibilityElement(children: .combine)
        .accessibilityLabel(Text(state.title + ", " + state.chip))
      } compactTrailing: {
        SessionClock(state: state)
          .font(.system(size: SessionStyle.compactFontSize, weight: .semibold))
          .foregroundStyle(SessionStyle.mint)
          .multilineTextAlignment(.trailing)
          .frame(width: SessionStyle.compactTimerWidth, alignment: .trailing)
          .lineLimit(1)
      } minimal: {
        Image(systemName: state.paused ? "pause.fill" : SessionStyle.symbol(attributes.kind))
          .foregroundStyle(SessionStyle.mint)
          .accessibilityLabel(Text(state.title))
      }
      .widgetURL(attributes.url)
      .keylineTint(SessionStyle.mint)
    }
    .anyvoWatchFamilies()
  }
}
