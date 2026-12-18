// Continuation-Flow in allen App-Sprachen: Liegezeit-Dialoge, endgültiger Abbruch, „Fährte wieder
// öffnen", „Fährte fortsetzen" — keine rohen Keys, keine deutschen Texte in EN/FR/IT.
import React from 'react';
import { Alert } from 'react-native';
import TestRenderer, { act } from 'react-test-renderer';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
jest.mock('expo-keep-awake', () => ({ useKeepAwake: () => {}, activateKeepAwakeAsync: async () => {}, deactivateKeepAwake: async () => {} }));
jest.mock('react-native-safe-area-context', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { View } = require('react-native');
  return { SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) };
});
let mockPreventCallback: ((opts: { data: { action: unknown }; repeat: () => void }) => void) | null = null;
const mockRepeat = jest.fn();
jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ id: 'sess-A', dogId: 'dog-A' }),
  useRouter: () => ({ replace: jest.fn(), push: jest.fn(), back: jest.fn(), canGoBack: () => true }),
  usePreventRemove: (_condition: boolean, cb: (opts: { data: { action: unknown }; repeat: () => void }) => void) => { mockPreventCallback = cb; return () => {}; },
  useNavigation: () => ({ addListener: () => () => {}, dispatch: jest.fn() }),
}));
jest.mock('@/features/tracking/native/liegezeitNotification', () => ({
  startLiegezeitNotification: jest.fn(async () => undefined), updateLiegezeitNotification: jest.fn(async () => undefined), endLiegezeitNotification: jest.fn(async () => undefined),
}));
jest.mock('@/features/tracking/services/trackService', () => ({ setTrackLyingTime: jest.fn(), getTrackSessionDogName: jest.fn(async () => ({ data: null })) }));
const mockEvaluate = jest.fn();
jest.mock('@/features/tracking/services/trackRecoveryService', () => ({
  recordTrackCancelled: jest.fn(async () => true),
  evaluateTrackRecovery: (...a: unknown[]) => mockEvaluate(...a),
  applyTrackRecovery: jest.fn(), completeTrackWithoutApp: jest.fn(), discardSearchAttempt: jest.fn(), reopenCancelledTrack: jest.fn(),
}));
jest.mock('@/features/training/repositories/localTrainingRepository', () => ({
  getLocalTrainingSessionById: async () => ({ local_id: 'sess-A', dog_id: 'dog-A' }),
}));
jest.mock('@/features/tracking/utils/qaDiagnosticsMode', () => ({ isQaDiagnosticsEnabled: () => false }));

/* eslint-disable import/first -- Mocks müssen vor den Imports registriert sein */
import fs from 'fs';
import LiegenScreen from '@/app/track/liegen';
import { TrackResumeCta } from '@/features/tracking/components/TrackResumeCta';
import { useTrackingStore } from '@/features/tracking/store/trackingStore';
import i18n from '@/i18n/config';
import { deCH } from '@/i18n/de-CH';
/* eslint-enable import/first */

