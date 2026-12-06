import React from 'react';
import renderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { Platform } from 'react-native';
import AuthCallback from '../callback';

const mockReplace = jest.fn();
let mockParams: { code?: string; error?: string } = {};
const mockExchange = jest.fn();
const mockGetSession = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: mockReplace }),
  useLocalSearchParams: () => mockParams,
}));
jest.mock('@/lib/supabase', () => ({
  supabase: { auth: { exchangeCodeForSession: (...a: unknown[]) => mockExchange(...a), getSession: () => mockGetSession() } },
}));
jest.mock('@/i18n', () => ({ useT: () => ({ t: (k: string) => k }) }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));

const render = (el: React.ReactElement) => { let t!: ReactTestRenderer; act(() => { t = renderer.create(el); }); return { unmount: () => act(() => t.unmount()), hasText: (txt: string) => t.root.findAll(n => n.props.children === txt).length > 0 }; };
const flush = async () => { await act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); }); };

// Jeder Test nutzt einen eigenen Code, weil eingelöste Codes für die ganze Seite gemerkt werden.
describe('Google-Anmeldung im Browser: auth/callback', () => {
  const os = Platform.OS;
  beforeEach(() => {
    jest.useFakeTimers();
    (Platform as { OS: string }).OS = 'web';
    mockReplace.mockReset(); mockExchange.mockReset(); mockGetSession.mockReset();
  });
  afterEach(() => { (Platform as { OS: string }).OS = os; jest.useRealTimers(); });

  it('löst einen Code nur einmal ein, auch wenn die Seite neu eingehängt wird', async () => {
    mockParams = { code: 'c1' };
    mockExchange.mockResolvedValue({ error: null });
    const first = render(<AuthCallback />);
    await flush();
    first.unmount();
    render(<AuthCallback />);
    await flush();
    act(() => { jest.advanceTimersByTime(15_000); });
    expect(mockExchange).toHaveBeenCalledTimes(1);
    expect(mockReplace).toHaveBeenCalledTimes(1);
    expect(mockReplace).toHaveBeenCalledWith('/(tabs)/home');
  });

  it('Fehler beim Einlösen, aber Anmeldung vorhanden: weiter in den Planer statt zur Anmeldung', async () => {
    mockParams = { code: 'c2' };
    mockExchange.mockResolvedValue({ error: new Error('invalid flow state') });
    mockGetSession.mockResolvedValue({ data: { session: { user: { id: 'u1' } } } });
    render(<AuthCallback />);
    await flush();
    act(() => { jest.advanceTimersByTime(15_000); });
    expect(mockReplace).toHaveBeenCalledTimes(1);
    expect(mockReplace).toHaveBeenCalledWith('/(tabs)/home');
  });

  it('Fehler ohne Anmeldung: Hinweis, dann zurück zur Anmeldung', async () => {
    mockParams = { code: 'c3' };
    mockExchange.mockResolvedValue({ error: new Error('invalid flow state') });
    mockGetSession.mockResolvedValue({ data: { session: null } });
    const view = render(<AuthCallback />);
    await flush();
    expect(view.hasText('invalid flow state')).toBe(true);
    act(() => { jest.advanceTimersByTime(2_600); });
    expect(mockReplace).toHaveBeenCalledWith('/(auth)/login');
  });

  it('verlassene Fehlerseite schickt nicht nachträglich zur Anmeldung', async () => {
    mockParams = { code: 'c4' };
    mockExchange.mockResolvedValue({ error: new Error('x') });
    mockGetSession.mockResolvedValue({ data: { session: null } });
    const view = render(<AuthCallback />);
    await flush();
    view.unmount();
    act(() => { jest.advanceTimersByTime(15_000); });
    expect(mockReplace).not.toHaveBeenCalled();
  });
});
