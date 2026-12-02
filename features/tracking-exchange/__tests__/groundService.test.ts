import { GroupApiError } from '../groups/groupRpc';
import { createGroupGroundService, groundFields, parseGround } from '../groups/groundService';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('expo-crypto', () => ({ randomUUID: () => '60000000-0000-4000-8000-000000000001' }));

const ME = 'a1111111-1111-4111-8111-111111111111';
const EXAM = '90000000-0000-4000-8000-000000000001';
const FIELD = 'f0000000-0000-4000-8000-000000000001';
const ENTRY = 'a1000000-0000-4000-8000-000000000001';
const poly = [{ lat: 47.1, lng: 8.1 }, { lat: 47.1, lng: 8.2 }, { lat: 47.2, lng: 8.2 }];
const field = (over: Record<string, unknown> = {}) => ({ fieldId: FIELD, label: 'A', polygon: poly, entryId: ENTRY, layerUserId: ME,
  layAt: '08:30', searchAt: '09:30', note: 'Ab Feldweg', start: null, ...over });
const ground = (over: Record<string, unknown> = {}) => ({ examId: EXAM, outline: poly, permissionOk: true, updatedAtMs: 7, fields: [field()], ...over });
const ok = (body: Record<string, unknown>) => ({ version: 1, serverNowMs: 5, ...body });
const expectBad = (fn: () => unknown) => expect(fn).toThrow(GroupApiError);

it('liest das Gelände streng; Mitglieder ohne Fläche und Erlaubnis', () => {
  expect(parseGround(ground()).fields[0].layAt).toBe('08:30');
  const m = parseGround(ground({ outline: null, permissionOk: null, fields: [field({ layAt: null, note: null, layerUserId: null })] }));
  expect(m.outline).toBeNull();
  expect(m.permissionOk).toBeNull();
  expectBad(() => parseGround(ground({ fields: [field({ polygon: poly.slice(0, 2) })] })));
  expectBad(() => parseGround(ground({ fields: [field({ layAt: '8:30' })] })));
  expectBad(() => parseGround(ground({ fields: [field(), field()] })));                 // doppelte Feld-ID
  expectBad(() => parseGround(ground({ outline: [{ lat: 95, lng: 8 }, ...poly] })));
});

it('sendet nur gesetzte Felder, Koordinaten auf 7 Stellen gerundet', () => {
  const body = groundFields({ outline: [{ lat: 47.123456789, lng: 8.987654321 }], permissionOk: false,
    fields: [{ ...field(), entryId: null, layerUserId: null, layAt: null, note: '  ', label: ' ' } as never] });
  expect(body.outline).toEqual([{ lat: 47.1234568, lng: 8.9876543 }]);
  expect(body.fields[0]).toEqual({ fieldId: FIELD, label: '?', polygon: poly, searchAt: '09:30' });
});

it('get und save rufen den Server-Endpunkt mit Stand-Prüfung auf', async () => {
  const calls: { endpoint: string; action: string; request: Record<string, unknown> }[] = [];
  const client = { call: jest.fn(async (_u: string, endpoint: string, action: string, request: Record<string, unknown>) => {
    calls.push({ endpoint, action, request });
    return action === 'get' ? ok({ examId: EXAM, ground: null, canPlan: true }) : ok({ examId: EXAM, ground: ground(), canPlan: true });
  }), dispose: jest.fn() } as never;
  const service = createGroupGroundService(client, ME);
  expect(await service.get(EXAM)).toEqual({ ground: null, canPlan: true });
  const r = await service.save(EXAM, { outline: poly, fields: [], permissionOk: true }, null);
  expect(r.ground?.updatedAtMs).toBe(7);
  await service.save(EXAM, { outline: poly, fields: [], permissionOk: true }, 7);
  expect(calls.map(c => [c.endpoint, c.action])).toEqual([['training_group_exam_ground_v1', 'get'], ['training_group_exam_ground_v1', 'save'], ['training_group_exam_ground_v1', 'save']]);
  expect(calls[1].request).toEqual({ examId: EXAM, outline: poly, fields: [], permissionOk: true });
  expect(calls[2].request.baseUpdatedAtMs).toBe(7);
});

it('verwirft eine Antwort zu einer anderen Prüfung', async () => {
  const client = { call: jest.fn(async () => ok({ examId: '90000000-0000-4000-8000-000000000002', ground: null, canPlan: false })), dispose: jest.fn() } as never;
  await expect(createGroupGroundService(client, ME).get(EXAM)).rejects.toThrow(GroupApiError);
});

it('Skizze, Gelände und Bodenart: streng lesen, nur Gesetztes senden', () => {
  const sketch = { points: poly, articles: [poly[1]] };
  const g = parseGround(ground({ terrain: { barriers: [{ kind: 'ditch', points: poly.slice(0, 2) }], windFrom: 225, firstLeg: 'with' },
    fields: [field({ sketch, soil: 'forest', growth: 'high', slope: 'steep' })] }));
  expect(g.terrain).toEqual({ barriers: [{ kind: 'ditch', points: poly.slice(0, 2) }], access: null, windFrom: 225, firstLeg: 'with' });
  expect(g.fields[0]).toMatchObject({ sketch, soil: 'forest', growth: 'high', slope: 'steep' });
  expect(parseGround(ground()).terrain).toBeNull();                       // Hundeführer:in: keine Geländeangaben
  expectBad(() => parseGround(ground({ terrain: { windFrom: 30 } })));
  expectBad(() => parseGround(ground({ terrain: { barriers: [{ kind: 'river', points: poly }] } })));
  expectBad(() => parseGround(ground({ fields: [field({ soil: 'sand' })] })));
  expectBad(() => parseGround(ground({ fields: [field({ sketch: { points: [poly[0]], articles: [] } })] })));
  const body = groundFields({ outline: poly, permissionOk: true, terrain: { barriers: [], access: null, windFrom: 0, firstLeg: null },
    fields: [{ ...field({ sketch, soil: 'meadow' }), growth: null, slope: null } as never] });
  expect(body.terrain).toEqual({ windFrom: 0 });
  expect(body.fields[0]).toMatchObject({ soil: 'meadow', sketch });
  expect(body.fields[0]).not.toHaveProperty('growth');
});