type Btn = { text: string; onPress?: () => void };
type Rendered = any;
const LANGS = ['de', 'gsw', 'en', 'fr', 'it'] as const;
// Kompakte Karte (Mockup 2026-12-02): Titel, «Wieder öffnen», «Abschliessen» + Rückfrage.
const CANCELLED_CARD: Record<string, { title: string; reopen: string; close: string; confirmTitle: string; confirmText: string; back: string }> = {
  de: { title: 'Fährte abgebrochen', reopen: 'Wieder öffnen', close: 'Abschliessen', confirmTitle: 'Fährte abschliessen?', confirmText: 'Die Fährte bleibt im Journal als abgebrochen gespeichert. Danach kann sie nicht mehr fortgesetzt werden.', back: 'Zurück' },
  gsw: { title: 'Fährte abbroche', reopen: 'Wieder ufmache', close: 'Abschliesse', confirmTitle: 'Fährte abschliesse?', confirmText: 'D Fährte bliibt im Journal als abbroche gspeicheret. Dänn chasch si nüme wiitermache.', back: 'Zrugg' },
  en: { title: 'Track cancelled', reopen: 'Reopen', close: 'Close', confirmTitle: 'Close track?', confirmText: 'The track stays in the journal, saved as cancelled. It can no longer be continued afterwards.', back: 'Back' },
  fr: { title: 'Piste interrompue', reopen: 'Rouvrir', close: 'Clôturer', confirmTitle: 'Clôturer la piste ?', confirmText: 'La piste reste dans le journal, enregistrée comme interrompue. Elle ne pourra plus être poursuivie ensuite.', back: 'Retour' },
  it: { title: 'Pista interrotta', reopen: 'Riapri', close: 'Chiudi', confirmTitle: 'Chiudere la pista?', confirmText: 'La pista resta nel diario, salvata come interrotta. Dopo non potrà più essere ripresa.', back: 'Indietro' },
};
const EXPECT: Record<typeof LANGS[number], { leave: string; bg: string; hold: string; back: string; old: string[]; abort: string; confirm: string; resume: string; reopen: string; cancelledTitle: string }> = {
  de:  { leave: 'Liegezeit läuft', bg: 'Im Hintergrund weiterlaufen', hold: 'Zum endgültigen Abbrechen gedrückt halten', back: 'Zurück', old: ['Weiterlaufen lassen', 'Liegezeit beenden'], abort: 'Fährte endgültig abbrechen', confirm: 'Endgültig abbrechen', resume: 'Fährte fortsetzen', reopen: 'Fährte wieder öffnen', cancelledTitle: 'Diese Fährte wurde abgebrochen' },
  gsw: { leave: 'Liegeziit lauft', bg: 'Im Hintergrund wiiterlaufe', hold: 'Zum endgültige Abbreche drückt halte', back: 'Zrugg', old: ['Wiiterlaufe lah', 'Liegeziit beende'], abort: 'Fährte endgültig abbreche', confirm: 'Endgültig abbreche', resume: 'Fährte wiitermache', reopen: 'Fährte wieder ufmache', cancelledTitle: 'Die Fährte isch abbroche worde' },
  en:  { leave: 'Aging time running', bg: 'Continue in background', hold: 'Hold to cancel track permanently', back: 'Back', old: ['Keep running', 'End aging time'], abort: 'Cancel track permanently', confirm: 'Cancel permanently', resume: 'Continue track', reopen: 'Reopen track', cancelledTitle: 'This track was cancelled' },
  fr:  { leave: 'Temps de repos en cours', bg: 'Continuer en arrière-plan', hold: 'Maintenir pour interrompre définitivement la piste', back: 'Retour', old: ['Laisser continuer', 'Terminer le temps de repos'], abort: 'Interrompre définitivement la piste', confirm: 'Interrompre définitivement', resume: 'Reprendre la piste', reopen: 'Rouvrir la piste', cancelledTitle: 'Cette piste a été interrompue' },
  it:  { leave: 'Tempo di posa in corso', bg: 'Continua in background', hold: 'Tieni premuto per interrompere definitivamente la pista', back: 'Indietro', old: ['Lascia continuare', 'Termina il tempo di posa'], abort: 'Interrompi definitivamente la pista', confirm: 'Interrompi definitivamente', resume: 'Riprendi la pista', reopen: 'Riapri la pista', cancelledTitle: 'Questa pista è stata interrotta' },
};
const GERMAN_WORDS = /Fährte|Liegezeit|Absuche|abbrechen|fortsetzen|öffnen|Zurück|Nein\b/;
let alertSpy: jest.SpyInstance;
beforeEach(() => { alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {}); mockEvaluate.mockReset(); });
afterEach(async () => { jest.restoreAllMocks(); await act(async () => { await i18n.changeLanguage('de'); }); });

describe('Continuation-Texte: Vollständigkeit', () => {
  const keys = Object.keys(deCH).filter(k => k.startsWith('track.continuation.'));
  it('alle Keys existieren in gsw-CH/en/fr/it mit eigenem, nicht-leerem Text', () => {
    expect(keys.length).toBeGreaterThanOrEqual(40);
    for (const f of ['i18n/gsw-CH.ts', 'i18n/locales/en.ts', 'i18n/locales/fr.ts', 'i18n/locales/it.ts']) {
      const src = fs.readFileSync(f, 'utf8');
      for (const k of keys) expect(src).toMatch(new RegExp(`["']${k.replace(/\./g, '\\.')}["']: *["'][^"']+["']`));
    }
  });
});

