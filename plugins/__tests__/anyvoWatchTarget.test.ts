/**
 * ANYVO-Uhr-App (Apple Watch Paket B): Vertrag zwischen Uhr-Target (targets/watch),
 * iPhone-Brücke (modules/anyvo-watch-bridge) und Uhr-Taste der Live-Aktivität (#680).
 * Swift wird in der Cloud nicht kompiliert; diese Tests prüfen nur Konfiguration, Befehle
 * und Texte. Der erste echte Beleg ist ein Dev-Build auf dem Mac.
 */
import { readdirSync, readFileSync } from 'fs';
import { COMMANDS_FOR_TESTS } from '@/modules/anyvo-watch-bridge';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const targetConfig = require('../../targets/watch/expo-target.config.js');
const appJson = JSON.parse(readFileSync('app.json', 'utf8'));
const dir = 'targets/watch';
const swiftFiles = readdirSync(dir).filter(f => f.endsWith('.swift'));
const swift = swiftFiles.map(f => readFileSync(`${dir}/${f}`, 'utf8')).join('\n');
const code = (s: string) => s.split('\n').map(l => l.replace(/\/\/.*$/, '')).join('\n');
const catalog = (p: string) => JSON.parse(readFileSync(p, 'utf8')).strings as
  Record<string, { localizations: Record<string, { stringUnit: { value: string } }> }>;
const swiftSet = (src: string, name: string) => {
  const m = src.match(new RegExp(`${name}: Set<String> = \\[([^\\]]*)\\]`));
  return m ? [...m[1].matchAll(/"([^"]+)"/g)].map(x => x[1]).sort() : null;
};

describe('Uhr-Target', () => {
  it('ist eine watchOS-App ab watchOS 11 mit eigener Kennung unter der App', () => {
    const c = targetConfig(appJson.expo);
    expect(c.type).toBe('watch');
    expect(c.bundleIdentifier).toBe('.watch');
    expect(Number(c.deploymentTarget)).toBeGreaterThanOrEqual(11);
    expect(c.frameworks).toEqual(expect.arrayContaining(['WatchConnectivity', 'AppIntents']));
    expect(appJson.expo.plugins).toContain('@bacons/apple-targets');
  });

  it('Info.plist: Begleit-App nötig, KEINE eigene Version (muss der iPhone-App entsprechen)', () => {
    const plist = readFileSync(`${dir}/Info.plist`, 'utf8');
    expect(plist).toMatch(/<key>WKApplication<\/key>\s*<true\/>/);
    expect(plist).toMatch(/<key>WKRunsIndependentlyOfCompanionApp<\/key>\s*<false\/>/);
    expect(plist).not.toContain('CFBundleShortVersionString');
    expect(plist).not.toContain('CFBundleVersion');
  });

  it('keine Gesundheits-, Orts- oder Netzwerkzugriffe in Paket B', () => {
    const c = code(swift);
    for (const forbidden of ['HealthKit', 'CoreLocation', 'URLSession', 'HKWorkoutSession', 'UserDefaults(suiteName']) {
      expect(c).not.toContain(forbidden);
    }
  });
});

describe('Befehle Uhr → iPhone (nie Beenden, nie Start)', () => {
  const expected = [...COMMANDS_FOR_TESTS].sort();

  it('gleiche feste Liste in Uhr, iPhone-Brücke, Live-Aktivitäts-Intent und JS', () => {
    expect(swiftSet(readFileSync(`${dir}/WatchState.swift`, 'utf8'), 'allowed')).toEqual(expected);
    expect(swiftSet(readFileSync('modules/anyvo-watch-bridge/ios/AnyvoWatchBridgeModule.swift', 'utf8'), 'allowed')).toEqual(expected);
    expect(swiftSet(readFileSync('plugins/ios/shared/AnyvoWatchActionIntent.swift', 'utf8'), 'allowed')).toEqual(expected);
    for (const bad of ['end', 'stop', 'finish', 'start', 'save', 'discard']) expect(expected).not.toContain(bad);
  });

  it('Siri-Befehle der Uhr senden nur erlaubte Befehle', () => {
    const runs = [...code(swift).matchAll(/WatchIntentRunner\.run\("([^"]+)"\)/g)].map(m => m[1]);
    expect(runs.sort()).toEqual(['item', 'pauseToggle', 'pee', 'poo']);
    for (const r of runs) expect(expected).toContain(r);
    expect(code(swift)).toContain('openAppWhenRun: Bool = false');
  });

  it('Hauptaktion per Doppeltippen nur auf der ersten Taste', () => {
    expect(code(swift).match(/handGestureShortcut\(\.primaryAction\)/g)).toHaveLength(1);
  });
});

describe('Texte DE/EN/FR/IT', () => {
  const langs = ['de', 'en', 'fr', 'it'];
  const strings = catalog(`${dir}/Localizable.xcstrings`);
  const shortcuts = catalog(`${dir}/AppShortcuts.xcstrings`);

  it('jeder Schlüssel aus dem Swift-Code ist in allen Sprachen übersetzt', () => {
    const used = new Set([...code(swift).matchAll(/"(watch\.[a-zA-Z.]+)"/g)].map(m => m[1]));
    expect(used.size).toBeGreaterThan(15);
    for (const k of used) {
      expect(strings[k]).toBeDefined();
      for (const l of langs) expect(strings[k].localizations[l]?.stringUnit.value).toBeTruthy();
    }
  });

  it('jede Siri-Phrase existiert im Katalog und nennt in jeder Sprache den App-Namen', () => {
    const phrases = [...code(swift).matchAll(/"([^"]*\\\(\.applicationName\)[^"]*)"/g)]
      .map(m => m[1].replace('\\(.applicationName)', '${applicationName}'));
    expect(phrases.length).toBe(6);
    for (const p of phrases) {
      expect(shortcuts[p]).toBeDefined();
      for (const l of langs) expect(shortcuts[p].localizations[l].stringUnit.value).toContain('${applicationName}');
    }
  });
});
