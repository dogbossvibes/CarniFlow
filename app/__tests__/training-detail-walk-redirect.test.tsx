import React from 'react';
import { readFileSync } from 'fs';
import { join } from 'path';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { isWalkFeedItem, walkRoute } from '@/features/gassi/feedGuard';

const mockDelete = jest.fn();
const mockUpdate = jest.fn();
const mockRouter = { back: jest.fn(), replace: jest.fn() };
let mockType: string | null = 'gassi';
jest.mock('expo-router', () => ({ useRouter: () => mockRouter, useLocalSearchParams: () => ({ id: 'walk 1', edit: 'true' }) }));
jest.mock('@/services/training', () => ({
  getTrainingSessionById: async () => ({ data: { id: 'walk 1', type: mockType, category: 'IGP', training_type: 'privat', session_date: '2026-12-16', photo_urls: [], audio_urls: [] }, error: null }),
  deleteTrainingSession: (...a: unknown[]) => mockDelete(...a),
  updateTrainingSession: (...a: unknown[]) => mockUpdate(...a),
}));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: 'SafeArea' }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Icon' }));
jest.mock('expo-linear-gradient', () => ({ LinearGradient: 'Gradient' }));
jest.mock('@/components/ui/KeyboardAwareScrollView', () => ({ KeyboardAwareScrollView: 'ScrollView' }));
for (const name of ['DateField', 'AnimatedPressable', 'DogIcon', 'DurationDrumPicker', 'PhotoPicker', 'VideoUpload', 'AudioRecorder']) {
  jest.doMock(`@/components/ui/${name}`, () => ({ [name]: name }));
}
jest.mock('@/features/partners/components/PartnerSportTip', () => ({ PartnerSportTip: 'PartnerSportTip' }));
jest.mock('@/components/ShareSheet', () => ({ ShareSheet: 'ShareSheet' }));
// eslint-disable-next-line @typescript-eslint/no-require-imports
const Screen = require('@/app/training/[id]').default;

let view: ReactTestRenderer;
beforeEach(() => { mockRouter.replace.mockClear(); });
afterEach(() => { act(() => view?.unmount()); });

it('Spaziergang: Trainingsseite leitet auf die Spaziergang-Seite um, ohne Formular', async () => {
  mockType = 'gassi';
  await act(async () => { view = TestRenderer.create(<Screen />); });
  expect(mockRouter.replace).toHaveBeenCalledWith('/gassi/walk%201');
  expect(view.root.findAll(n => (n.type as unknown) === 'ShareSheet' || (n.type as unknown) === 'DurationDrumPicker')).toHaveLength(0);
  expect(mockUpdate).not.toHaveBeenCalled();
  expect(mockDelete).not.toHaveBeenCalled();
});
it('normales Training bleibt auf der Trainingsseite', async () => {
  mockType = null;
  await act(async () => { view = TestRenderer.create(<Screen />); });
  expect(mockRouter.replace).not.toHaveBeenCalled();
});
it('Startseite: Spaziergang öffnet /gassi, ohne Wischen, Bearbeiten und Löschen', () => {
  expect(isWalkFeedItem({ sessionType: 'gassi' })).toBe(true);
  expect(isWalkFeedItem({ sessionType: null })).toBe(false);
  expect(walkRoute('w1')).toBe('/gassi/w1');
  const home = readFileSync(join(process.cwd(), 'app/(tabs)/home.tsx'), 'utf8');
  expect(home).toMatch(/isWalkFeedItem\(item\)\)\s+router\.push\(walkRoute\(item\.id\)/);
  expect(home).toContain('enabled={!isWalkFeedItem(item)}');
  expect(home).toContain('.filter(a => a.key === "open" || !isWalkFeedItem(item))');
});
