import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { Text } from 'react-native';

const mockPick = jest.fn();
const mockToast = jest.fn();
const mockSave = jest.fn();

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ id: 'dog-1' }),
  useRouter: () => ({ back: jest.fn(), push: jest.fn() }),
}));
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual('react-native');
  return { SafeAreaView: ({ children }: { children?: React.ReactNode }) => <View>{children}</View> };
});
jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
jest.mock('expo-document-picker', () => ({ getDocumentAsync: (...a: unknown[]) => mockPick(...a) }));
jest.mock('@/components/ui/KeyboardAwareScrollView', () => {
  const { View } = jest.requireActual('react-native');
  return { KeyboardAwareScrollView: ({ children }: { children?: React.ReactNode }) => <View>{children}</View> };
});
jest.mock('@/components/ui/DateField', () => ({ DateField: () => null }));
jest.mock('@/components/ui/AnyvoButton', () => ({ AnyvoButton: () => null }));
jest.mock('@/components/ui/Toast', () => ({ useToast: () => ({ showToast: mockToast, toast: null }) }));
jest.mock('@/services/dogDocumentSave', () => ({ saveDogDocument: (...a: unknown[]) => mockSave(...a) }));
jest.mock('@/lib/haptics', () => ({ haptic: { error: jest.fn(), success: jest.fn() } }));
jest.mock('@/i18n', () => ({ useT: () => ({ t: (k: string, p?: Record<string, unknown>) => (p ? `${k} ${JSON.stringify(p)}` : k) }) }));

import DogDocumentEditor from '@/app/dog-document/[id]';

let tree: ReactTestRenderer;
const texts = () => tree.root.findAllByType(Text).map(n => [n.props.children].flat().join(''));
async function pick(asset: object) {
  mockPick.mockResolvedValue({ canceled: false, assets: [asset] });
  await act(async () => { tree = TestRenderer.create(<DogDocumentEditor />); });
  const btn = tree.root.findAll(n => typeof n.props.onPress === 'function' && n.findAllByType(Text).some(t => t.props.children === 'dog.selectPdfOrImage'))[0];
  await act(async () => { await btn.props.onPress(); });
}

beforeEach(() => jest.clearAllMocks());

describe('Hunde-Dokument wählen', () => {
  it('PDF bis 10 MB wird übernommen', async () => {
    await pick({ uri: 'file:///i.pdf', name: 'Impfpass.pdf', mimeType: 'application/pdf', size: 2_000_000 });
    expect(mockToast).not.toHaveBeenCalled();
    expect(texts()).toContain('Impfpass.pdf');
  });
  it('fehlender Typ: Dateiendung zählt', async () => {
    await pick({ uri: 'file:///i.pdf', name: 'Impfpass.pdf', mimeType: null, size: 100 });
    expect(mockToast).not.toHaveBeenCalled();
    expect(texts()).toContain('Impfpass.pdf');
  });
  it('über 10 MB: klare Meldung, Datei nicht übernommen', async () => {
    await pick({ uri: 'file:///g.pdf', name: 'Gross.pdf', mimeType: 'application/pdf', size: 25 * 1024 * 1024 });
    expect(mockToast).toHaveBeenCalledWith('dog.documentTooLarge {"mb":10}');
    expect(texts()).not.toContain('Gross.pdf');
    expect(texts()).toContain('dog.selectPdfOrImage');
  });
  it('GIF: Meldung zum Format', async () => {
    await pick({ uri: 'file:///a.gif', name: 'a.gif', mimeType: 'image/gif', size: 100 });
    expect(mockToast).toHaveBeenCalledWith('dog.documentTypeUnsupported');
  });
});
