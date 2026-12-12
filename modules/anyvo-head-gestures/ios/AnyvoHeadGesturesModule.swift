import ExpoModulesCore
import CoreMotion

// ANYVO Kopfgesten — iOS (AirPods über CMHeadphoneMotionManager).
//
// Liest die Kopfbewegung kompatibler AirPods/Beats NUR, solange JS es verlangt:
// in der App nur während einer offenen «… beenden?»-Rückfrage (max. 5 s).
// An JS gehen nur drei Winkel (Nicken/Drehen/Neigen) relativ zur Kopfhaltung beim
// Start, gedrosselt auf ~20 Hz. Nichts wird gespeichert oder gesendet; die
// Gesten-Erkennung selbst läuft in JS (features/voice/services/headGestureDetector.ts).
//
// Erlaubnis: «Bewegung & Fitness» (NSMotionUsageDescription, steht schon in app.json).
// Fehlt der Schlüssel, stürzt iOS beim Start ab — darum NIE ohne ihn bauen.
public class AnyvoHeadGesturesModule: Module {
  private let manager = CMHeadphoneMotionManager()
  private let queue: OperationQueue = {
    let q = OperationQueue()
    q.name = "anyvo.headGestures"
    q.maxConcurrentOperationCount = 1
    return q
  }()
  private lazy var connectionDelegate = HeadphoneConnectionDelegate { [weak self] connected in
    self?.connected = connected
    self?.sendEvent("onHeadphoneConnection", ["connected": connected])
  }

  private var reference: CMAttitude?
  private var lastEmitMs: Double = 0
  private var connected: Bool? = nil     // nil = unbekannt (vor iOS 17 oder noch keine Meldung)
  private var streaming = false

  private static let minEmitIntervalMs: Double = 45

  public func definition() -> ModuleDefinition {
    Name("AnyvoHeadGestures")

    Events("onHeadMotion", "onHeadphoneConnection")

    OnCreate {
      self.manager.delegate = self.connectionDelegate
    }

    // Kann dieses iPhone überhaupt Kopfhörer-Bewegung liefern? (Sagt nichts darüber,
    // ob gerade passende AirPods verbunden sind.)
    Function("isAvailable") { () -> Bool in
      return self.manager.isDeviceMotionAvailable
    }

    Function("getAuthorizationStatus") { () -> String in
      return Self.statusString(CMHeadphoneMotionManager.authorizationStatus())
    }

    // true/false, sobald iOS es gemeldet hat; null = unbekannt.
    Function("getConnected") { () -> Bool? in
      return self.connected
    }

    // Verbindungsmeldungen (AirPods ein/aus) ab iOS 17 auch ohne laufende Bewegungsdaten.
    Function("watchConnection") { (on: Bool) in
      if #available(iOS 17.0, *) {
        if on, !self.manager.isConnectionStatusActive {
          self.manager.startConnectionStatusUpdates()
        } else if !on, self.manager.isConnectionStatusActive {
          self.manager.stopConnectionStatusUpdates()
        }
      }
    }

    // Löst (falls noch offen) die iOS-Erlaubnisfrage aus: startet kurz die Bewegungsdaten
    // und stoppt beim ersten Wert oder nach 3 s wieder. Gibt den Status zurück.
    AsyncFunction("requestAccess") { (promise: Promise) in
      let status = CMHeadphoneMotionManager.authorizationStatus()
      guard status == .notDetermined, self.manager.isDeviceMotionAvailable, !self.streaming else {
        promise.resolve(Self.statusString(status))
        return
      }
      var done = false
      let finish = {
        if done { return }
        done = true
        if !self.streaming { self.manager.stopDeviceMotionUpdates() }
        promise.resolve(Self.statusString(CMHeadphoneMotionManager.authorizationStatus()))
      }
      self.manager.startDeviceMotionUpdates(to: self.queue) { _, _ in
        self.queue.addOperation { finish() }
      }
      DispatchQueue.main.asyncAfter(deadline: .now() + 3) {
        self.queue.addOperation { finish() }
      }
    }

    // Startet die Kopfbewegung. Nur aufrufen, wenn die Erlaubnis schon erteilt ist
    // (JS prüft das), damit mitten in einer Rückfrage kein iOS-Dialog erscheint.
    AsyncFunction("start") { () -> Bool in
      guard self.manager.isDeviceMotionAvailable,
            CMHeadphoneMotionManager.authorizationStatus() == .authorized else { return false }
      if self.streaming { return true }
      self.streaming = true
      self.reference = nil
      self.lastEmitMs = 0
      self.manager.startDeviceMotionUpdates(to: self.queue) { [weak self] motion, _ in
        guard let self = self, self.streaming, let motion = motion else { return }
        if self.connected != true {
          self.connected = true
          self.sendEvent("onHeadphoneConnection", ["connected": true])
        }
        let now = Date().timeIntervalSince1970 * 1000
        if now - self.lastEmitMs < Self.minEmitIntervalMs { return }
        self.lastEmitMs = now
        // Winkel relativ zur Kopfhaltung beim Start: «gerade aus» = 0.
        guard let ref = self.reference else {
          self.reference = motion.attitude.copy() as? CMAttitude
          self.sendEvent("onHeadMotion", ["t": now, "pitch": 0.0, "yaw": 0.0, "roll": 0.0])
          return
        }
        guard let attitude = motion.attitude.copy() as? CMAttitude else { return }
        attitude.multiply(byInverseOf: ref)
        self.sendEvent("onHeadMotion", [
          "t": now,
          "pitch": attitude.pitch,   // Nicken (rauf/runter), Radiant
          "yaw": attitude.yaw,       // Kopf drehen (links/rechts), Radiant
          "roll": attitude.roll,     // Kopf neigen, Radiant
        ])
      }
      return true
    }

    AsyncFunction("stop") {
      self.stopStreaming()
    }

    OnDestroy {
      self.stopStreaming()
      if #available(iOS 17.0, *), self.manager.isConnectionStatusActive {
        self.manager.stopConnectionStatusUpdates()
      }
    }
  }

  private func stopStreaming() {
    guard streaming else { return }
    streaming = false
    reference = nil
    manager.stopDeviceMotionUpdates()
  }

  private static func statusString(_ s: CMAuthorizationStatus) -> String {
    switch s {
    case .authorized: return "authorized"
    case .denied: return "denied"
    case .restricted: return "restricted"
    case .notDetermined: return "notDetermined"
    @unknown default: return "notDetermined"
    }
  }
}

// AirPods ein-/ausgesteckt. Eigene NSObject-Klasse, weil das Expo-Module selbst
// kein NSObject ist.
final class HeadphoneConnectionDelegate: NSObject, CMHeadphoneMotionManagerDelegate {
  private let onChange: (Bool) -> Void
  init(onChange: @escaping (Bool) -> Void) { self.onChange = onChange }
  func headphoneMotionManagerDidConnect(_ manager: CMHeadphoneMotionManager) { onChange(true) }
  func headphoneMotionManagerDidDisconnect(_ manager: CMHeadphoneMotionManager) { onChange(false) }
}
