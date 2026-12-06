// Sentry REACT-NATIVE-F: Eine Fährte, die noch nicht hochgeladen ist, hat auf
// dem Server keine Zeile. Das darf keine Fehlermeldung an Sentry auslösen.
const mockCapture = jest.fn();
let mockResult: { data: unknown; error: unknown } = { data: null, error: null };
const mockMaybeSingle = jest.fn(async () => mockResult);

jest.mock('@/lib/monitoring', () => ({ captureError: (...a: unknown[]) => mockCapture(...a) }));
jest.mock('@/lib/supabase', () => ({
  supabase: { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: mockMaybeSingle }) }) }) },
}));
jest.mock('@/features/tracking/native/liegezeitReminder', () => ({ cancelLayRemindersForSession: jest.fn() }));
jest.mock('@/features/tracking/storage/gpsCapture', () => ({ deleteGpsCaptures: jest.fn() }));
jest.mock('@/features/tracking/storage/gpsCaptureScope', () => ({ gpsCaptureScope: jest.fn() }));
jest.mock('@/features/tracking-transfer/runtime', () => ({ mutateOwnTransfer: jest.fn() }));
jest.mock('@/features/tracking/utils/trackContinuity', () => ({ restoreLayContinuity: jest.fn() }));

import { getTrackSessionDogName } from '@/features/tracking/services/trackService';

describe('getTrackSessionDogName', () => {
  beforeEach(() => { mockCapture.mockClear(); });

  it('noch nicht hochgeladene Fährte: kein Name, kein Fehler, keine Meldung', async () => {
    mockResult = { data: null, error: null };
    await expect(getTrackSessionDogName('s-1')).resolves.toEqual({ data: null, error: null });
    expect(mockCapture).not.toHaveBeenCalled();
  });

  it('vorhandene Fährte: liefert den Hundenamen', async () => {
    mockResult = { data: { dog: { name: 'Malu' } }, error: null };
    await expect(getTrackSessionDogName('s-2')).resolves.toEqual({ data: 'Malu', error: null });
  });
});
