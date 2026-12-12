import { fromLocalRow, fromRemoteRow, mergeSessions } from '../repository';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/localDb/client', () => ({ getLocalDb: jest.fn() }));
jest.mock('@/features/training/repositories/localTrainingRepository', () => ({}));
jest.mock('@/features/sync/repositories/syncQueueRepository', () => ({}));


const data = { v: 1, sport: 'obedience', rulebook: 'ch', classId: 'ob-1', mode: 'exercises', dogId: 'd1', startedAt: '2026-12-10T10:00:00.000Z', endedAt: null, results: [] };

describe('Lesen nur der eigenen Sitzungstypen', () => {
  it('lokale Zeile: nur type obedience mit payload_json.obedience', () => {
    expect(fromLocalRow('obedience', { local_id: 'a', type: 'obedience', deleted_at: null, payload_json: JSON.stringify({ obedience: data }) })?.id).toBe('a');
    expect(fromLocalRow('obedience', { local_id: 'a', type: 'agility', deleted_at: null, payload_json: JSON.stringify({ obedience: data }) })).toBeNull();
    expect(fromLocalRow('obedience', { local_id: 'a', type: 'obedience', deleted_at: '2026-12-11', payload_json: JSON.stringify({ obedience: data }) })).toBeNull();
    expect(fromLocalRow('mondioring', { local_id: 'a', type: 'mondioring', deleted_at: null, payload_json: JSON.stringify({ mondioring: data }) })).toBeNull();
    expect(fromLocalRow('obedience', { local_id: 'a', type: 'obedience', deleted_at: null, payload_json: '{kaputt' })).toBeNull();
  });

  it('Server-Zeile: track_data.<sparte>', () => {
    expect(fromRemoteRow('obedience', { id: 'r', type: 'obedience', track_data: { obedience: data } })?.source).toBe('remote');
    expect(fromRemoteRow('obedience', { id: 'r', type: 'track', track_data: { obedience: data } })).toBeNull();
  });

  it('gleiche ID: lokaler Stand gewinnt, gelöschte Server-Zeilen fallen weg', () => {
    const local = fromLocalRow('obedience', { local_id: 'a', type: 'obedience', deleted_at: null, payload_json: JSON.stringify({ obedience: data }) })!;
    const remote = fromRemoteRow('obedience', { id: 'a', type: 'obedience', track_data: { obedience: data } })!;
    const other = fromRemoteRow('obedience', { id: 'b', type: 'obedience', track_data: { obedience: data } })!;
    const merged = mergeSessions([local], [remote, other], ['b']);
    expect(merged.map(s => `${s.id}:${s.source}`)).toEqual(['a:local']);
  });
});
