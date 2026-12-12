import { createRemoteTrainingSession } from '@/features/sync/services/remoteTrainingSyncService';
import type { LocalTrainingSession } from '@/features/sync/types/sync';

// Server-Abgleich: track_data.zughund nur bei type = 'zughund'; Fährte und Mantrail unverändert.
const mockUpsert = jest.fn((_p?: Record<string, any>, _o?: Record<string, any>) => ({ select: () => ({ single: async () => ({ data: { id: 's' }, error: null }) }) }));
jest.mock('@/lib/supabase', () => ({ supabase: { from: () => ({ upsert: mockUpsert }) } }));
jest.mock('@/services/mediaService', () => ({ uploadImage: jest.fn(), uploadVideo: jest.fn(), uploadAudio: jest.fn() }));

const local = (over: Partial<LocalTrainingSession>, payload: Record<string, unknown> | null): LocalTrainingSession => ({
  local_id: 's', remote_id: null, user_id: 'u', dog_id: 'd', category: 'IGP', type: 'track', status: 'completed', title: 'Fährte',
  notes: null, score: null, visibility: null, started_at: '2027-03-01T10:00:00.000Z', ended_at: null, created_at: '2027-03-01T10:00:00.000Z',
  duration_seconds: 600, location_name: null, latitude: null, longitude: null, temperature: null, weather_condition: null,
  wind_speed: null, humidity: null, surface_types: null, terrain_conditions: null, updated_at: 'x', deleted_at: null,
  sync_status: 'pending', sync_attempts: 0, last_sync_error: null, last_synced_at: null, dirty_fields: null,
  payload_json: payload ? JSON.stringify(payload) : null, ...over,
} as LocalTrainingSession);
const last = () => mockUpsert.mock.calls[mockUpsert.mock.calls.length - 1][0] as Record<string, any>;
const zughund = { version: 1, discipline: 'canicross', distanceM: 5000 };

beforeEach(() => mockUpsert.mockClear());

it('Zughund: type, category, Strecke und track_data.zughund gehen zum Server', async () => {
  await createRemoteTrainingSession(local({ type: 'zughund', category: 'Zughundesport', title: 'Canicross' }, { zughund, distanceMeters: 5000 }));
  expect(last()).toMatchObject({ type: 'zughund', category: 'Zughundesport', title: 'Canicross', distance_meters: 5000, duration_seconds: 600 });
  expect(last().track_data).toEqual({ zughund });
});

it('Fährte und Mantrail: ein zufälliger zughund-Schlüssel wird NICHT übernommen', async () => {
  await createRemoteTrainingSession(local({}, { zughund, distanceMeters: 300 }));
  expect(last().track_data).toBeUndefined();
  await createRemoteTrainingSession(local({ type: 'mantrail', category: 'Mantrailing' }, { zughund, mantrail: { version: 1 } }));
  expect(last().track_data).toEqual({ mantrail: { version: 1 } });
});

it('Agility: track_data.agility nur bei type = agility', async () => {
  const agility = { v: 1, dogId: 'd', startedAt: 's', endedAt: null, runs: [] };
  await createRemoteTrainingSession(local({ type: 'agility', category: 'Agility', title: 'Agility' }, { agility }));
  expect(last()).toMatchObject({ type: 'agility', category: 'Agility' });
  expect(last().track_data).toEqual({ agility });
  await createRemoteTrainingSession(local({}, { agility }));
  expect(last().track_data).toBeUndefined();
});

it('Obedience/Mondioring: track_data.<sparte> nur bei gleichem type, nie über Kreuz', async () => {
  const obedience = { v: 1, sport: 'obedience', classId: 'ob-1', results: [] };
  const mondioring = { v: 1, sport: 'mondioring', classId: 'mr-1', results: [] };
  await createRemoteTrainingSession(local({ type: 'obedience', category: 'Obedience', title: 'Obedience' }, { obedience, mondioring }));
  expect(last()).toMatchObject({ type: 'obedience', category: 'Obedience' });
  expect(last().track_data).toEqual({ obedience });
  await createRemoteTrainingSession(local({ type: 'mondioring', category: 'Mondioring', title: 'Mondioring' }, { mondioring }));
  expect(last().track_data).toEqual({ mondioring });
  await createRemoteTrainingSession(local({}, { obedience }));
  expect(last().track_data).toBeUndefined();
});
