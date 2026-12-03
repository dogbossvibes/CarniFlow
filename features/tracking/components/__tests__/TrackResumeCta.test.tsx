// „Fährte fortsetzen" + „Ohne App abgeschlossen": Sichtbarkeit, Bestätigung, Wirkung.
import React from 'react';
import { Alert, StyleSheet } from 'react-native';
import TestRenderer, { act } from 'react-test-renderer';
import { TrackResumeCta } from '@/features/tracking/components/TrackResumeCta';
import i18n from '@/i18n/config';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'));

const mockEvaluate = jest.fn();
const mockApply = jest.fn();
const mockComplete = jest.fn();
const mockDiscard = jest.fn();
const mockReopen = jest.fn();
const mockClose = jest.fn();
const mockPush = jest.fn();
jest.mock('@/features/tracking/services/trackRecoveryService', () => ({
  evaluateTrackRecovery: (...a: unknown[]) => mockEvaluate(...a),
  applyTrackRecovery: (...a: unknown[]) => mockApply(...a),
  completeTrackWithoutApp: (...a: unknown[]) => mockComplete(...a),
  discardSearchAttempt: (...a: unknown[]) => mockDiscard(...a),
  reopenCancelledTrack: (...a: unknown[]) => mockReopen(...a),
  closeCancelledTrack: (...a: unknown[]) => mockClose(...a),
}));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
// NEWBIE-Kontingent beim Wiederöffnen: Standard = nichts zurückgegeben (wie bisher, keine Buchung).
const mockWasReleased = jest.fn(async (_ref: string) => false);
const mockClaim = jest.fn(async (_k: string, _r: string) => ({ status: 'ok', used: 1, limit: 1 }));
const mockForget = jest.fn(async (_ref: string) => {});
jest.mock('@/services/quotaService', () => ({
  wasTrackReleased: (r: string) => mockWasReleased(r),
  claimNewbieQuota: (k: string, r: string) => mockClaim(k, r),
  forgetReleasedTrack: (r: string) => mockForget(r),
}));
let mockQa = false;
jest.mock('@/features/tracking/utils/qaDiagnosticsMode', () => ({ isQaDiagnosticsEnabled: () => mockQa }));

// Typings von react-test-renderer sind im Projekt unvollständig → bewusst lose typisiert.
type Rendered = any;
let renderer: Rendered = null;
const mockVisible = jest.fn();
const mount = async () => {
  await act(async () => { renderer = TestRenderer.create(<TrackResumeCta sessionId="sess-A" dogId="dog-A" hasRemoteSearchRun={false} onVisibleChange={mockVisible} />); });
  await act(async () => { await Promise.resolve(); });
  return renderer;
};
const byId = (r: Rendered, id: string) => r.root.findAll((n: Rendered) => n.props.testID === id)[0];
const texts = (r: Rendered) => r.root.findAllByType('Text' as never).map((n: Rendered) => n.props.children).flat().join('|');

let alertSpy: jest.SpyInstance;
beforeAll(async () => { await i18n.changeLanguage('de'); });   // Kundentexte kommen aus i18n (de)
beforeEach(() => {
  mockQa = false;
  [mockEvaluate, mockApply, mockComplete, mockPush, mockDiscard, mockReopen, mockClose].forEach(m => m.mockReset());
  alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});
afterEach(() => { act(() => { renderer?.unmount(); }); renderer = null; jest.restoreAllMocks(); });

