// Sprachsteuerung im laufenden Training (Spec claude/SPRACHSTEUERUNG_SPEC.md, Etappe E2, 14.12.2026).
// Prüft die Verdrahtung im Screen: «Pause»/«Weiter» rufen dieselben Funktionen wie die Taste,
// «Training beenden» öffnet nur die Rückfrage, erst «Ja» führt zur Zusammenfassung, und
// zugehört wird nur, solange das Training offen und der Screen im Vordergrund ist.
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { Alert } from 'react-native';
import LiveScreen from '@/app/unit/live';
import type { FieldVoiceEffect } from '@/features/voice/services/fieldVoiceController';

const mockPush = jest.fn();
const mockPause = jest.fn();
const mockResume = jest.fn();
const mockSpeak = jest.fn();
const mockSetAskingEnd = jest.fn();
let mockFocused = true;
let mockActive: Record<string, unknown> = {};
let mockAskingEnd = false;
let lastSession: { mode: string; active: boolean; onEffect: (e: FieldVoiceEffect) => void } | null = null;

jest.mock('expo-router', () => ({
  Redirect: () => null,
  useIsFocused: () => mockFocused,
  useRouter: () => ({ push: (...a: unknown[]) => mockPush(...a), replace: jest.fn(), back: jest.fn() }),
}));
jest.mock('expo-keep-awake', () => ({ activateKeepAwakeAsync: jest.fn(() => Promise.resolve()), deactivateKeepAwake: jest.fn() }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
jest.mock('expo-linear-gradient', () => ({ LinearGradient: 'LinearGradient' }));
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual('react-native');
  return {
    SafeAreaView: ({ children }: { children?: React.ReactNode }) => <View>{children}</View>,
    useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
  };
});
jest.mock('@/i18n', () => ({ useT: () => ({ t: (key: string) => key, locale: 'de' }) }));
jest.mock('@/components/ui/AnimatedPressable', () => ({
  AnimatedPressable: ({ children, onPress }: { children?: React.ReactNode; onPress?: () => void }) => {
    const { TouchableOpacity } = jest.requireActual('react-native');
    return <TouchableOpacity onPress={onPress}>{children}</TouchableOpacity>;
  },
}));
jest.mock('@/components/ui/DogIcon', () => ({ DogIcon: 'DogIcon' }));
jest.mock('@/lib/haptics', () => ({ tapHaptic: jest.fn(), haptic: { medium: jest.fn(), success: jest.fn() } }));
jest.mock('@/hooks/useSession', () => ({ useSession: () => ({ session: { user: { id: 'owner-1' } } }) }));
jest.mock('@/stores/activeTraining', () => ({
  useActiveTraining: () => mockActive,
  updateExercise: jest.fn(), removeExercise: jest.fn(), setGoalMinutes: jest.fn(), resetUnit: jest.fn(), retryActiveTrainingLoad: jest.fn(),
  pauseUnit: (...a: unknown[]) => mockPause(...a),
  resumeUnit: (...a: unknown[]) => mockResume(...a),
  elapsedMs: () => 754_000,
}));
jest.mock('@/features/voice/services/voiceFeedback', () => ({ speakVoiceFeedback: (...a: unknown[]) => mockSpeak(...a) }));
jest.mock('@/features/voice/hooks/useVoiceSession', () => ({
  useVoiceSession: (mode: string, active: boolean, onEffect: (e: FieldVoiceEffect) => void) => {
    lastSession = { mode, active, onEffect };
    return {
      status: 'listening', listening: true, offline: true, available: true, wanted: true,
      setWanted: jest.fn(), toggle: jest.fn(), askingEnd: mockAskingEnd, setAskingEnd: mockSetAskingEnd, closeEndAsk: jest.fn(),
    };
  },
}));
jest.mock('@/features/voice/components/FieldVoiceUi', () => {
  const { View, Text, TouchableOpacity } = jest.requireActual('react-native');
  return {
    VoiceControlCard: ({ testID }: { testID?: string }) => <View testID={testID} />,
    VoiceListeningPill: () => <Text>listening</Text>,
    VoiceMicButton: ({ testID }: { testID?: string }) => <View testID={testID} />,
    VoiceEndConfirm: ({ visible, title, onConfirm }: { visible: boolean; title: string; onConfirm: () => void }) =>
      visible ? <TouchableOpacity testID="voice-end-confirm-yes" onPress={onConfirm}><Text>{title}</Text></TouchableOpacity> : null,
  };
});

