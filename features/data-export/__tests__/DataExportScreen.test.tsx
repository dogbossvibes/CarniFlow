// Regression (Review Charge 58): Wirft die Datei-Funktion des Geräts beim Anlegen
// der Ziel-Datei, muss der Bildschirm den Fehler zeigen und darf nicht auf
// «wird erstellt» stehen bleiben.
import React from 'react';
import renderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { Text } from 'react-native';

const mockCreateTarget = jest.fn();
const mockDeactivate = jest.fn();

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'de-CH' } }),
}));
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual('react-native');
  return { SafeAreaView: View };
});
jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
jest.mock('expo-keep-awake', () => ({
  activateKeepAwakeAsync: jest.fn(() => Promise.resolve()),
  deactivateKeepAwake: (...args: unknown[]) => mockDeactivate(...args),
}));
jest.mock('@/components/ui/AnyvoButton', () => {
  const { Text: T } = jest.requireActual('react-native');
  return { AnyvoButton: (p: { label: string; onPress?: () => void; disabled?: boolean }) => <T testID={`btn-${p.label}`} onPress={p.disabled ? undefined : p.onPress}>{p.label}</T> };
});
jest.mock('@/features/contacts/ContactScreenHeader', () => ({ ContactScreenHeader: () => null }));
jest.mock('@/features/home-zone/store', () => ({ loadHomeZones: jest.fn(() => Promise.resolve([])) }));
jest.mock('@/hooks/useSession', () => ({ useSession: () => ({ user: { id: 'u1', email: null } }) }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('../cooldown', () => ({
  cooldownUntil: jest.fn(() => Promise.resolve(null)),
  markExportFinished: jest.fn(() => Promise.resolve()),
}));
jest.mock('../exportPlatform', () => ({
  createTarget: (...args: unknown[]) => mockCreateTarget(...args),
  listOwnFiles: jest.fn(),
  openStorageFile: jest.fn(),
  pruneOldExports: jest.fn(),
  readLocal: jest.fn(),
  shareExport: jest.fn(),
  SHARE_KIND: 'share',
}));

import DataExportScreen from '../DataExportScreen';

let tree: ReactTestRenderer;
afterEach(() => { act(() => tree.unmount()); });
const text = () => tree.root.findAllByType(Text).map(n => [n.props.children].flat(3).join('')).join('\n');
const flush = () => act(async () => { await new Promise(r => setTimeout(r, 0)); });

describe('DataExportScreen — Fehler beim Anlegen der Ziel-Datei', () => {
  beforeEach(() => { mockCreateTarget.mockReset(); mockDeactivate.mockReset(); });

  it('zeigt den Fehler statt auf «wird erstellt» zu bleiben', async () => {
    mockCreateTarget.mockImplementation(() => { throw new Error('File API nicht verfügbar'); });
    act(() => { tree = renderer.create(<DataExportScreen />); });
    await flush();   // Heimzonen geladen → Start-Knopf aktiv
    const start = tree.root.findAll(n => n.props.testID === 'btn-start' && typeof n.props.onPress === 'function')[0];
    await act(async () => { await start.props.onPress(); });
    await flush();
    expect(mockCreateTarget).toHaveBeenCalledTimes(1);
    expect(text()).toContain('failed');
    expect(text()).not.toContain('phaseData');
    // Start-Knopf ist wieder da (Zustand «Fehler», nicht «wird erstellt»).
    expect(tree.root.findAll(n => n.props.testID === 'btn-start').length).toBeGreaterThan(0);
    // Bildschirm-Wachhalten wird auch im Fehlerfall wieder gelöst.
    expect(mockDeactivate).toHaveBeenCalled();
  });
});
