import { caringDogs, type SharedDog } from '../model';

const dog = (id: string, grants: { expires_at: string | null; permissions: string[] }[]): SharedDog => ({
  id, name: id, ownerName: 'Sandra', permissions: [],
  grants: grants.map((g, i) => ({ grant_id: `${id}-${i}`, dog_id: id, dog_name: id, owner_display_name: 'Sandra', starts_at: '2026-12-01T00:00:00Z', ...g })) as never,
});

describe('caringDogs (Du betreust …)', () => {
  test('nur Hunde mit Steckbrief-Recht, spätestes Ende gewinnt', () => {
    const result = caringDogs([
      dog('Rocky', [{ expires_at: '2026-12-14T00:00:00Z', permissions: ['can_view_care_profile'] }, { expires_at: '2026-12-17T00:00:00Z', permissions: ['can_view_care_profile'] }]),
      dog('Vet', [{ expires_at: null, permissions: ['can_view_weight'] }]),
    ]);
    expect(result.map(r => r.dog.id)).toEqual(['Rocky']);
    expect(result[0].until).toBe('2026-12-17T00:00:00Z');
  });

  test('unbegrenzte Betreuung ergibt kein Enddatum', () => {
    expect(caringDogs([dog('Malu', [{ expires_at: null, permissions: ['can_view_care_profile'] }])])[0].until).toBeNull();
  });
});
