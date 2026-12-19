import ActivityKit
import ExpoModulesCore
import Foundation

struct SessionActivityStartInput: Record {
  @Field var kind: String = ""
  @Field var sessionKey: String = ""
  @Field var deepLinkUrl: String = ""
  @Field var channelName: String = ""
}

struct SessionActivityContentInput: Record {
  @Field var title: String = ""
  @Field var value: String = ""
  @Field var unit: String = ""
  @Field var side: String = ""
  @Field var detail: String = ""
  @Field var chip: String = ""
  @Field var elapsedS: Double = 0
  @Field var elapsedText: String = ""
  @Field var paused: Bool = false
  @Field var pausedLabel: String = ""
  @Field var progress: Double = -1
  @Field var progressStart: String = ""
  @Field var progressEnd: String = ""
  @Field var points: [Double] = []
  /// Uhr-Taste (nur Smart Stack der Apple Watch): "" = keine.
  @Field var watchAction: String = ""
  @Field var watchActionLabel: String = ""
}

@available(iOS 16.1, *)
extension SessionActivityContentInput {
  func state(now: Date = Date()) -> AnyvoSessionActivityAttributes.ContentState {
    AnyvoSessionActivityAttributes.ContentState(
      title: title, value: value, unit: unit, side: side, detail: detail, chip: chip,
      timerStart: paused ? nil : now.addingTimeInterval(-max(0, elapsedS)),
      elapsedText: elapsedText, paused: paused, pausedLabel: pausedLabel,
      progress: progress, progressStart: progressStart, progressEnd: progressEnd,
      points: Array(points.prefix(20)),
      watchAction: AnyvoWatchActionNames.allowed.contains(watchAction) && !watchActionLabel.isEmpty ? watchAction : nil,
      watchActionLabel: watchActionLabel.isEmpty ? nil : String(watchActionLabel.prefix(24))
    )
  }
}

/// Gleiche Namen wie in plugins/ios/shared/AnyvoWatchActionIntent.swift (anderes Target, deshalb doppelt).
enum AnyvoWatchActionNames {
  static let notification = Notification.Name("anyvo.watchAction")
  static let allowed: Set<String> = ["item", "pause", "resume", "pauseToggle", "pee", "poo"]
}

// Dünne Expo-Brücke. Wird nur bei Start, gedrosselten Updates (≥ 5 s) und Ende aufgerufen.
// Dazu ein Ereignis zurück an die App: Doppeltippen/Taste auf der Apple Watch (onWatchAction).
public class AnyvoSessionActivityModule: Module {
  private var watchObserver: NSObjectProtocol?

  public func definition() -> ModuleDefinition {
    Name("AnyvoSessionActivity")

    Events("onWatchAction")

    // Der Intent der Uhr-Taste läuft im App-Prozess und meldet sich per NotificationCenter.
    // Nur feste Befehle und die Kennung der Aufnahme werden weitergegeben, nie Ortsdaten.
    OnStartObserving {
      guard self.watchObserver == nil else { return }
      self.watchObserver = NotificationCenter.default.addObserver(
        forName: AnyvoWatchActionNames.notification, object: nil, queue: .main
      ) { [weak self] note in
        guard let action = note.userInfo?["action"] as? String,
              AnyvoWatchActionNames.allowed.contains(action) else { return }
        let sessionKey = note.userInfo?["sessionKey"] as? String ?? ""
        self?.sendEvent("onWatchAction", ["action": action, "sessionKey": sessionKey])
      }
    }

    OnStopObserving {
      if let observer = self.watchObserver { NotificationCenter.default.removeObserver(observer) }
      self.watchObserver = nil
    }

    Function("isSupported") { () -> Bool in
      guard #available(iOS 16.2, *) else { return false }
      return ActivityAuthorizationInfo().areActivitiesEnabled
    }

    /// Steht die Kamera-Begründung im Info.plist dieses Builds? Ohne sie stürzt iOS beim Öffnen der Kamera ab.
    Function("hasCameraUsage") { () -> Bool in
      let text = Bundle.main.object(forInfoDictionaryKey: "NSCameraUsageDescription") as? String
      return !(text ?? "").isEmpty
    }

    Function("start") { (input: SessionActivityStartInput, content: SessionActivityContentInput) -> String? in
      guard #available(iOS 16.2, *) else { return nil }
      guard ActivityAuthorizationInfo().areActivitiesEnabled else { return nil }
      guard ["lauf", "legen", "suche"].contains(input.kind), !input.sessionKey.isEmpty else { return nil }
      let attributes = AnyvoSessionActivityAttributes(
        kind: input.kind, sessionKey: input.sessionKey, deepLinkUrl: input.deepLinkUrl
      )
      return try? SessionActivityController.start(attributes, state: content.state())
    }

    AsyncFunction("update") { (id: String, content: SessionActivityContentInput) async -> Bool in
      guard #available(iOS 16.2, *) else { return false }
      return await SessionActivityController.update(id: id, state: content.state())
    }

    AsyncFunction("end") { (id: String) async -> Bool in
      guard #available(iOS 16.2, *) else { return false }
      return await SessionActivityController.end(id: id)
    }
  }
}

@available(iOS 16.2, *)
enum SessionActivityController {
  static func isLive(_ state: ActivityState) -> Bool { state == .active || state == .stale }

  /// Idempotent je sessionKey. Verwaiste Anzeigen derselben Art (z. B. nach einem Absturz)
  /// werden beendet, damit nie zwei Läufe/Fährten gleichzeitig angezeigt werden.
  static func start(_ attributes: AnyvoSessionActivityAttributes,
                    state: AnyvoSessionActivityAttributes.ContentState) throws -> String {
    var existingId: String?
    for activity in Activity<AnyvoSessionActivityAttributes>.activities
    where isLive(activity.activityState) && activity.attributes.kind == attributes.kind {
      if activity.attributes.sessionKey == attributes.sessionKey {
        existingId = activity.id
      } else {
        Task { await activity.end(nil, dismissalPolicy: .immediate) }
      }
    }
    if let id = existingId { return id }
    let activity = try Activity.request(
      attributes: attributes,
      content: ActivityContent(state: state, staleDate: nil),
      pushType: nil
    )
    return activity.id
  }

  static func update(id: String, state: AnyvoSessionActivityAttributes.ContentState) async -> Bool {
    guard let activity = Activity<AnyvoSessionActivityAttributes>.activities.first(where: { $0.id == id }),
          isLive(activity.activityState)
    else { return false }
    await activity.update(ActivityContent(state: state, staleDate: nil))
    return true
  }

  static func end(id: String) async -> Bool {
    guard let activity = Activity<AnyvoSessionActivityAttributes>.activities.first(where: { $0.id == id })
    else { return false }
    await activity.end(nil, dismissalPolicy: .immediate)
    return true
  }
}
