// anyvo-head-gestures — öffentliche API.
//
// Kopfbewegung von Ohrhörern (iOS: AirPods/Beats über CMHeadphoneMotionManager,
// Android 13+: Kopf-Sensor kompatibler Ohrhörer). Wird nur während einer offenen
// Rückfrage gelesen (features/voice/hooks/useHeadGestureAnswer.ts). Ohne natives
// Modul im Build liefern alle Funktionen «nicht verfügbar» — nichts wirft.

import type { EventSubscription } from 'expo';
import Native from './src/AnyvoHeadGesturesModule';
import type { HeadAuthorizationStatus, HeadMotionSample, HeadphoneConnectionEvent } from './src/AnyvoHeadGestures.types';

export type { HeadAuthorizationStatus, HeadMotionSample, HeadphoneConnectionEvent } from './src/AnyvoHeadGestures.types';

const NOOP_SUB: EventSubscription = { remove: () => {} };

/** Steckt das Modul im Build UND kann das Gerät grundsätzlich Kopfbewegung liefern? */
export function isHeadGesturesSupported(): boolean {
  if (!Native) return false;
  try { return Native.isAvailable(); } catch { return false; }
}

export function getHeadAuthorizationStatus(): HeadAuthorizationStatus {
  if (!Native) return 'denied';
  try { return Native.getAuthorizationStatus(); } catch { return 'denied'; }
}

/** true/false, wenn bekannt; null = unbekannt (z. B. iOS vor 17, noch keine Meldung). */
export function getHeadphonesConnected(): boolean | null {
  if (!Native) return null;
  try { return Native.getConnected(); } catch { return null; }
}

export function watchHeadphoneConnection(on: boolean): void {
  if (!Native) return;
  try { Native.watchConnection(on); } catch { /* best-effort */ }
}

export async function requestHeadAccess(): Promise<HeadAuthorizationStatus> {
  if (!Native) return 'denied';
  try { return await Native.requestAccess(); } catch { return getHeadAuthorizationStatus(); }
}

export async function startHeadMotion(): Promise<boolean> {
  if (!Native) return false;
  try { return await Native.start(); } catch { return false; }
}

export async function stopHeadMotion(): Promise<void> {
  if (!Native) return;
  try { await Native.stop(); } catch { /* best-effort */ }
}

export function addHeadMotionListener(cb: (s: HeadMotionSample) => void): EventSubscription {
  return Native ? Native.addListener('onHeadMotion', cb) : NOOP_SUB;
}

export function addHeadphoneConnectionListener(cb: (e: HeadphoneConnectionEvent) => void): EventSubscription {
  return Native ? Native.addListener('onHeadphoneConnection', cb) : NOOP_SUB;
}
