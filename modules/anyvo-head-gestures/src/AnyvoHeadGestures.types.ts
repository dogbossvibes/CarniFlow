// anyvo-head-gestures — Typen.
//
// Winkel in Radiant, relativ zur Kopfhaltung beim Start (geradeaus = 0).
export interface HeadMotionSample {
  t:     number;   // ms (Unix)
  pitch: number;   // Nicken (rauf/runter)
  yaw:   number;   // Kopf drehen (links/rechts)
  roll:  number;   // Kopf zur Schulter neigen
}

export type HeadAuthorizationStatus = 'authorized' | 'denied' | 'restricted' | 'notDetermined';

export interface HeadphoneConnectionEvent {
  connected: boolean;
}

export type AnyvoHeadGesturesModuleEvents = {
  onHeadMotion:          (sample: HeadMotionSample) => void;
  onHeadphoneConnection: (event: HeadphoneConnectionEvent) => void;
};
