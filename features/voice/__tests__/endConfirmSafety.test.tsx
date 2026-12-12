import { readFileSync } from 'fs';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { Alert } from 'react-native';
import { VoiceEndConfirm } from '@/features/voice/components/FieldVoiceUi';
import { createFieldVoiceController, confirmationKey, END_CONFIRM_MS } from '@/features/voice/services/fieldVoiceController';
import { layVoiceStep } from '@/features/voice/services/layVoiceBridge';
import { searchVoiceStep } from '@/features/voice/services/searchVoiceBridge';
import { HOLD_TO_CONFIRM_MS } from '@/components/ui/HoldToConfirmPill';
import { __resetTapInsteadOfHoldForTests, setTapInsteadOfHold } from '@/features/tracking/holdAlternative';
import { deCH } from '@/i18n/de-CH';
import { gswCH } from '@/i18n/gsw-CH';
import { en } from '@/i18n/locales/en';
import { fr } from '@/i18n/locales/fr';
import { it as itLocale } from '@/i18n/locales/it';

// Blocker aus dem Review der Sprachsteuerung (#560): Die Ende-Rückfrage lag als Modal über
// Taschen-Sperre und Regenmodus, und EIN Tipp auf «Beenden» beendete die Aufnahme.
// «Ende/Fertig/Stopp/Schluss» sind auch Hundekommandos, «Ja» ein Markerwort.

jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: jest.fn(() => Promise.resolve(null)), setItem: jest.fn(() => Promise.resolve()) }));

type Node = { props: Record<string, (...a: never[]) => void> };
const yes = (tree: ReactTestRenderer) =>
  (tree.root as unknown as { findAll: (f: (n: Node & { props: { testID?: string; onPressIn?: unknown } }) => boolean) => Node[] })
    .findAll(n => n.props.testID === 'voice-end-confirm-yes' && typeof n.props.onPressIn === 'function')[0];
const confirmAlert = () => {
  const call = (Alert.alert as jest.Mock).mock.calls.at(-1)!;
  (call[2] as { style?: string; onPress?: () => void }[]).find(b => b.style === 'destructive')!.onPress!();
};

describe('Sperre: «Ende» per Sprache beendet nie und fragt nicht nach', () => {
  it('bei Sperre keine Rückfrage, «Ja» danach wirkungslos', () => {
    const c = createFieldVoiceController('lay');
    c.setEndBlocked(true);
    expect(c.handle('Ende', 0).kind).toBe('end_blocked');
    expect(c.handle('Ja', 1000).kind).toBe('ignored');
    expect(c.handle('Fertig', 3000).kind).toBe('end_blocked');
    expect(c.handle('Ja', 3500).kind).toBe('ignored');
  });

  it('Sperre während offener Rückfrage hebt sie auf: «Ja» beendet nicht', () => {
    const c = createFieldVoiceController('search');
    expect(c.handle('Ende', 0).kind).toBe('ask_end');
    c.setEndBlocked(true);
    expect(c.handle('Ja', 1000).kind).toBe('ignored');
    c.setEndBlocked(false);   // entsperrt innert 5 s: alte Rückfrage bleibt aufgehoben
    expect(c.handle('Ja', 2000).kind).toBe('ignored');
  });

  it('nach dem Entsperren gilt wieder «Ende» + «Ja»; Zurücksetzen hebt die Sperre nicht auf', () => {
    const c = createFieldVoiceController('lay');
    c.setEndBlocked(true);
    c.reset();
    expect(c.handle('Ende', 0).kind).toBe('end_blocked');
    c.setEndBlocked(false);
    expect(c.handle('Ende', 2000).kind).toBe('ask_end');
    expect(c.handle('Ja', 3000).kind).toBe('end_confirmed');
  });

  it('Legen und Absuche: nur Hinweis, keine Aktion; Text in allen Sprachen', () => {
    expect(layVoiceStep({ kind: 'end_blocked' })).toEqual({ run: 'none', speakKey: 'voiceField.endLocked' });
    expect(searchVoiceStep({ kind: 'end_blocked' })).toEqual({ run: 'none', speakKey: 'voiceField.endLocked' });
    const key = confirmationKey({ kind: 'end_blocked' })!.key;
    for (const d of [deCH, gswCH, en, fr, itLocale] as Record<string, string>[]) expect(d[key]).toBeTruthy();
  });
});