describe.each(LANGS)('Sprache %s', lng => {
  const e = EXPECT[lng];
  const render = async (el: React.ReactElement) => {
    let r: Rendered;
    await act(async () => { await i18n.changeLanguage(lng); });
    await act(async () => { r = TestRenderer.create(el); });
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    return r;
  };
  const texts = (r: Rendered) => r.root.findAllByType('Text' as never).map((n: Rendered) => [].concat(n.props.children).join('')).join('|');

  it('Liegezeit-Dialog (Hold-to-Abort) + Bestätigung für Bedienungshilfen übersetzt, keine rohen Keys', async () => {
    useTrackingStore.setState({ dogId: 'dog-A', currentSessionId: 'sess-A', sessionStatus: 'resting', trackPoints: [{ lat: 47, lng: 8, t: 1 } as never], layStartedAt: Date.now() } as never);
    const r = await render(<LiegenScreen />);
    act(() => { mockPreventCallback!({ data: { action: {} }, repeat: mockRepeat }); });
    const dialog = r.root.findAll((n: Rendered) => n.props.testID === 'resting-leave-dialog')[0];
    const dTexts: string[] = dialog.findAllByType('Text' as never).map((n: Rendered) => [].concat(n.props.children).join(''));
    expect(dTexts[0]).toBe(e.leave);
    expect(dTexts.slice(2)).toEqual([e.bg, e.hold, e.back]);
    for (const o of e.old) expect(dTexts).not.toContain(o);
    const holdBtn = r.root.findAll((n: Rendered) => n.props.testID === 'resting-leave-abort-hold')[0];
    expect(holdBtn.props.accessibilityLabel).toBe(e.abort);
    const a11y = [holdBtn.props.accessibilityLabel, holdBtn.props.accessibilityHint];
    // Bedienungshilfen-Weg: ausdrückliche Bestätigung (übersetzt).
    act(() => { holdBtn.props.onAccessibilityAction({ nativeEvent: { actionName: 'activate' } }); });
    const [t2, m2, b2] = alertSpy.mock.calls[alertSpy.mock.calls.length - 1] as [string, string, Btn[]];
    expect(b2.map(b => b.text)).toContain(e.confirm);
    const all = [...dTexts, ...a11y, t2, m2, ...b2.map(b => b.text), texts(r)].join('|');
    expect(all).not.toMatch(/track\.continuation\.|\{\w+\}/);
    if (lng === 'en' || lng === 'fr' || lng === 'it') expect([...dTexts, ...a11y, t2, m2, ...b2.map(b => b.text)].join('|')).not.toMatch(GERMAN_WORDS);
    act(() => { r.unmount(); });
  });

  it('„Fährte fortsetzen" und „Fährte wieder öffnen" übersetzt', async () => {
    mockEvaluate.mockResolvedValue({ ok: true, source: 'session', mode: 'resting', registryPatch: {}, pendingToWrite: null, target: '/t' });
    const a = await render(<TrackResumeCta sessionId="sess-A" dogId="dog-A" hasRemoteSearchRun={false} />);
    expect(texts(a)).toContain(e.resume);
    act(() => { a.unmount(); });
    mockEvaluate.mockResolvedValue({ ok: false, reason: 'cancelled' });
    const b = await render(<TrackResumeCta sessionId="sess-A" dogId="dog-A" hasRemoteSearchRun={false} />);
    const t = texts(b);
    const c = CANCELLED_CARD[lng];
    expect(t).toContain(c.title);
    expect(t).toContain(c.reopen);
    expect(t).toContain(c.close);
    expect(t).not.toContain(e.cancelledTitle);   // kein grosser Block mehr
    const reopenBtn = b.root.findAll((n: Rendered) => n.props.testID === 'track-reopen-cancelled')[0];
    expect(reopenBtn.props.accessibilityLabel).toBe(e.reopen);
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    act(() => { b.root.findAll((n: Rendered) => n.props.testID === 'track-close-cancelled')[0].props.onPress(); });
    const [title, msg, btns] = alertSpy.mock.calls[alertSpy.mock.calls.length - 1] as [string, string, Btn[]];
    expect([title, msg, btns.map(x => x.text)]).toEqual([c.confirmTitle, c.confirmText, [c.back, c.close]]);
    if (lng === 'en' || lng === 'fr' || lng === 'it') expect([title, msg].join('|')).not.toMatch(GERMAN_WORDS);
    alertSpy.mockRestore();
    // Keine rohen Keys / technische Reason-Zeile / interne Begriffe (das englische Kundenwort „cancelled" ist erlaubt).
    expect(t).not.toMatch(/track\.continuation\.|Recovery:|lifecycle|pending|resting_abort/i);
    if (lng === 'en' || lng === 'fr' || lng === 'it') expect(t).not.toMatch(GERMAN_WORDS);
    act(() => { b.unmount(); });
  });
});
