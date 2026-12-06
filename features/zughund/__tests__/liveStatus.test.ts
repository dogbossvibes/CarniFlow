// Sperrbildschirm/Benachrichtigung: nur Anzeige, best-effort, fragt nie nach Berechtigung.
const mockLA = { startActivity: jest.fn((..._a: unknown[]) => 'act-1'), updateActivity: jest.fn(), stopActivity: jest.fn() };
jest.mock('expo-live-activity', () => mockLA);
let mockGranted = true;
const mockN = {
  AndroidImportance: { LOW: 2 }, AndroidNotificationPriority: { LOW: 'low' },
  getPermissionsAsync: jest.fn(async () => ({ granted: mockGranted, status: mockGranted ? 'granted' : 'denied' })),
  requestPermissionsAsync: jest.fn(),
  setNotificationChannelAsync: jest.fn(async () => null),
  scheduleNotificationAsync: jest.fn(async (..._a: unknown[]) => 'zughund-live'),
  dismissNotificationAsync: jest.fn(async () => undefined),
};
jest.mock('expo-notifications', () => mockN);

import { Platform } from 'react-native';

function load(os: 'ios' | 'android') {
  Object.defineProperty(Platform, 'OS', { configurable: true, get: () => os });
  let mod!: typeof import('../liveStatus');
  jest.isolateModules(() => { mod = require('../liveStatus'); });
  return mod;
}
const text = { title: 'Canicross · Yam', subtitle: '2,37 km · 12:19 · 5:12 /km' };

beforeEach(() => { jest.clearAllMocks(); mockGranted = true; });

it('iOS: startet eine Live-Aktivität, aktualisiert gedrosselt und beendet sie', async () => {
  const m = load('ios');
  await m.startLiveStatus(text, 'Kanal');
  expect(mockLA.startActivity).toHaveBeenCalledWith(text, expect.objectContaining({ backgroundColor: '#0F1115' }));
  await m.updateLiveStatus({ ...text, subtitle: 'neu' }, 'Kanal');
  expect(mockLA.updateActivity).not.toHaveBeenCalled();          // innerhalb der Drossel
  await m.updateLiveStatus({ ...text, subtitle: 'neu' }, 'Kanal', true);
  expect(mockLA.updateActivity).toHaveBeenCalledWith('act-1', { ...text, subtitle: 'neu' });
  await m.stopLiveStatus();
  expect(mockLA.stopActivity).toHaveBeenCalledWith('act-1', expect.objectContaining({ title: text.title }));
  expect(mockN.scheduleNotificationAsync).not.toHaveBeenCalled();
});

it('Android: stille, laufende Benachrichtigung mit fester Kennung im eigenen Kanal', async () => {
  const m = load('android');
  await m.startLiveStatus(text, 'Zughund-Lauf live');
  expect(mockN.setNotificationChannelAsync).toHaveBeenCalledWith('zughund-live', expect.objectContaining({ name: 'Zughund-Lauf live', importance: 2, enableVibrate: false }));
  expect(mockN.scheduleNotificationAsync).toHaveBeenCalledWith(expect.objectContaining({
    identifier: 'zughund-live',
    content: expect.objectContaining({ title: text.title, body: text.subtitle, sticky: true, autoDismiss: false, sound: false }),
    trigger: { channelId: 'zughund-live' },
  }));
  await m.updateLiveStatus({ ...text, subtitle: 'neu' }, 'Zughund-Lauf live', true);
  expect(mockN.scheduleNotificationAsync).toHaveBeenLastCalledWith(expect.objectContaining({ identifier: 'zughund-live', content: expect.objectContaining({ body: 'neu' }) }));
  await m.stopLiveStatus();
  expect(mockN.dismissNotificationAsync).toHaveBeenCalledWith('zughund-live');
  expect(mockLA.startActivity).not.toHaveBeenCalled();
});

it('Android ohne Berechtigung: nichts anzeigen, nie nachfragen', async () => {
  mockGranted = false;
  const m = load('android');
  await m.startLiveStatus(text, 'Kanal');
  await m.updateLiveStatus(text, 'Kanal', true);
  expect(mockN.scheduleNotificationAsync).not.toHaveBeenCalled();
  expect(mockN.requestPermissionsAsync).not.toHaveBeenCalled();
  await m.stopLiveStatus();
  expect(mockN.dismissNotificationAsync).not.toHaveBeenCalled();
});

it('Fehler im nativen Modul werfen nie bis zum Lauf', async () => {
  mockN.scheduleNotificationAsync.mockRejectedValueOnce(new Error('boom'));
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  const m = load('android');
  await expect(m.startLiveStatus(text, 'Kanal')).resolves.toBeUndefined();
  warn.mockRestore();
});
