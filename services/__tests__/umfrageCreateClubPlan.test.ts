jest.mock('@/lib/supabase', () => ({ supabase: { rpc: jest.fn(), functions: { invoke: jest.fn(async () => ({})) } } }));

import { supabase } from '@/lib/supabase';
import { createUmfrageV2 } from '@/services/umfrageService';
import { umfrageResources } from '@/features/umfrage/i18n';

const rpc = supabase.rpc as unknown as jest.Mock;
const input = {
  titel: 'Seminar', arten: [], notiz: '', trainerName: 'Lea',
  termine: [{ datum: '2026-12-20', von: '09:00', bis: '10:00', ort: '' }],
  groupIds: ['g1'], userIds: [], antwortBis: null, plaetze: null, namenSichtbar: false, erinnerung: false,
};

describe('createUmfrageV2: Vereinsplatz/Trainer-Abo (Server-Trigger CLUB_PLAN_REQUIRED)', () => {
  afterEach(() => { rpc.mockReset(); (supabase.functions.invoke as jest.Mock).mockClear(); });

  it('42501 CLUB_PLAN_REQUIRED → club_plan, keine Push-Benachrichtigung', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'CLUB_PLAN_REQUIRED' } });
    expect(await createUmfrageV2(input)).toEqual({ umfrageId: null, invited: 0, skippedGroups: 0, error: 'club_plan' });
    expect(supabase.functions.invoke).not.toHaveBeenCalled();
  });

  it('andere Serverfehler bleiben «failed»', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'permission denied' } });
    expect((await createUmfrageV2(input)).error).toBe('failed');
  });

  it('Erfolg unverändert', async () => {
    rpc.mockResolvedValue({ data: { umfrage_id: 'u-1', invited: 3, skipped_groups: [] }, error: null });
    expect(await createUmfrageV2(input)).toEqual({ umfrageId: 'u-1', invited: 3, skippedGroups: 0, error: null });
  });

  it('Hinweis in allen 5 Sprachen vorhanden und eigenständig', () => {
    for (const lang of ['de', 'gsw', 'en', 'fr', 'it'] as const) {
      const d = umfrageResources[lang] as Record<string, string>;
      expect(d.errClubPlan).toBeTruthy();
      expect(d.errClubPlan).not.toBe(d.errFailed);
    }
    expect(umfrageResources.gsw.errClubPlan).not.toBe(umfrageResources.de.errClubPlan);
  });
});
