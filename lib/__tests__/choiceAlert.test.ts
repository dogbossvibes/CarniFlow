import { Alert, Platform, type AlertButton } from 'react-native';
import { showChoiceAlert } from '@/lib/choiceAlert';

jest.mock('@/i18n', () => ({ translate: (k: string) => k }));

type Call = [string, string | undefined, AlertButton[], { cancelable?: boolean; onDismiss?: () => void }?];

describe('showChoiceAlert', () => {
  const originalOS = Platform.OS;
  let spy: jest.SpyInstance;
  beforeEach(() => { spy = jest.spyOn(Alert, 'alert').mockImplementation(() => {}); });
  afterEach(() => { spy.mockRestore(); Object.defineProperty(Platform, 'OS', { value: originalOS }); });
  const setOS = (os: string) => Object.defineProperty(Platform, 'OS', { value: os });
  const last = () => spy.mock.calls[spy.mock.calls.length - 1] as Call;
  const press = (label: string) => last()[2].find(b => b.text === label)!.onPress!();

  const buttons = (n: number, onPick: (i: number) => void, onCancel = jest.fn()): AlertButton[] => [
    ...Array.from({ length: n }, (_, i) => ({ text: `B${i + 1}`, onPress: () => onPick(i + 1) })),
    { text: 'Abbrechen', style: 'cancel' as const, onPress: onCancel },
  ];

  it('iOS: unverändert ein Alert mit allen Knöpfen', () => {
    setOS('ios');
    showChoiceAlert('T', 'M', buttons(5, jest.fn()));
    expect(spy).toHaveBeenCalledTimes(1);
    expect(last()[2]).toHaveLength(6);
  });

  it('Android mit ≤ 3 Knöpfen: unverändert', () => {
    setOS('android');
    showChoiceAlert('T', 'M', buttons(2, jest.fn()));
    expect(spy).toHaveBeenCalledTimes(1);
    expect(last()[2].map(b => b.text)).toEqual(['B1', 'B2', 'Abbrechen']);
  });

  it('Android: nie mehr als 3 Knöpfe, jede Wahl erreichbar, Abbrechen auf der letzten Seite', () => {
    setOS('android');
    const picked: number[] = [];
    for (const n of [3, 4, 5, 7]) {
      for (let target = 1; target <= n; target++) {
        spy.mockClear();
        showChoiceAlert('T', 'M', buttons(n, i => picked.push(i)));
        while (!last()[2].some(b => b.text === `B${target}`)) press('common.more');
        for (const call of spy.mock.calls as Call[]) {
          expect(call[2].length).toBeLessThanOrEqual(3);
          expect(call[3]?.cancelable).toBe(true);
        }
        press(`B${target}`);
        expect(picked[picked.length - 1]).toBe(target);
      }
      spy.mockClear();
      showChoiceAlert('T', 'M', buttons(n, jest.fn()));
      while (last()[2].some(b => b.text === 'common.more')) press('common.more');
      expect(last()[2].map(b => b.text)).toContain('Abbrechen');
    }
  });

  it('Android: Zurück-Taste/daneben tippen wirkt wie Abbrechen', () => {
    setOS('android');
    const onCancel = jest.fn();
    showChoiceAlert('T', 'M', buttons(4, jest.fn(), onCancel));
    last()[3]!.onDismiss!();
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('Android ohne Abbrechen-Knopf: 4 Knöpfe → 2 + Mehr, dann 2', () => {
    setOS('android');
    showChoiceAlert('T', undefined, [1, 2, 3, 4].map(i => ({ text: `B${i}`, onPress: jest.fn() })));
    expect(last()[2].map(b => b.text)).toEqual(['B1', 'B2', 'common.more']);
    press('common.more');
    expect(last()[2].map(b => b.text)).toEqual(['B3', 'B4']);
  });
});