const mounted: ReactTestRenderer[] = [];
const render = () => { let n!: ReactTestRenderer; act(() => { n = TestRenderer.create(<LiveScreen />); }); mounted.push(n); return n; };
const effect = (e: FieldVoiceEffect) => act(() => { lastSession!.onEffect(e); });

beforeEach(() => {
  mockFocused = true; mockAskingEnd = false; lastSession = null;
  mockActive = { unitId: 'u1', paused: false, hydrating: false, hydrationError: null, summaryDraft: null, exercises: [], dogName: 'Yam', goalMinutes: 30 };
  [mockPush, mockPause, mockResume, mockSpeak, mockSetAskingEnd].forEach(m => m.mockReset());
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});
afterEach(() => { mounted.splice(0).forEach(n => act(() => n.unmount())); });

it('hört im Modus «training», solange das Training offen und der Screen vorne ist', () => {
  render();
  expect(lastSession).toMatchObject({ mode: 'training', active: true });
  mockFocused = false;
  render();
  expect(lastSession!.active).toBe(false);
  mockFocused = true;
  mockActive = { ...mockActive, summaryDraft: { pending: true } };
  render();
  expect(lastSession!.active).toBe(false);
});

it('zeigt Schalter-Karte und Mikrofon-Knopf', () => {
  const n = render();
  expect(n.root.findAll((x) => x.props.testID === 'training-voice-card').length).toBeGreaterThan(0);
  expect(n.root.findAll((x) => x.props.testID === 'training-voice-toggle').length).toBeGreaterThan(0);
});

it('«Pause» pausiert wie die Taste, «Weiter» setzt fort', () => {
  render();
  effect({ kind: 'control', command: { type: 'PAUSE' } });
  expect(mockPause).toHaveBeenCalledWith('owner-1');
  expect(mockSpeak).toHaveBeenLastCalledWith('voiceField.trainingPaused', 'de-CH');
  // Schon pausiert: «Pause» nicht doppelt auslösen
  mockActive = { ...mockActive, paused: true };
  render();
  effect({ kind: 'control', command: { type: 'PAUSE' } });
  expect(mockPause).toHaveBeenCalledTimes(1);
  effect({ kind: 'control', command: { type: 'RESUME' } });
  expect(mockResume).toHaveBeenCalledWith('owner-1');
});

it('«Training beenden» öffnet nur die Rückfrage, beendet nicht', () => {
  render();
  effect({ kind: 'ask_end' });
  expect(mockSetAskingEnd).toHaveBeenCalledWith(true);
  expect(mockPush).not.toHaveBeenCalled();
});

it('«Ja» führt wie die Taste zur Zusammenfassung mit der Dauer', () => {
  render();
  effect({ kind: 'end_confirmed' });
  expect(mockSetAskingEnd).toHaveBeenCalledWith(false);
  expect(mockPush).toHaveBeenCalledWith({ pathname: '/unit/summary', params: { duration: '754' } });
});

it('Rückfrage antippen beendet ebenfalls', () => {
  mockAskingEnd = true;
  const n = render();
  const yes = n.root.findAll((x) => x.props.testID === 'voice-end-confirm-yes')[0];
  act(() => { yes.props.onPress(); });
  expect(mockPush).toHaveBeenCalledWith({ pathname: '/unit/summary', params: { duration: '754' } });
});
