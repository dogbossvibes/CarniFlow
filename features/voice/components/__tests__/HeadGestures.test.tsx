import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import type { HeadMotionSample } from '@/modules/anyvo-head-gestures';
import { VoiceControlCard, VoiceEndConfirm } from '../FieldVoiceUi';
import { useHeadGesturePrefStore } from '@/features/voice/hooks/useHeadGestures';

// jest.mock wird von Babel vor die Imports gehoben.

// Natives Modul simulieren (so wie es im neuen Build da wäre).
const mockState = {
  supported: true,
  auth: 'authorized' as 'authorized' | 'denied' | 'notDetermined',
  connected: true as boolean | null,
  listeners: [] as ((s: HeadMotionSample) => void)[],
  started: 0,
  stopped: 0,
  requested: 0,
};
jest.mock('@/modules/anyvo-head-gestures', () => ({
  isHeadGesturesSupported: () => mockState.supported,
  getHeadAuthorizationStatus: () => mockState.auth,
  getHeadphonesConnected: () => mockState.connected,
  watchHeadphoneConnection: () => undefined,
  requestHeadAccess: async () => { mockState.requested++; return mockState.auth; },
  startHeadMotion: async () => { mockState.started++; return true; },
  stopHeadMotion: async () => { mockState.stopped++; },
  addHeadMotionListener: (cb: (s: HeadMotionSample) => void) => {
    mockState.listeners.push(cb);
    return { remove: () => { mockState.listeners = mockState.listeners.filter(l => l !== cb); } };
  },
  addHeadphoneConnectionListener: () => ({ remove: () => undefined }),
}));


const RAD = Math.PI / 180;
function emit(t: number, pitchDeg: number, yawDeg = 0) {
  for (const l of [...mockState.listeners]) l({ t, pitch: pitchDeg * RAD, yaw: yawDeg * RAD, roll: 0 });
}
function twoNods() {
  let t = 1000;
  for (const p of [0, 0, -9, -18, -9, 0, 0, -9, -18, -9, 0, 0]) { emit(t, p); t += 100; }
}
type Found = { props: Record<string, (v?: unknown) => void> };
const byId = (tree: ReactTestRenderer, id: string) =>
  (tree.root as unknown as { findByProps: (p: object) => Found }).findByProps({ testID: id });
const has = (tree: ReactTestRenderer, id: string) =>
  (tree.root as unknown as { findAllByProps: (p: object) => unknown[] }).findAllByProps({ testID: id }).length > 0;

beforeEach(() => {
  Object.assign(mockState, { supported: true, auth: 'authorized', connected: true, listeners: [], started: 0, stopped: 0, requested: 0 });
  useHeadGesturePrefStore.setState({ wanted: true });
  jest.useFakeTimers();
});
afterEach(() => jest.useRealTimers());