describe('Screens: Rückfrage nie über Taschen-Sperre/Regenmodus', () => {
  const legen = readFileSync('app/track/legen.tsx', 'utf8');
  const run = readFileSync('app/track/run.tsx', 'utf8');

  it('Legen: Sperre und Regenmodus blockieren das Sprach-Ende und blenden die Rückfrage aus', () => {
    expect(legen).toContain('const voiceEndBlocked = pocketLock || rainMode;');
    expect(legen).toContain('setVoiceEndBlocked(voiceEndBlocked);');
    expect(legen).toContain('if (voiceEndBlocked && voiceAskingEnd) setVoiceAskingEnd(false);');
    expect(legen).toContain("<VoiceEndConfirm visible={voiceAskingEnd && phase === 'recording' && !voiceEndBlocked}");
  });

  it('Absuche: Taschen-Sperre blockiert das Sprach-Ende und blendet die Rückfrage aus', () => {
    expect(run).toContain('setVoiceEndBlocked(pocketLock);');
    expect(run).toContain('if (pocketLock && voiceAskingEnd) setVoiceAskingEnd(false);');
    expect(run).toContain('<VoiceEndConfirm visible={voiceAskingEnd && s.recording && !finishing && !pocketLock}');
  });
});

describe('Rückfrage: «Beenden» nur per Halten', () => {
  beforeEach(() => { jest.useFakeTimers(); __resetTapInsteadOfHoldForTests(); jest.spyOn(Alert, 'alert').mockImplementation(() => undefined); });
  afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

  const render = (onConfirm: () => void, onCancel: () => void = jest.fn(), visible = true) => {
    let tree!: ReactTestRenderer;
    act(() => { tree = TestRenderer.create(<VoiceEndConfirm visible={visible} title="Fährte beenden?" onConfirm={onConfirm} onCancel={onCancel} />); });
    return tree;
  };

  it('ein einzelner Tipp beendet nicht (ohne Einstellung auch keine Rückfrage)', () => {
    const onConfirm = jest.fn();
    const tree = render(onConfirm);
    act(() => { yes(tree).props.onPressIn(); yes(tree).props.onPressOut(); yes(tree).props.onPress(); });
    act(() => jest.advanceTimersByTime(HOLD_TO_CONFIRM_MS));
    expect(onConfirm).not.toHaveBeenCalled();
    expect(Alert.alert).not.toHaveBeenCalled();
    act(() => tree.unmount());
  });

  it('Halten bis zum Ende beendet genau einmal', () => {
    const onConfirm = jest.fn();
    const tree = render(onConfirm);
    act(() => yes(tree).props.onPressIn());
    act(() => jest.advanceTimersByTime(HOLD_TO_CONFIRM_MS - 1));
    expect(onConfirm).not.toHaveBeenCalled();
    act(() => jest.advanceTimersByTime(1));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    act(() => tree.unmount());
  });

  it('5 s ohne Antwort: Aufnahme läuft weiter, auch wenn danach noch gehalten wird', () => {
    const onConfirm = jest.fn(), onCancel = jest.fn();
    const tree = render(onConfirm, onCancel);
    act(() => jest.advanceTimersByTime(END_CONFIRM_MS));
    expect(onCancel).toHaveBeenCalledTimes(1);
    act(() => tree.update(<VoiceEndConfirm visible={false} title="Fährte beenden?" onConfirm={onConfirm} onCancel={onCancel} />));
    expect(onConfirm).not.toHaveBeenCalled();
    act(() => tree.unmount());
  });

  it('«Tippen statt Halten»: Tipp → bestehende Bestätigung → erst dann beenden', () => {
    act(() => setTapInsteadOfHold(true));
    const onConfirm = jest.fn();
    const tree = render(onConfirm);
    act(() => { yes(tree).props.onPressIn(); yes(tree).props.onPressOut(); yes(tree).props.onPress(); });
    expect(onConfirm).not.toHaveBeenCalled();
    expect(Alert.alert).toHaveBeenCalledTimes(1);
    act(() => confirmAlert());
    expect(onConfirm).toHaveBeenCalledTimes(1);
    act(() => tree.unmount());
  });

  it('«Tippen statt Halten»: Bestätigung erst nach Ablauf der Rückfrage beendet nicht', () => {
    act(() => setTapInsteadOfHold(true));
    const onConfirm = jest.fn(), onCancel = jest.fn();
    const tree = render(onConfirm, onCancel);
    act(() => { yes(tree).props.onPressIn(); yes(tree).props.onPressOut(); yes(tree).props.onPress(); });
    act(() => jest.advanceTimersByTime(END_CONFIRM_MS));
    act(() => tree.update(<VoiceEndConfirm visible={false} title="Fährte beenden?" onConfirm={onConfirm} onCancel={onCancel} />));
    act(() => confirmAlert());
    expect(onConfirm).not.toHaveBeenCalled();
    act(() => tree.unmount());
  });

  it('Bedienungshilfe «aktivieren» öffnet die Bestätigung, beendet nicht direkt', () => {
    const onConfirm = jest.fn();
    const tree = render(onConfirm);
    act(() => yes(tree).props.onAccessibilityAction({ nativeEvent: { actionName: 'activate' } } as never));
    expect(onConfirm).not.toHaveBeenCalled();
    expect(Alert.alert).toHaveBeenCalledTimes(1);
    act(() => tree.unmount());
  });
});
