import { NativeModule, requireOptionalNativeModule } from 'expo';

declare class AnyvoWatchBridgeModule extends NativeModule {
  isWatchAppInstalled(): boolean;
  setState(json: string): void;
}

// `null` ohne natives Modul (ältere Builds, Android, Expo Go): alle Aufrufe sind dann No-ops.
export default requireOptionalNativeModule<AnyvoWatchBridgeModule>('AnyvoWatchBridge');