describe('Kopfgesten: Rückfrage', () => {
  it('zweimal nicken beendet (onConfirm), Kopfbewegung wird danach gestoppt', async () => {
    const onConfirm = jest.fn(), onCancel = jest.fn();
    let tree!: ReactTestRenderer;
    await act(async () => { tree = TestRenderer.create(<VoiceEndConfirm visible title="Fährte beenden?" onConfirm={onConfirm} onCancel={onCancel} />); });
    expect(mockState.started).toBe(1);
    expect(JSON.stringify(tree.toJSON())).toContain('Nod twice');
    expect(has(tree, 'voice-end-head-hint')).toBe(true);
    act(() => twoNods());
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onCancel).not.toHaveBeenCalled();
    await act(async () => { tree.update(<VoiceEndConfirm visible={false} title="x" onConfirm={onConfirm} onCancel={onCancel} />); });
    expect(mockState.stopped).toBe(1);
    act(() => tree.unmount());
  });

  it('nach dem ersten Nicken: Hinweis «noch einmal nicken», noch nicht beendet', async () => {
    const onConfirm = jest.fn();
    let tree!: ReactTestRenderer;
    await act(async () => { tree = TestRenderer.create(<VoiceEndConfirm visible title="x" onConfirm={onConfirm} onCancel={jest.fn()} />); });
    act(() => { let t = 1000; for (const p of [0, 0, -9, -18, -9, 0, 0]) { emit(t, p); t += 100; } });
    expect(onConfirm).not.toHaveBeenCalled();
    expect(JSON.stringify(tree.toJSON())).toContain('nod once more');
    act(() => tree.unmount());
  });

  it('Kopf schütteln = Weitermachen (onCancel)', async () => {
    const onConfirm = jest.fn(), onCancel = jest.fn();
    let tree!: ReactTestRenderer;
    await act(async () => { tree = TestRenderer.create(<VoiceEndConfirm visible title="x" onConfirm={onConfirm} onCancel={onCancel} />); });
    act(() => { let t = 1000; for (const y of [0, 0, 10, 20, 0, -20, -10, 0, 0]) { emit(t, 0, y); t += 100; } });
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
    act(() => tree.unmount());
  });

  it('Schalter aus: kein Start, alter Text', async () => {
    useHeadGesturePrefStore.setState({ wanted: false });
    let tree!: ReactTestRenderer;
    await act(async () => { tree = TestRenderer.create(<VoiceEndConfirm visible title="x" onConfirm={jest.fn()} onCancel={jest.fn()} />); });
    expect(mockState.started).toBe(0);
    expect(has(tree, 'voice-end-head-hint')).toBe(false);
    expect(JSON.stringify(tree.toJSON())).toContain('Say «Ja» or press and hold End');
    act(() => tree.unmount());
  });

  it('Erlaubnis noch offen: kein Start in der Rückfrage (kein iOS-Dialog mittendrin)', async () => {
    mockState.auth = 'notDetermined';
    let tree!: ReactTestRenderer;
    await act(async () => { tree = TestRenderer.create(<VoiceEndConfirm visible title="x" onConfirm={jest.fn()} onCancel={jest.fn()} />); });
    expect(mockState.started).toBe(0);
    expect(mockState.requested).toBe(0);
    act(() => tree.unmount());
  });

  it('Rückfrage unsichtbar: Kopfbewegung wird nicht gelesen', async () => {
    let tree!: ReactTestRenderer;
    await act(async () => { tree = TestRenderer.create(<VoiceEndConfirm visible={false} title="x" onConfirm={jest.fn()} onCancel={jest.fn()} />); });
    expect(mockState.started).toBe(0);
    act(() => tree.unmount());
  });
});

describe('Kopfgesten: Schalter in der Sprachsteuerungs-Karte', () => {
  it('nur sichtbar, wenn die Sprachsteuerung an ist', async () => {
    let tree!: ReactTestRenderer;
    await act(async () => { tree = TestRenderer.create(<VoiceControlCard mode="lay" value={false} onChange={jest.fn()} />); });
    expect(has(tree, 'head-gesture-row')).toBe(false);
    await act(async () => { tree.update(<VoiceControlCard mode="lay" value onChange={jest.fn()} />); });
    expect(has(tree, 'head-gesture-row')).toBe(true);
    const text = JSON.stringify(tree.toJSON());
    expect(text).toContain('Head gestures');
    expect(text).toContain('Nod twice = Yes');
    act(() => tree.unmount());
  });

  it('ohne Modul im Build: kein Schalter', async () => {
    mockState.supported = false;
    let tree!: ReactTestRenderer;
    await act(async () => { tree = TestRenderer.create(<VoiceControlCard mode="lay" value onChange={jest.fn()} />); });
    expect(has(tree, 'head-gesture-row')).toBe(false);
    act(() => tree.unmount());
  });

  it('Einschalten fragt nach der Erlaubnis; abgelehnt → wieder aus mit Hinweis', async () => {
    useHeadGesturePrefStore.setState({ wanted: false });
    mockState.auth = 'denied';
    let tree!: ReactTestRenderer;
    await act(async () => { tree = TestRenderer.create(<VoiceControlCard mode="run" value onChange={jest.fn()} />); });
    await act(async () => { byId(tree, 'head-gesture-row-switch').props.onValueChange(true); });
    expect(mockState.requested).toBe(1);
    expect(useHeadGesturePrefStore.getState().wanted).toBe(false);
    expect(JSON.stringify(tree.toJSON())).toContain('Motion & Fitness');
    act(() => tree.unmount());
  });
});
