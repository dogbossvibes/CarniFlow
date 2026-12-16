import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { askWalkNotificationOnce, watchWalkPosition, weatherPosition } from '../androidStart';

const mockWatch = jest.fn();
const mockServices = jest.fn();
const mockLast = jest.fn();
const mockCurrent = jest.fn();
jest.mock('expo-location', () => ({
  watchPositionAsync: (...a: unknown[]) => mockWatch(...a),
  hasServicesEnabledAsync: () => mockServices(),
  Accuracy: { Balanced: 3 },
  getLastKnownPositionAsync: () => mockLast(),
  getCurrentPositionAsync: (o: unknown) => mockCurrent(o),
}));
const mockGet = jest.fn();
const mockRequest = jest.fn();
jest.mock('expo-notifications', () => ({
  getPermissionsAsync: () => mockGet(),
  requestPermissionsAsync: () => mockRequest(),
}));

const realOS = Platform.OS;
const setOS = (os: string) => Object.defineProperty(Platform, 'OS', { value: os, configurable: true });
const options = { timeInterval: 3000, distanceInterval: 5 };
const onLocation = jest.fn();
const sub = { remove: jest.fn() };

beforeEach(() => { [mockWatch, mockServices, mockLast, mockCurrent, mockGet, mockRequest].forEach(m => m.mockReset()); setOS('android'); mockServices.mockResolvedValue(true); });
afterAll(() => setOS(realOS));

describe('watchWalkPosition', () => {
  it('startet normal und fragt nur einmal', async () => {
    mockWatch.mockResolvedValue(sub);
    await expect(watchWalkPosition(options, onLocation)).resolves.toBe(sub);
    expect(mockWatch.mock.calls).toEqual([[options, onLocation]]);
  });
  it('Standortgenauigkeit abgelehnt: startet mit GPS weiter, ohne nochmals zu fragen', async () => {
    mockWatch.mockRejectedValueOnce(new Error('unsatisfied device settings')).mockResolvedValueOnce(sub);
    await expect(watchWalkPosition(options, onLocation)).resolves.toBe(sub);
    expect(mockWatch).toHaveBeenLastCalledWith({ ...options, mayShowUserSettingsDialog: false }, onLocation);
  });
  it('Standort am Gerät ganz aus: Fehler bleibt, kein zweiter Versuch', async () => {
    mockServices.mockResolvedValue(false);
    mockWatch.mockRejectedValue(new Error('aus'));
    await expect(watchWalkPosition(options, onLocation)).rejects.toThrow('aus');
    expect(mockWatch).toHaveBeenCalledTimes(1);
  });
  it('iOS: unverändert, kein zweiter Versuch', async () => {
    setOS('ios');
    mockWatch.mockRejectedValue(new Error('nein'));
    await expect(watchWalkPosition(options, onLocation)).rejects.toThrow('nein');
    expect(mockWatch).toHaveBeenCalledTimes(1);
  });
});

describe('weatherPosition', () => {
  it('nimmt die letzte bekannte Position, ohne neu zu messen', async () => {
    mockLast.mockResolvedValue({ coords: {} });
    await expect(weatherPosition()).resolves.toEqual({ coords: {} });
    expect(mockCurrent).not.toHaveBeenCalled();
  });
  it('ohne letzte Position: misst, aber fragt nie nach der Standortgenauigkeit', async () => {
    mockLast.mockResolvedValue(null);
    mockCurrent.mockResolvedValue({ coords: {} });
    await weatherPosition();
    expect(mockCurrent).toHaveBeenCalledWith({ accuracy: 3, mayShowUserSettingsDialog: false });
  });
});

describe('askWalkNotificationOnce', () => {
  beforeEach(() => AsyncStorage.clear());
  it('fragt genau einmal, auch wenn Android «nie gefragt» als denied meldet', async () => {
    mockGet.mockResolvedValue({ status: 'denied', granted: false, canAskAgain: true });
    await askWalkNotificationOnce();
    await askWalkNotificationOnce();
    expect(mockRequest).toHaveBeenCalledTimes(1);
  });
  it.each([
    ['erlaubt', { granted: true, canAskAgain: true }],
    ['endgültig abgelehnt', { granted: false, canAskAgain: false }],
  ])('fragt nicht, wenn %s', async (_name, perm) => {
    mockGet.mockResolvedValue(perm);
    await askWalkNotificationOnce();
    expect(mockRequest).not.toHaveBeenCalled();
  });
  it('fragt auf iOS nie und wirft bei Fehlern nicht', async () => {
    setOS('ios');
    await askWalkNotificationOnce();
    expect(mockGet).not.toHaveBeenCalled();
    setOS('android');
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    mockGet.mockRejectedValue(new Error('x'));
    await expect(askWalkNotificationOnce()).resolves.toBeUndefined();
  });
});
