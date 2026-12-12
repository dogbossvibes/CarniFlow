import { NativeModule, requireOptionalNativeModule } from 'expo';
import type { AnyvoHeadGesturesModuleEvents, HeadAuthorizationStatus } from './AnyvoHeadGestures.types';

declare class AnyvoHeadGesturesModule extends NativeModule<AnyvoHeadGesturesModuleEvents> {
  isAvailable(): boolean;
  getAuthorizationStatus(): HeadAuthorizationStatus;
  getConnected(): boolean | null;
  watchConnection(on: boolean): void;
  requestAccess(): Promise<HeadAuthorizationStatus>;
  start(): Promise<boolean>;
  stop(): Promise<void>;
}

// `null`, wenn das native Modul nicht im Build steckt (alle Builds bis und mit
// iOS 62 / Android 55, Expo Go, Web, Jest). Dann zeigt ANYVO keine Kopfgesten.
export default requireOptionalNativeModule<AnyvoHeadGesturesModule>('AnyvoHeadGestures');
