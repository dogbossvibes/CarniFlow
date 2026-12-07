const mockInit = jest.fn();
const mockClose = jest.fn(async () => {});
const mockCapture = jest.fn();
const mockScope = { setTag: jest.fn(), setExtras: jest.fn() };
jest.mock('@sentry/react-native', () => ({
  init: (...a: unknown[]) => mockInit(...a),
  close: () => mockClose(),
  captureException: (...a: unknown[]) => mockCapture(...a),
  withScope: (fn: (s: typeof mockScope) => void) => fn(mockScope),
}));
const mockStore: Record<string, string> = {};
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: async (k: string) => mockStore[k] ?? null,
  setItem: async (k: string, v: string) => { mockStore[k] = v; },
}));

type Mon = typeof import('@/lib/monitoring');
function load(): Mon {
  let mod!: Mon;
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- frische Modulinstanz je Test
  jest.isolateModules(() => { mod = require('@/lib/monitoring'); });
  return mod;
}

beforeEach(() => {
  jest.clearAllMocks();
  for (const k of Object.keys(mockStore)) delete mockStore[k];
  process.env.EXPO_PUBLIC_SENTRY_DSN = 'https://key@example.invalid/1';
});

describe('monitoring', () => {
  it('initialisiert ohne personenbezogene Zusatzdaten', async () => {
    const m = load();
    await m.initMonitoring();
    expect(mockInit).toHaveBeenCalledTimes(1);
    const opts = mockInit.mock.calls[0][0];
    expect(opts).toMatchObject({ sendDefaultPii: false, attachScreenshot: false, attachViewHierarchy: false, tracesSampleRate: 0 });
    // Filter läuft vor dem Senden
    expect(opts.beforeSend({ user: { id: 'u' }, message: 'a@b.ch' })).toEqual({ message: '[email]' });
    expect(opts.beforeBreadcrumb({ category: 'console', message: 'x' })).toBeNull();
  });

  it('startet im Browser nie (kein Schalter, Datenschutz nennt nur die App)', async () => {
    const { Platform } = jest.requireActual('react-native') as typeof import('react-native');
    const before = Platform.OS;
    Object.defineProperty(Platform, 'OS', { configurable: true, get: () => 'web' });
    try {
      const m = load();
      await m.initMonitoring();
      expect(mockInit).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(Platform, 'OS', { configurable: true, get: () => before });
    }
  });

  it('startet nicht ohne Sentry-Adresse', async () => {
    delete process.env.EXPO_PUBLIC_SENTRY_DSN;
    const m = load();
    await m.initMonitoring();
    expect(mockInit).not.toHaveBeenCalled();
  });

  it('startet nicht, wenn Absturzberichte abgeschaltet sind', async () => {
    mockStore.crash_reporting_enabled = 'false';
    const m = load();
    await m.initMonitoring();
    expect(mockInit).not.toHaveBeenCalled();
  });

  it('Abschalten verwirft sofort auch bereits erfasste Berichte', async () => {
    const m = load();
    await m.initMonitoring();
    const { beforeSend } = mockInit.mock.calls[0][0];
    const pending = m.setCrashReportingEnabled(false);
    expect(beforeSend({ message: 'x' })).toBeNull();   // vor jedem await wirksam
    await pending;
    expect(mockClose).toHaveBeenCalled();
    m.captureError(new Error('nach Opt-out'));
    expect(mockCapture).not.toHaveBeenCalled();
  });

  it('meldet behandelte Fehler je Bereich gedrosselt und mit bereinigten Zusatzdaten', async () => {
    const m = load();
    await m.initMonitoring();
    m.captureError(new Error('a'), { scope: 'sync:run', note: 'a@b.ch' });
    m.captureError(new Error('b'), { scope: 'sync:run' });
    expect(mockCapture).toHaveBeenCalledTimes(1);
    expect(mockScope.setTag).toHaveBeenCalledWith('anyvo.scope', 'sync:run');
    expect(mockScope.setExtras).toHaveBeenCalledWith({ scope: 'sync:run', note: '[email]' });
    m.captureError(new Error('c'));          // ohne Bereich: nicht gedrosselt
    m.captureError(new Error('d'));
    expect(mockCapture).toHaveBeenCalledTimes(3);
  });

  it('wirft nie, auch wenn das SDK beim Melden scheitert', async () => {
    const m = load();
    await m.initMonitoring();
    mockCapture.mockImplementationOnce(() => { throw new Error('sdk kaputt'); });
    expect(() => m.captureError(new Error('x'))).not.toThrow();
  });
});
