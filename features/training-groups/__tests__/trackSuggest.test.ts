import { EXAM_TEMPLATES, examLayGuidance, examTemplateById } from '@/features/tracking/utils/examTemplates';
import { distanceToFieldM } from '../exams/groundLogic';
import { suggestTrack } from '../exams/trackSuggest';

const LAT = 47.4, LNG = 8.5;
const dLat = (m: number) => m / 110_540, dLng = (m: number) => m / (Math.cos((LAT * Math.PI) / 180) * 111_320);
const rect = (w: number, h: number, x0 = 0) => [
  { lat: LAT, lng: LNG + dLng(x0) }, { lat: LAT, lng: LNG + dLng(x0 + w) },
  { lat: LAT + dLat(h), lng: LNG + dLng(x0 + w) }, { lat: LAT + dLat(h), lng: LNG + dLng(x0) },
];
const SIZE: Record<string, number> = { igp1: 160, igp2: 190, igp3: 240, ifh1: 280, ifh2: 360, ifh3: 450 };

it.each(EXAM_TEMPLATES.map(t => [t.id, t] as const))('%s: Skizze passt ins Feld und erfüllt die Vorlage', (id, t) => {
  const field = rect(SIZE[id], SIZE[id]);
  const s = suggestTrack(field, t, { seed: 7 });
  expect(s).not.toBeNull();
  expect(s!.points).toHaveLength(t.legs + 1);
  expect(s!.articles).toHaveLength(t.articles);
  for (const p of [...s!.points, ...s!.articles]) expect(distanceToFieldM(p, field)).toBe(0);
  expect(s!.edgeClearanceM).toBeGreaterThanOrEqual(10);
  const g = examLayGuidance(t, { currentStep: s!.lengthSteps, cornerSteps: s!.cornerSteps, articleSteps: s!.articleSteps });
  expect(g.warnings).toEqual([]);
  expect(g.complete).toBe(true);
});

it('gleicher Seed gleiche Skizze, anderer Seed andere Skizze', () => {
  const t = examTemplateById('igp2')!, field = rect(200, 200);
  expect(suggestTrack(field, t, { seed: 1 })).toEqual(suggestTrack(field, t, { seed: 1 }));
  expect(suggestTrack(field, t, { seed: 1 })!.points).not.toEqual(suggestTrack(field, t, { seed: 2 })!.points);
});

it('hält Abstand zur Fährte im Nachbarfeld und gibt bei zu kleinem Feld null', () => {
  const t = examTemplateById('igp1')!;
  const a = suggestTrack(rect(160, 160), t, { seed: 3 })!;
  const b = suggestTrack(rect(160, 160, 165), t, { seed: 3, avoid: [a.points] })!;
  expect(b).not.toBeNull();
  for (const p of b.points) for (const q of a.points) expect(Math.hypot((p.lat - q.lat) * 110_540, (p.lng - q.lng) * 75_000)).toBeGreaterThan(20);
  expect(suggestTrack(rect(40, 40), t, { seed: 3 })).toBeNull();
  expect(suggestTrack(rect(40, 40).slice(0, 2), t, { seed: 3 })).toBeNull();
});

it('erster Schenkel folgt der gewünschten Richtung (±15°)', () => {
  const s = suggestTrack(rect(200, 200), examTemplateById('igp1')!, { seed: 5, firstHeadingDeg: 90 })!;
  const [a, b] = s.points;
  const deg = (Math.atan2((b.lng - a.lng) * 75_000, (b.lat - a.lat) * 110_540) * 180) / Math.PI;
  expect(Math.abs(deg - 90)).toBeLessThanOrEqual(16);
});

it('kreuzt keine Sperrlinie und beginnt nah an der Zufahrt', () => {
  const t = examTemplateById('igp1')!, field = rect(220, 220);
  // Weg quer durch die Mitte (Nord-Süd)
  const path = [{ lat: LAT, lng: LNG + dLng(110) }, { lat: LAT + dLat(220), lng: LNG + dLng(110) }];
  const access = { lat: LAT + dLat(15), lng: LNG + dLng(15) };
  const s = suggestTrack(field, t, { seed: 4, barriers: [path], access })!;
  expect(s).not.toBeNull();
  const sides = s.points.map(p => Math.sign(p.lng - path[0].lng));
  expect(new Set(sides).size).toBe(1);                       // ganze Fährte auf einer Seite des Wegs
  for (const p of s.points) expect(Math.abs(p.lng - path[0].lng) * 75_000).toBeGreaterThanOrEqual(14);
  const [a] = s.points;
  expect(Math.hypot((a.lat - access.lat) * 110_540, (a.lng - access.lng) * 75_000)).toBeLessThan(25);
});
