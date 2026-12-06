import { escapeHtml, fieldColor, groundPrintHtml, layerLoads, planCheck, projectToBox } from '../exams/groundPlan';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
const LAT = 47.4, LNG = 8.5;
const dLat = (m: number) => m / 110_540, dLng = (m: number) => m / (Math.cos((LAT * Math.PI) / 180) * 111_320);
const rect = (w: number, h: number, x0 = 0, y0 = 0) => [
  { lat: LAT + dLat(y0), lng: LNG + dLng(x0) }, { lat: LAT + dLat(y0), lng: LNG + dLng(x0 + w) },
  { lat: LAT + dLat(y0 + h), lng: LNG + dLng(x0 + w) }, { lat: LAT + dLat(y0 + h), lng: LNG + dLng(x0) },
];
const field = (over: Record<string, unknown> = {}) => ({ fieldId: 'f1', label: 'A', polygon: rect(100, 100), entryId: null as string | null,
  layerUserId: null as string | null, layAt: null as string | null, searchAt: null, note: null as string | null, start: null, ...over });

it('Farben wiederholen sich und bleiben gültig', () => {
  expect(fieldColor(0)).toBe(fieldColor(6));
  expect(fieldColor(-1)).toMatch(/^#[0-9A-F]{6}$/i);
});

it('meldet Leger:innen mit mehreren Feldern und zu kurzem Abstand', () => {
  const loads = layerLoads([
    field({ fieldId: 'a', label: 'A', layerUserId: 'tom', layAt: '06:30' }),
    field({ fieldId: 'b', label: 'B', layerUserId: 'tom', layAt: '08:00' }),
    field({ fieldId: 'c', label: 'C', layerUserId: 'mia', layAt: '07:00' }),
    field({ fieldId: 'd', label: 'D', layerUserId: 'mia', layAt: '07:20' }),
    field({ fieldId: 'e', label: 'E', layerUserId: 'eva', layAt: '07:00' }),
    field({ fieldId: 'f', label: 'F', layerUserId: 'eva', layAt: 'xx' }),
    field({ fieldId: 'g', label: 'G', layerUserId: 'solo', layAt: '07:00' }),
  ]);
  expect(loads).toEqual([
    { layerUserId: 'tom', labels: ['A', 'B'], gapMin: 90, ok: true },
    { layerUserId: 'mia', labels: ['C', 'D'], gapMin: 20, ok: false },
    { layerUserId: 'eva', labels: ['E', 'F'], gapMin: null, ok: true },
  ]);
});

it('zählt Prüfpunkte vor dem Speichern', () => {
  const kinds: Record<string, { examType: string; examLevel: string | null }> = { e1: { examType: 'igp', examLevel: '1' }, e2: { examType: 'igp', examLevel: '3' } };
  const c = planCheck([
    field({ fieldId: 'a', entryId: 'e1', layerUserId: 'tom', polygon: rect(200, 200) }),
    field({ fieldId: 'b', entryId: 'e2', polygon: rect(20, 20) }),
    field({ fieldId: 'c' }),
  ], id => (id ? kinds[id] ?? null : null), ['e1', 'e2', 'e3'], false);
  expect(c).toMatchObject({ sized: 2, sizedOk: 1, noEntry: 1, noLayer: 2, openEntries: 1, permissionOk: false, layers: [] });
});

it('projiziert Flächen in die Box, Norden oben', () => {
  const at = projectToBox(rect(300, 100), 600, 300, 0);
  const sw = at({ lat: LAT, lng: LNG }), ne = at({ lat: LAT + dLat(100), lng: LNG + dLng(300) });
  expect(sw.x).toBeCloseTo(0, 0); expect(ne.x).toBeCloseTo(600, 0);
  expect(ne.y).toBeLessThan(sw.y);
});

it('Druckblatt maskiert alle Texte', () => {
  expect(escapeHtml(`<a href="x">'&'</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
  const html = groundPrintHtml({
    lang: 'de', title: 'Prüfung <script>', subtitle: 'Sa', outline: rect(200, 100),
    fields: [{ label: '<b>1</b>', color: fieldColor(0), polygon: rect(100, 100), start: rect(100, 100)[0] }],
    rows: [{ label: '<b>1</b>', color: fieldColor(0), start: 'Rex · IGP 2', layer: '<img src=x onerror=alert(1)>', layAt: '07:40', searchAt: '08:40', note: 'Vom "Weg"' }],
    labels: { field: 'Feld', start: 'Start', layer: 'Leger:in', layAt: 'Legen', searchAt: 'Suche', note: '', permission: 'offen', footer: 'Planungshilfe' },
  });
  expect(html).not.toMatch(/<script>|<img|<b>/);
  expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
  expect(html).toContain('<polygon');
  expect(html).toContain('07:40');
});
