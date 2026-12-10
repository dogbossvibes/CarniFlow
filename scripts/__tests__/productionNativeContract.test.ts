/** Native-Vertrag für den nächsten nativen iOS-Build 62 / Android 55 (main = Linie 1.0.9).
 * Die Werte in ios-build62-contract.json sind GEPLANT (Entscheid 2026-12-10) und werden nach dem
 * Build durch die Werte aus den EAS-Build-Daten ersetzt. Build 62 behält Version und Runtime von
 * Build 61 (gleiche JS-Linie) und bringt zusätzlich das native URL-Schema für den Google-Login. main ist damit KEINE OTA-Quelle mehr für
 * iOS 60 / Android 53/54 (Runtime 1.0.8-sdk58-*): deren OTAs kommen aus Release-Branches auf
 * ihrem Production-Stand, die ihre eigene app.json behalten.
 * Die Build-57- und Build-60-Werte bleiben als Fixtures für die eigenen Release-Linien erhalten.
 * Die globale Version ist kein Ersatz für plattformspezifische Expo-Werte.
 * Historische Build-49-Erwartungen gehören nicht zum aktuellen Release-Vertrag.
 */
import { readFileSync } from 'fs';
import { getAppVersion, getRuntimeVersionAsync } from '@expo/config-plugins/build/utils/Updates';
import { getBuildNumber, getVersion } from '@expo/config-plugins/build/ios/Version';

const app = JSON.parse(readFileSync('app.json', 'utf8')).expo;
const eas = JSON.parse(readFileSync('eas.json', 'utf8'));
const binary = JSON.parse(readFileSync('scripts/__tests__/fixtures/ios-build62-contract.json', 'utf8'));
const build61 = JSON.parse(readFileSync('scripts/__tests__/fixtures/ios-build61-contract.json', 'utf8'));
const build60 = JSON.parse(readFileSync('scripts/__tests__/fixtures/ios-build60-contract.json', 'utf8'));

describe('Production-Native-Vertrag', () => {
  it('aufgelöste iOS-Version, Runtime und Build passen zum geplanten Build 62', async () => {
    expect(getVersion(app)).toBe(binary.version);
    expect(getAppVersion(app, 'ios')).toBe(binary.version);
    expect(await getRuntimeVersionAsync(process.cwd(), app, 'ios')).toBe(binary.runtimeVersion);
    expect(getBuildNumber(app)).toBe(binary.buildNumber);
    // Linie 1.0.9: eigene Runtime gegenüber Build 60 (Kunden), gleiche Runtime wie Build 61
    // (OTAs auf 1.0.9 erreichen beide), Build-Nummer höher als alle vergebenen.
    expect(binary.runtimeVersion).not.toBe(build60.runtimeVersion);
    expect(binary.runtimeVersion).toBe(build61.runtimeVersion);
    expect(binary.version).toBe(build61.version);
    expect(Number(binary.buildNumber)).toBeGreaterThan(Number(build61.buildNumber));
    expect(Number(build61.buildNumber)).toBeGreaterThan(Number(build60.buildNumber));
    expect(app.ios.bundleIdentifier).toBe(binary.bundleIdentifier);
    expect(eas.cli.appVersionSource).toBe('local');
    expect(eas.build.production.autoIncrement).toBe(false);
  });
  it('Android: eigene SDK-58-Runtime, versionCode über allen vergebenen Play-Builds', async () => {
    // Play: 53 in Produktion, 54 vergeben. Android darf nie die iOS-Runtime oder die
    // appVersion-Policy erben und braucht mit neuen nativen Modulen eine eigene neue Runtime.
    expect(await getRuntimeVersionAsync(process.cwd(), app, 'android')).toBe('1.0.9-sdk58-android-v1');
    expect(await getRuntimeVersionAsync(process.cwd(), app, 'android')).not.toBe(binary.runtimeVersion);
    expect(app.android.versionCode).toBeGreaterThanOrEqual(55);
    expect(app.android.package).toBe('com.anyvo.app');
    expect(eas.build.production.android.buildType).toBe('app-bundle');
  });
  it('Production-Identität: com.anyvo.app, Schema anyvo, Channel/Environment production', () => {
    expect(app.ios.bundleIdentifier).toBe('com.anyvo.app');
    expect(app.scheme).toBe('anyvo');
    expect(eas.build.production.channel).toBe('production');
    expect(eas.build.production.environment).toBe('production');
    expect(eas.build.production.env.EXPO_PUBLIC_BACKEND_ENV).toBe('production');
  });
  it('keine Internal-Werte im Production-Stand', () => {
    const all = readFileSync('app.json', 'utf8') + readFileSync('eas.json', 'utf8');
    expect(all).not.toMatch(/anyvo-internal|com\.anyvo\.app\.internal|"channel": "internal"|"ios-internal"|APP_VARIANT/);
  });
});
