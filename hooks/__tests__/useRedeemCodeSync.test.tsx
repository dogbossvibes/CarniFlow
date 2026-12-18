import React from 'react';
import { AppState } from 'react-native';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { REDEEM_MAX_CHECKS, REDEEM_RETRY_MS, useRedeemCodeSync } from '../useRedeemCodeSync';

const mockStore = jest.fn();
const mockActivate = jest.fn();
let mockCurrent = true;
let mockStoreEvent: () => void = () => {};
const mockOff = jest.fn();
jest.mock('@/lib/purchases', () => ({
  getCurrentStoreSubscription: (...a: unknown[]) => mockStore(...a),
  isPurchaseAccountCurrent: () => mockCurrent,
  onStoreSubscriptionUpdate: (cb: () => void) => { mockStoreEvent = cb; return mockOff; },
}));
jest.mock('@/services/subscriptionService', () => ({ activatePlan: (...a: unknown[]) => mockActivate(...a) }));

const none = { ok: true, plan: null, tier: null, expiration: null };
const active = { ok: true, plan: 'active', tier: 'pro', expiration: '2027-03-18' };
const onConfirmed = jest.fn();
const onPending = jest.fn();
let api: ReturnType<typeof useRedeemCodeSync>;
let appState: (s: string) => void = () => {};
let tree: ReactTestRenderer;
function Probe() {
  const value = useRedeemCodeSync({ uid: 'u1', onConfirmed, onPending });
  React.useEffect(() => { api = value; });
  return null;
}
const front = () => act(async () => { appState('active'); });

beforeEach(() => {
  jest.useFakeTimers();
  mockCurrent = true;
  for (const m of [onConfirmed, onPending, mockOff]) m.mockReset();
  mockStore.mockReset().mockResolvedValue(none);
  mockActivate.mockReset().mockResolvedValue({ error: null, plan: 'active' });
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((_e: string, cb: (s: string) => void) => { appState = cb; return { remove: jest.fn() }; }) as never);
  act(() => { tree = TestRenderer.create(<Probe />); });
});
afterEach(() => { act(() => tree.unmount()); jest.restoreAllMocks(); jest.useRealTimers(); });

it('ohne geöffnetes Einlöse-Fenster passiert nichts', async () => {
  await front(); await act(async () => { mockStoreEvent(); });
  expect(mockStore).not.toHaveBeenCalled();
});
it('eingelöst: Server bestätigt, genau eine Meldung', async () => {
  api.arm('u1', none as never);
  mockStore.mockResolvedValue(active);
  await act(async () => { mockStoreEvent(); });
  await front();
  expect(mockActivate).toHaveBeenCalledTimes(1);
  expect(mockActivate).toHaveBeenCalledWith({ userId: 'u1', plan: 'active', periodEndsAt: '2027-03-18' });
  expect(onConfirmed).toHaveBeenCalledTimes(1);
  expect(onConfirmed).toHaveBeenCalledWith('active');
});
it('Store braucht einen Moment: zweite Nachfrage findet das Abo', async () => {
  api.arm('u1', none as never);
  await front();
  expect(onConfirmed).not.toHaveBeenCalled();
  mockStore.mockResolvedValue(active);
  await act(async () => { jest.advanceTimersByTime(REDEEM_RETRY_MS); });
  expect(onConfirmed).toHaveBeenCalledTimes(1);
});
it('abgebrochen oder gleicher Stand: still, nichts wird aktiviert', async () => {
  api.arm('u1', active as never);
  mockStore.mockResolvedValue(active);
  await front(); await act(async () => { jest.advanceTimersByTime(REDEEM_RETRY_MS); });
  expect(mockActivate).not.toHaveBeenCalled();
  expect(onConfirmed).not.toHaveBeenCalled();
  expect(onPending).not.toHaveBeenCalled();
});
it('abgebrochen, aber Abo verlängert sich (neues Ablaufdatum): keine Erfolgsmeldung', async () => {
  api.arm('u1', active as never);
  mockStore.mockResolvedValue({ ...active, expiration: '2027-04-18' });
  await act(async () => { mockStoreEvent(); });
  await front(); await act(async () => { jest.advanceTimersByTime(REDEEM_RETRY_MS); });
  expect(mockActivate).not.toHaveBeenCalled();
  expect(onConfirmed).not.toHaveBeenCalled();
});
it('nach Rückkehr ohne neuen Stand: keine weiteren Rückkehr-Nachfragen, späte Store-Meldung zählt noch', async () => {
  api.arm('u1', none as never);
  await front(); await act(async () => { jest.advanceTimersByTime(REDEEM_RETRY_MS); });
  expect(mockStore).toHaveBeenCalledTimes(2);
  await front();
  expect(mockStore).toHaveBeenCalledTimes(2);
  mockStore.mockResolvedValue(active);
  await act(async () => { mockStoreEvent(); });
  expect(mockActivate).toHaveBeenCalledTimes(1);
  expect(onConfirmed).toHaveBeenCalledWith('active');
});
it('Store-Meldung während laufender Nachfrage wird nachgeholt', async () => {
  api.arm('u1', none as never);
  let release!: (v: unknown) => void;
  mockStore.mockImplementationOnce(() => new Promise(r => { release = r; }));
  await act(async () => { appState('active'); });
  mockStore.mockResolvedValue(active);
  await act(async () => { mockStoreEvent(); });
  expect(mockStore).toHaveBeenCalledTimes(1);
  await act(async () => { release(none); });
  expect(mockStore).toHaveBeenCalledTimes(2);
  expect(onConfirmed).toHaveBeenCalledTimes(1);
});
it('Trainer statt Active ist ein neuer Plan', async () => {
  api.arm('u1', active as never);
  mockStore.mockResolvedValue({ ...active, plan: 'trainer' });
  await front();
  expect(mockActivate).toHaveBeenCalledWith(expect.objectContaining({ plan: 'trainer' }));
});
it('Server-Bestätigung offen: Hinweis statt Erfolg', async () => {
  mockActivate.mockResolvedValue({ error: 'SUBSCRIPTION_SYNC_PENDING', pending: true });
  api.arm('u1', none as never);
  mockStore.mockResolvedValue(active);
  await front();
  expect(onPending).toHaveBeenCalledTimes(1);
  expect(onConfirmed).not.toHaveBeenCalled();
});
it('Kontowechsel: nichts wird aktiviert', async () => {
  api.arm('u1', none as never);
  mockStore.mockImplementation(async () => { mockCurrent = false; return active; });
  await front();
  expect(mockActivate).not.toHaveBeenCalled();
});
it('fragt höchstens begrenzt oft nach und meldet sich beim Verlassen ab', async () => {
  api.arm('u1', none as never);
  for (let i = 0; i < REDEEM_MAX_CHECKS + 4; i++) await act(async () => { mockStoreEvent(); });
  expect(mockStore).toHaveBeenCalledTimes(REDEEM_MAX_CHECKS);
  act(() => tree.unmount());
  expect(mockOff).toHaveBeenCalled();
  act(() => { tree = TestRenderer.create(<Probe />); });
});
