// Schlägt eine lokale DB-Migration fehl, muss der Fehler an das Monitoring gehen
// (lokale DB = Offline-Kundendaten) und weiterhin geworfen werden (kein stilles Weiterlaufen).
import { MIGRATIONS } from '../migrations';
import { getLocalDb } from '../client';

const mockCaptureError = jest.fn();
jest.mock('@/lib/monitoring', () => ({ captureError: (...args: unknown[]) => mockCaptureError(...args) }));
jest.mock('@react-native-async-storage/async-storage', () => jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('expo-application', () => ({ nativeApplicationVersion: '1.0.6', nativeBuildVersion: '57' }));
jest.mock('expo-device', () => ({ modelName: 'Synthetic Phone', osVersion: '26.0' }));
jest.mock('expo-updates', () => ({ isEnabled: false }));
jest.mock('@/features/tracking/storage/gpsCapture', () => ({ wipeGpsCaptures: jest.fn(async () => {}), deleteGpsCaptures: jest.fn(async () => {}) }));

const mockFailure = new Error('synthetic migration failure');
jest.mock('expo-sqlite', () => ({ openDatabaseAsync: async () => ({
  // PRAGMA und die Versions-Tabelle laufen durch, jede echte Migration schlägt fehl.
  execAsync: async (sql: string) => {
    if (sql.startsWith('PRAGMA') || sql.startsWith('create table if not exists local_schema_migrations')) return;
    throw mockFailure;
  },
  getAllAsync: async () => [],
  getFirstAsync: async () => null,
  runAsync: async () => ({}),
  withTransactionAsync: async (action: () => Promise<void>) => { await action(); },
}) }));

it('meldet eine fehlgeschlagene Migration mit Version als Scope und wirft weiter', async () => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  await expect(getLocalDb()).rejects.toBe(mockFailure);
  expect(mockCaptureError).toHaveBeenCalledTimes(1);
  expect(mockCaptureError).toHaveBeenCalledWith(mockFailure, { scope: `local-db-migration:${MIGRATIONS[0].version}` });
});
