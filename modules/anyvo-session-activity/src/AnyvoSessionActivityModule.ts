import { NativeModule, requireOptionalNativeModule } from 'expo';
import type { SessionActivityContent, SessionActivityStartInput } from './AnyvoSessionActivity.types';

declare class AnyvoSessionActivityModule extends NativeModule {
  isSupported(): boolean;
  hasCameraUsage(): boolean;
  start(input: SessionActivityStartInput, content: SessionActivityContent): string | null;
  update(id: string, content: SessionActivityContent): Promise<boolean>;
  end(id: string): Promise<boolean>;
}

// `null`, wenn das native Modul nicht im Build steckt (iOS 60, Android 53/54, Expo Go):
// der Wrapper fällt dann sicher auf die bisherige Anzeige zurück.
export default requireOptionalNativeModule<AnyvoSessionActivityModule>('AnyvoSessionActivity');
