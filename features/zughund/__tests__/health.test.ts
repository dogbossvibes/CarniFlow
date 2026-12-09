const mockCreate = jest.fn();
jest.mock('@/services/healthService', () => ({ createCondition: (...a: unknown[]) => mockCreate(...a) }));

import { addCheckToHealthRecord, healthEntryFor } from '../health';
import { emptyCheck } from '../model';

const text = { title: (i: string) => `T:${i}`, note: 'Canicross am 4.12.2026, 5,0 km.' };

beforeEach(() => mockCreate.mockReset());

it('ohne Auffälligkeit kein Eintrag', async () => {
  expect(healthEntryFor({ ...emptyCheck('d'), paws: 'ok', breath: 'fast' }, text)).toBeNull();
  expect(await addCheckToHealthRecord({ ...emptyCheck('d'), paws: 'ok' }, text, '2026-12-04')).toBeNull();
  expect(mockCreate).not.toHaveBeenCalled();
});

it('legt einen neuen Eintrag an (Diagnose, aktiv, mit Datum und Notiz)', async () => {
  mockCreate.mockResolvedValue({ data: { id: 'hc-1' }, error: null, reminderSync: 'not_required' });
  const id = await addCheckToHealthRecord({ ...emptyCheck('dog-1'), paws: 'red', gait: 'lame', note: 'Schotter' }, text, '2026-12-04');
  expect(id).toBe('hc-1');
  expect(mockCreate).toHaveBeenCalledWith('dog-1', {
    kind: 'diagnosis', name: 'T:pawsRed · T:lame', status: 'active', started_on: '2026-12-04', ended_on: null,
    note: 'Canicross am 4.12.2026, 5,0 km.\nSchotter',
  });
});

it('ohne Netz oder bei Fehler: null, nichts geht verloren', async () => {
  mockCreate.mockResolvedValue({ data: null, error: { message: 'offline' }, reminderSync: 'not_required' });
  expect(await addCheckToHealthRecord({ ...emptyCheck('d'), paws: 'injured' }, text, '2026-12-04')).toBeNull();
  mockCreate.mockRejectedValue(new Error('x'));
  expect(await addCheckToHealthRecord({ ...emptyCheck('d'), paws: 'injured' }, text, '2026-12-04')).toBeNull();
});