describe('TrackResumeCta', () => {
  it('nicht recoverable → nichts sichtbar (kein vorgetäuschtes Fortsetzen)', async () => {
    mockEvaluate.mockResolvedValue({ ok: false, reason: 'completed_without_app' });
    const r = await mount();
    expect(r.toJSON()).toBeNull();
  });

  it('recoverable → primär „Fährte fortsetzen", sekundär „Ohne App abgeschlossen" mit Hilfetext', async () => {
    mockEvaluate.mockResolvedValue({ ok: true, target: '/track/liegen?dogId=dog-A&id=sess-A' });
    const r = await mount();
    expect(byId(r, 'track-resume-cta')).toBeDefined();
    expect(byId(r, 'track-complete-without-app')).toBeDefined();
    expect(texts(r)).toContain('Fährte fortsetzen');
    expect(texts(r)).toContain('Ohne App abgeschlossen');
    expect(texts(r)).toContain('Markiert die Fährte als beendet, wenn du sie ohne ANYVO abgesucht hast.');
  });

  it('„Fährte fortsetzen" → Recovery + Navigation zum Ziel', async () => {
    mockEvaluate.mockResolvedValue({ ok: true });
    mockApply.mockResolvedValue({ ok: true, target: '/track/liegen?dogId=dog-A&id=sess-A' });
    const r = await mount();
    await act(async () => { await byId(r, 'track-resume-cta').props.onPress(); });
    expect(mockPush).toHaveBeenCalledWith('/track/liegen?dogId=dog-A&id=sess-A');
  });

  it('„Ohne App abgeschlossen" → exakter Bestätigungsdialog; erst „Als abgeschlossen markieren" schreibt', async () => {
    mockEvaluate.mockResolvedValue({ ok: true });
    mockComplete.mockResolvedValue({ ok: true });
    const r = await mount();
    await act(async () => { byId(r, 'track-complete-without-app').props.onPress(); });
    expect(alertSpy).toHaveBeenCalledTimes(1);
    const [title, message, buttons] = alertSpy.mock.calls[0] as [string, string, { text: string; onPress?: () => void }[]];
    expect(title).toBe('Fährte als abgeschlossen markieren?');
    expect(message).toBe('Die Fährte bleibt im Journal. Eine Absuche wird nicht nachträglich erfunden oder aufgezeichnet. Danach kann diese Fährte nicht mehr fortgesetzt werden.');
    expect(buttons.map(b => b.text)).toEqual(['Abbrechen', 'Als abgeschlossen markieren']);
    expect(mockComplete).not.toHaveBeenCalled();   // noch nichts geschrieben
    await act(async () => { buttons[1].onPress!(); await Promise.resolve(); });
    expect(mockComplete).toHaveBeenCalledWith('sess-A', 'dog-A');
    expect(r.toJSON()).toBeNull();                  // beide Aktionen verschwinden
  });

  it('Markieren schlägt fehl → freundliche Meldung, Aktionen bleiben', async () => {
    mockEvaluate.mockResolvedValue({ ok: true });
    mockComplete.mockResolvedValue({ ok: false, reason: 'failed' });
    const r = await mount();
    await act(async () => { byId(r, 'track-complete-without-app').props.onPress(); });
    const buttons = alertSpy.mock.calls[0][2] as { onPress?: () => void }[];
    await act(async () => { buttons[1].onPress!(); await Promise.resolve(); });
    expect(alertSpy).toHaveBeenLastCalledWith('Ohne App abgeschlossen', expect.stringContaining('nicht als abgeschlossen markiert'));
    expect(byId(r, 'track-resume-cta')).toBeDefined();
  });

  it('Feldfall: recoverable → grosse Karte mit Mint-Primär „Fährte fortsetzen" und Sekundär „Ohne App abgeschlossen"; meldet sichtbar', async () => {
    mockEvaluate.mockResolvedValue({ ok: true, source: 'session', mode: 'resting', target: '/track/liegen?dogId=dog-A&id=sess-A' });
    const r = await mount();
    expect(byId(r, 'track-recovery-card')).toBeDefined();
    expect(texts(r)).toContain('Diese Fährte ist noch offen');
    expect(byId(r, 'track-resume-cta')).toBeDefined();
    expect(byId(r, 'track-complete-without-app')).toBeDefined();
    expect(mockVisible).toHaveBeenLastCalledWith(true);
  });

  it('begonnene, nicht beendete Absuche (search_started) → nur „Ohne App abgeschlossen", kein Fortsetzen', async () => {
    mockEvaluate.mockResolvedValue({ ok: false, reason: 'search_started' });
    const r = await mount();
    expect(byId(r, 'track-resume-cta')).toBeUndefined();
    expect(byId(r, 'track-complete-without-app')).toBeDefined();
    expect(texts(r)).toContain('nicht in ANYVO beendet');
  });

  describe.each([false, true])('Diagnosemodus %s', qa => {
    it.each(['search_completed', 'unknown_session', 'completed_without_app', 'no_geometry', 'other_active', 'wrong_user'])(
      '%s: keine technische Statuszeile und keine vorgetäuschte Wiederaufnahme', async reason => {
        mockQa = qa;
        mockEvaluate.mockResolvedValue({ ok: false, reason });
        const r = await mount();
        expect(r.toJSON()).toBeNull();
        expect(mockVisible).toHaveBeenLastCalledWith(false);
        expect(mockApply).not.toHaveBeenCalled();
        expect(mockComplete).not.toHaveBeenCalled();
        expect(mockDiscard).not.toHaveBeenCalled();
        expect(mockReopen).not.toHaveBeenCalled();
      },
    );
  });

  it('recovery searching → „Absuche fortsetzen" + „Ohne App abgeschlossen"', async () => {
    mockEvaluate.mockResolvedValue({ ok: true, mode: 'searching', source: 'pending', target: '/track/run?dogId=dog-A&id=sess-A' });
    const r = await mount();
    expect(texts(r)).toContain('Absuche unterbrochen');
    expect(texts(r)).toContain('Absuche fortsetzen');
    expect(byId(r, 'track-resume-cta').props.accessibilityLabel).toBe('Absuche fortsetzen');
    expect(byId(r, 'track-complete-without-app')).toBeDefined();
    expect(byId(r, 'track-discard-search')).toBeUndefined();
  });

  it('unvollständige Absuche → „Unvollständige Absuche erkannt" mit Verwerfen/Freigeben und Ohne-App; kein Fortsetzen', async () => {
    mockEvaluate.mockResolvedValue({ ok: false, reason: 'search_started' });
    mockDiscard.mockResolvedValue({ ok: true, target: '/track/liegen?dogId=dog-A&id=sess-A' });
    const r = await mount();
    expect(texts(r)).toContain('Unvollständige Absuche erkannt');
    expect(byId(r, 'track-resume-cta')).toBeUndefined();
    expect(texts(r)).toContain('Absuche verwerfen und Fährte wieder freigeben');
    expect(byId(r, 'track-complete-without-app')).toBeDefined();
    await act(async () => { byId(r, 'track-discard-search').props.onPress(); });
    const [title, message, buttons] = alertSpy.mock.calls[0] as [string, string, { text: string; onPress?: () => void }[]];
    expect(title).toBe('Absuche verwerfen?');
    expect(message).toContain('Die gelegte Fährte bleibt erhalten');
    expect(mockDiscard).not.toHaveBeenCalled();   // keine Auto-Entscheidung
    await act(async () => { buttons[1].onPress!(); await Promise.resolve(); });
    expect(mockDiscard).toHaveBeenCalledWith('sess-A', 'dog-A', { hasRemoteSearchRun: false });
    expect(mockPush).toHaveBeenCalledWith('/track/liegen?dogId=dog-A&id=sess-A');
  });

  it('QA-Modus: Quelle/Zeitpunkt NUR über zugeklappte „Diagnosedetails", menschenlesbar (keine Recovery:/source=/ISO-Zeit)', async () => {
    mockQa = true;
    const at = new Date(2026, 9, 4, 16, 6).toISOString();   // lokale Zeit → „04.10.2026, 16:06"
    mockEvaluate.mockResolvedValue({ ok: false, reason: 'cancelled', detail: { lifecycleSource: 'resting_abort', lifecycleAt: at } });
    const r = await mount();
    expect(texts(r)).not.toMatch(/Recovery:|source=|resting_abort|\d{4}-\d{2}-\d{2}T/);
    expect(byId(r, 'track-recovery-diag')).toBeUndefined();   // standardmässig zu
    await act(async () => { byId(r, 'track-recovery-diag-toggle').props.onPress(); });
    const t = texts(r);
    expect(t).toContain('Status: Abgebrochen');
    expect(t).toContain('Quelle: Liegezeit endgültig abgebrochen');
    expect(t).toContain('Zeitpunkt: 04.10.2026, 16:06');
    expect(t).not.toMatch(/Recovery:|source=|\d{4}-\d{2}-\d{2}T/);
  });

  it('QA-Modus, Altbestand ohne Quelle → „Quelle: Altbestand / unbekannt"', async () => {
    mockQa = true;
    mockEvaluate.mockResolvedValue({ ok: false, reason: 'cancelled', detail: { lifecycleSource: null, lifecycleAt: null } });
    const r = await mount();
    await act(async () => { byId(r, 'track-recovery-diag-toggle').props.onPress(); });
    expect(texts(r)).toContain('Quelle: Altbestand / unbekannt');
    expect(texts(r)).toContain('Zeitpunkt: unbekannt');
  });

  it('normaler Kunde (kein QA-Modus): keine technische Zeile, keine Diagnosedetails in der Karte', async () => {
    mockQa = false;
    mockEvaluate.mockResolvedValue({ ok: false, reason: 'cancelled', detail: { lifecycleSource: null, lifecycleAt: '2026-10-04T14:06:00.000Z' } });
    const r = await mount();
    expect(texts(r)).not.toMatch(/Recovery|Diagnosedetails|source=|Altbestand|\d{4}-\d{2}-\d{2}/);
    expect(byId(r, 'track-recovery-diag-toggle')).toBeUndefined();
    expect(byId(r, 'track-recovery-reason')).toBeUndefined();
  });

  it('10. Mount/Unmount/Remount der Karte schreibt nichts (kein Apply/Complete/Discard) und bleibt verfügbar', async () => {
    mockEvaluate.mockResolvedValue({ ok: true, source: 'session', mode: 'resting', registryPatch: {}, pendingToWrite: null, target: '/track/liegen?dogId=dog-A&id=sess-A' });
    await mount();
    act(() => { renderer.unmount(); }); renderer = null;
    const r = await mount();
    expect(byId(r, 'track-resume-cta')).toBeDefined();
    expect(mockApply).not.toHaveBeenCalled();
    expect(mockComplete).not.toHaveBeenCalled();
    expect(mockDiscard).not.toHaveBeenCalled();
  });

  it('2. „Fährte fortsetzen" nutzt den bestehenden Mint-Primärstil (C.trackPrimary), grosses Touch-Target', async () => {
    mockEvaluate.mockResolvedValue({ ok: true, source: 'session', mode: 'resting', registryPatch: {}, pendingToWrite: null, target: '/t' });
    const r = await mount();
    const raw = byId(r, 'track-resume-cta').props.style;
    expect(typeof raw).not.toBe('function');   // statischer Style: greift sicher auch unter NativeWind-Interop
    const style = StyleSheet.flatten(raw) as { backgroundColor: string; minHeight: number };
    const { C } = jest.requireActual('@/constants/colors');
    expect(style.backgroundColor).toBe(C.trackPrimary);
    expect(style.minHeight).toBeGreaterThanOrEqual(56);
    expect(texts(r)).toContain('Fährte fortsetzen');
  });

  it('abgebrochene Fährte: kompakte Karte mit «Wieder öffnen» und «Abschliessen»; kein Entwicklerbegriff', async () => {
    mockEvaluate.mockResolvedValue({ ok: false, reason: 'cancelled', detail: { lifecycleSource: 'resting_abort', lifecycleAt: 'x' } });
    const r = await mount();
    const t = texts(r);
    expect(t).toContain('Fährte abgebrochen');
    expect(t).not.toContain('Diese Fährte wurde abgebrochen');   // kein grosser Block mehr
    expect(t).not.toContain('Du kannst sie wieder öffnen und fortsetzen');
    expect(byId(r, 'track-reopen-cancelled')).toBeDefined();
    expect(byId(r, 'track-close-cancelled')).toBeDefined();
    expect(byId(r, 'track-complete-without-app')).toBeUndefined();
    expect(t).not.toMatch(/recovery|cancelled|lifecycle|pending/i);
    expect(mockVisible).toHaveBeenLastCalledWith(true);
  });

  it('„Fährte wieder öffnen" → danach normale Karte mit „Fährte fortsetzen"; kein Fortsetzen ohne Nutzertipp', async () => {
    mockEvaluate.mockResolvedValue({ ok: false, reason: 'cancelled' });
    mockReopen.mockResolvedValue({ ok: true, decision: { ok: true, source: 'session', mode: 'resting', registryPatch: {}, pendingToWrite: null, target: '/t' } });
    const r = await mount();
    expect(mockReopen).not.toHaveBeenCalled();
    await act(async () => { await byId(r, 'track-reopen-cancelled').props.onPress(); });
    expect(mockReopen).toHaveBeenCalledWith('sess-A', 'dog-A', { hasRemoteSearchRun: false });
    expect(byId(r, 'track-resume-cta')).toBeDefined();
    expect(byId(r, 'track-reopen-cancelled')).toBeUndefined();
    expect(mockApply).not.toHaveBeenCalled();
  });

  it('Wiederöffnen nicht möglich → freundliche Meldung, Karte bleibt, nichts navigiert', async () => {
    mockEvaluate.mockResolvedValue({ ok: false, reason: 'cancelled' });
    mockReopen.mockResolvedValue({ ok: false, reason: 'search_completed' });
    const r = await mount();
    await act(async () => { await byId(r, 'track-reopen-cancelled').props.onPress(); });
    expect(alertSpy).toHaveBeenCalledWith('Fährte wieder öffnen', 'Diese Fährte kann nicht wieder geöffnet werden.');
    expect(mockPush).not.toHaveBeenCalled();
  });

  describe('Abgebrochene Fährte: kompakte Karte (Mockup 2026-12-02)', () => {
    const { C } = jest.requireActual('@/constants/colors');
    const hex = (h: string) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
    const lum = (h: string) => { const [r, g, b] = hex(h).map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
    const mountCancelled = async () => { mockEvaluate.mockResolvedValue({ ok: false, reason: 'cancelled' }); return mount(); };

    it('«Wieder öffnen» sekundär, «Abschliessen» Mint-primär; Touch-Höhe ≥ 44; statische Styles', async () => {
      const r = await mountCancelled();
      const reopen = byId(r, 'track-reopen-cancelled');
      const close = byId(r, 'track-close-cancelled');
      for (const btn of [reopen, close]) {
        expect(typeof btn.props.style).not.toBe('function');
        expect((StyleSheet.flatten(btn.props.style) as { minHeight: number }).minHeight).toBeGreaterThanOrEqual(44);
      }
      expect((StyleSheet.flatten(close.props.style) as { backgroundColor: string }).backgroundColor).toBe(C.trackPrimary);
      expect((StyleSheet.flatten(reopen.props.style) as { backgroundColor: string }).backgroundColor).toBe(C.trackCardAlt);
      const labels = (btn: Rendered) => btn.findAll((n: Rendered) => n.type === 'Text').map((n: Rendered) => [].concat(n.props.children).join(''));
      expect(labels(reopen)).toContain('Wieder öffnen');
      expect(labels(close)).toContain('Abschliessen');
      expect(reopen.props.accessibilityLabel).toBe('Fährte wieder öffnen');
    });

    it('gut sichtbar: Text auf Mint-Primär und auf Sekundärfläche mit Kontrast ≥ 4.5:1 (WCAG AA)', () => {
      expect(contrast(C.trackBg, C.trackPrimary)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(C.trackText, C.trackCardAlt)).toBeGreaterThanOrEqual(4.5);
    });

    it('Untertitel: Datum · Grund (Liegezeit / Legen); Altbestand ohne Angaben → nur Titel', async () => {
      const at = new Date(2026, 10, 27, 18, 5).toISOString();
      mockEvaluate.mockResolvedValue({ ok: false, reason: 'cancelled', detail: { lifecycleSource: 'resting_abort', lifecycleAt: at } });
      let r = await mount();
      expect([].concat(byId(r, 'track-cancelled-subtitle').props.children).join('')).toBe('27.11.2026 · Liegezeit abgebrochen');
      act(() => { r.unmount(); }); renderer = null;
      mockEvaluate.mockResolvedValue({ ok: false, reason: 'cancelled', detail: { lifecycleSource: 'lay_conflict', lifecycleAt: at } });
      r = await mount();
      expect([].concat(byId(r, 'track-cancelled-subtitle').props.children).join('')).toBe('27.11.2026 · Beim Legen ersetzt');
      act(() => { r.unmount(); }); renderer = null;
      mockEvaluate.mockResolvedValue({ ok: false, reason: 'cancelled' });
      r = await mount();
      expect(byId(r, 'track-cancelled-subtitle')).toBeUndefined();
      expect(texts(r)).toContain('Fährte abgebrochen');
    });

    it('Dark/Light: App erzwingt Dark-UI, Karten-Tokens sind statisch → identische Darstellung in beiden System-Modi', async () => {
      const app = JSON.parse(jest.requireActual('fs').readFileSync('app.json', 'utf8'));
      expect(app.expo.userInterfaceStyle).toBe('dark');
      const RN = jest.requireActual('react-native');
      const styles: string[] = [];
      for (const scheme of ['dark', 'light'] as const) {
        const spy = jest.spyOn(RN.Appearance, 'getColorScheme').mockReturnValue(scheme);
        const r = await mountCancelled();
        styles.push(JSON.stringify(StyleSheet.flatten(byId(r, 'track-reopen-cancelled').props.style)));
        act(() => { r.unmount(); }); renderer = null;
        spy.mockRestore();
      }
      expect(styles[0]).toBe(styles[1]);
    });

    it('alle Karten-Buttons ohne Style-Funktion (NativeWind-sicher)', async () => {
      mockEvaluate.mockResolvedValue({ ok: false, reason: 'search_started' });
      const r = await mount();
      for (const id of ['track-discard-search', 'track-complete-without-app']) expect(typeof byId(r, id).props.style).not.toBe('function');
    });

    it('Reopen-Action funktioniert unverändert', async () => {
      mockReopen.mockResolvedValue({ ok: true, decision: { ok: true, source: 'session', mode: 'resting', registryPatch: {}, pendingToWrite: null, target: '/t' } });
      const r = await mountCancelled();
      await act(async () => { await byId(r, 'track-reopen-cancelled').props.onPress(); });
      expect(mockReopen).toHaveBeenCalledWith('sess-A', 'dog-A', { hasRemoteSearchRun: false });
      expect(byId(r, 'track-resume-cta')).toBeDefined();
    });
  });
});


describe('Abgebrochene Fährte «Abschliessen»', () => {
  const closedDecision = { ok: false, reason: 'cancelled', detail: { lifecycleSource: 'resting_abort', lifecycleAt: '2026-11-27T17:00:00.000Z', closedAt: '2026-12-02T08:00:00.000Z' } };
  const lastAlertButtons = () => alertSpy.mock.calls[alertSpy.mock.calls.length - 1][2] as { text: string; style?: string; onPress?: () => void }[];

  it('Rückfrage mit freigegebenem Text; «Zurück» schreibt nichts, Karte bleibt', async () => {
    mockEvaluate.mockResolvedValue({ ok: false, reason: 'cancelled' });
    const r = await mount();
    act(() => { byId(r, 'track-close-cancelled').props.onPress(); });
    expect(alertSpy).toHaveBeenCalledWith('Fährte abschliessen?',
      'Die Fährte bleibt im Journal als abgebrochen gespeichert. Danach kann sie nicht mehr fortgesetzt werden.', expect.any(Array));
    const [back, confirm] = lastAlertButtons();
    expect(back).toMatchObject({ text: 'Zurück', style: 'cancel' });
    expect(confirm.text).toBe('Abschliessen');
    back.onPress?.();
    await act(async () => { await Promise.resolve(); });
    expect(mockClose).not.toHaveBeenCalled();
    expect(byId(r, 'track-close-cancelled')).toBeDefined();
    expect(byId(r, 'track-reopen-cancelled')).toBeDefined();
  });

  it('bestätigt → schliesst ab (Hund/Nutzer), Karte verschwindet, onClosed + unsichtbar gemeldet; kein Löschen/Fortsetzen', async () => {
    mockEvaluate.mockResolvedValueOnce({ ok: false, reason: 'cancelled' }).mockResolvedValue(closedDecision);
    mockClose.mockResolvedValue({ ok: true });
    const onClosed = jest.fn();
    await act(async () => { renderer = TestRenderer.create(<TrackResumeCta sessionId="sess-A" dogId="dog-A" userId="user-1" hasRemoteSearchRun={false} showUnavailable onVisibleChange={mockVisible} onClosed={onClosed} />); });
    await act(async () => { await Promise.resolve(); });
    act(() => { byId(renderer, 'track-close-cancelled').props.onPress(); });
    await act(async () => { lastAlertButtons()[1].onPress?.(); await Promise.resolve(); });
    await act(async () => { await Promise.resolve(); });
    expect(mockClose).toHaveBeenCalledWith('sess-A', 'dog-A', 'user-1');
    expect(onClosed).toHaveBeenCalledTimes(1);
    expect(renderer.toJSON()).toBeNull();   // auch kein «nicht fortsetzbar»-Hinweis (showUnavailable)
    expect(mockVisible).toHaveBeenLastCalledWith(false);
    expect(mockReopen).not.toHaveBeenCalled();
    expect(mockComplete).not.toHaveBeenCalled();
    expect(mockDiscard).not.toHaveBeenCalled();
    expect(mockApply).not.toHaveBeenCalled();
  });

  it('Abschliessen fehlgeschlagen → Meldung, Karte bleibt mit beiden Knöpfen', async () => {
    mockEvaluate.mockResolvedValue({ ok: false, reason: 'cancelled' });
    mockClose.mockResolvedValue({ ok: false, reason: 'failed' });
    const r = await mount();
    act(() => { byId(r, 'track-close-cancelled').props.onPress(); });
    await act(async () => { lastAlertButtons()[1].onPress?.(); await Promise.resolve(); });
    expect(alertSpy).toHaveBeenLastCalledWith('Fährte abschliessen?', 'Die Fährte konnte nicht abgeschlossen werden. Bitte versuche es erneut.');
    expect(byId(r, 'track-close-cancelled')).toBeDefined();
    expect(byId(r, 'track-reopen-cancelled')).toBeDefined();
  });

  it('Neustart: bereits abgeschlossene Fährte zeigt keine Karte (Auswertung und Hundeprofil)', async () => {
    mockEvaluate.mockResolvedValue(closedDecision);
    const r = await mount();
    expect(r.toJSON()).toBeNull();
    act(() => { r.unmount(); }); renderer = null;
    await act(async () => { renderer = TestRenderer.create(<TrackResumeCta sessionId="sess-A" dogId="dog-A" hasRemoteSearchRun={false} showUnavailable />); });
    await act(async () => { await Promise.resolve(); });
    expect(renderer.toJSON()).toBeNull();
  });
});

describe('Recovery-Async-Isolation', () => {
  it('Doppeltippen startet nur einen Recovery-Auftrag', async () => {
    mockEvaluate.mockResolvedValue({ ok: true });
    let finish!: (value: unknown) => void;
    mockApply.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    const r = await mount(); const press = byId(r, 'track-resume-cta').props.onPress;
    let pending: Promise<void>;
    act(() => { pending = press(); void press(); });
    expect(mockApply).toHaveBeenCalledTimes(1);
    await act(async () => { finish({ ok: true, target: '/t' }); await pending; });
    expect(mockPush).toHaveBeenCalledTimes(1);
  });
  it('nach Unmount wird keine alte Recovery-Navigation ausgelöst', async () => {
    mockEvaluate.mockResolvedValue({ ok: true });
    let finish!: (value: unknown) => void;
    mockApply.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    const r = await mount(); let pending: Promise<void>;
    act(() => { pending = byId(r, 'track-resume-cta').props.onPress(); });
    act(() => { r.unmount(); renderer = null; });
    await act(async () => { finish({ ok: true, target: '/t' }); await pending; });
    expect(mockPush).not.toHaveBeenCalled();
  });
  it('Speicherfehler werden angezeigt; Fortsetzen bleibt erneut möglich', async () => {
    mockEvaluate.mockResolvedValue({ ok: true }); mockApply.mockRejectedValue(new Error('storage unavailable'));
    const r = await mount(); await act(async () => { await byId(r, 'track-resume-cta').props.onPress(); });
    expect(alertSpy).toHaveBeenCalled(); expect(mockPush).not.toHaveBeenCalled();
    expect(byId(r, 'track-resume-cta').props.disabled).toBe(false);
  });
  it('Wechsel auf eine andere Fährte: alte Karte und Sperre verschwinden sofort, neue Entscheidung wird geladen', async () => {
    mockEvaluate.mockResolvedValueOnce({ ok: true });
    let finishApply!: (value: unknown) => void;
    mockApply.mockImplementation(() => new Promise(resolve => { finishApply = resolve; }));
    const r = await mount();
    let pending: Promise<void>;
    act(() => { pending = byId(r, 'track-resume-cta').props.onPress(); });   // Aktion läuft noch (busy + Sperre)
    let finishEval!: (value: unknown) => void;
    mockEvaluate.mockImplementationOnce(() => new Promise(resolve => { finishEval = resolve; }));
    act(() => { r.update(<TrackResumeCta sessionId="sess-B" dogId="dog-A" hasRemoteSearchRun={false} onVisibleChange={mockVisible} />); });
    expect(r.toJSON()).toBeNull();   // nie die Entscheidung der vorherigen Fährte
    await act(async () => { finishEval({ ok: true }); await Promise.resolve(); });
    expect(mockEvaluate).toHaveBeenLastCalledWith(expect.objectContaining({ sessionId: 'sess-B' }));
    expect(byId(r, 'track-resume-cta').props.disabled).toBe(false);
    await act(async () => { finishApply({ ok: true, target: '/alt' }); await pending; });
    expect(mockPush).not.toHaveBeenCalled();   // alte Aktion navigiert nicht mehr
    mockApply.mockResolvedValueOnce({ ok: true, target: '/neu' });
    await act(async () => { await byId(r, 'track-resume-cta').props.onPress(); });
    expect(mockPush).toHaveBeenCalledWith('/neu');   // Sperre der alten Aktion ist gelöst
  });
});


it('ein alter Bestätigungsdialog schreibt nach Verlassen des Hundeprofils nichts', async () => {
  mockEvaluate.mockResolvedValue({ ok: true });
  const r = await mount(); act(() => byId(r, 'track-complete-without-app').props.onPress());
  const confirm = alertSpy.mock.calls[0][2][1].onPress;
  act(() => { r.unmount(); renderer = null; });
  await act(async () => { confirm(); });
  expect(mockComplete).not.toHaveBeenCalled();
});


it('im Hundeprofil erklärt fehlende Geometrie die nicht verfügbare Wiederaufnahme', async () => {
  mockEvaluate.mockResolvedValue({ ok: false, reason: 'no_geometry' });
  await act(async () => { renderer = TestRenderer.create(<TrackResumeCta sessionId="sess-A" dogId="dog-A" userId="user-1" hasRemoteSearchRun={false} showUnavailable />); });
  expect(byId(renderer, 'track-recovery-unavailable')).toBeDefined();
  expect(byId(renderer, 'track-resume-cta')).toBeUndefined();
  expect(texts(renderer)).toContain('Ihre vorhandenen Daten bleiben erhalten.');
});

describe('Wiederöffnen und NEWBIE-Kontingent', () => {
  it('ohne Rückgabe: keine Buchung, Wiederöffnen wie bisher', async () => {
    mockWasReleased.mockResolvedValueOnce(false);
    mockEvaluate.mockResolvedValue({ ok: false, reason: 'cancelled' });
    mockReopen.mockResolvedValue({ ok: true, decision: { ok: true, source: 'session', mode: 'resting', registryPatch: {}, pendingToWrite: null, target: '/t' } });
    const r = await mount();
    const btn = byId(r, 'track-reopen-cancelled');
    expect(btn).toBeDefined();
    await act(async () => { btn.props.onPress(); });
    expect(mockClaim).not.toHaveBeenCalled();
  });
  it('nach Rückgabe und «Limit erreicht»: Hinweis, kein Wiederöffnen', async () => {
    mockWasReleased.mockResolvedValueOnce(true);
    mockClaim.mockResolvedValueOnce({ status: 'exceeded', used: 1, limit: 1 });
    mockEvaluate.mockResolvedValue({ ok: false, reason: 'cancelled' });
    const r = await mount();
    const btn = byId(r, 'track-reopen-cancelled');
    expect(btn).toBeDefined();
    mockReopen.mockClear();
    await act(async () => { btn.props.onPress(); });
    await act(async () => { await Promise.resolve(); });
    expect(mockClaim).toHaveBeenCalledWith('track', 'sess-A');
    expect(mockReopen).not.toHaveBeenCalled();
  });
});
