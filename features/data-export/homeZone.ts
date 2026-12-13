// Heimzone für «Meine Daten herunterladen»: Koordinaten innerhalb einer Heimzone werden aus
// der Kopie entfernt, egal in welcher Tabelle oder welchem JSON-Feld sie stehen.
// Erkannt werden Paare wie lat/lng, latitude/longitude, centerLat/centerLng oder startLat/startLon.
// Die Eingabe bleibt unverändert (Kundendaten werden nie verändert, nur die Kopie).
import { insideHomeZone, type HomeZone } from '@/features/home-zone/zones';

const LAT = /^(.*?)(lat|latitude|Lat|Latitude)$/;
const LNG_SUFFIXES = ['lng', 'lon', 'long', 'longitude', 'Lng', 'Lon', 'Long', 'Longitude'];
/** JSON in Textspalten (z. B. payload_json) wird nur bis zu dieser Grösse geöffnet. */
const MAX_JSON_TEXT = 20_000_000;

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export interface ScrubResult<T> { value: T; removed: number }

/** Liefert eine Kopie ohne Koordinaten innerhalb der Zonen und zählt die entfernten Punkte. */
export function scrubHomeZones<T>(value: T, zones: readonly HomeZone[]): ScrubResult<T> {
  if (!zones.length) return { value, removed: 0 };
  let removed = 0;
  const visit = (node: unknown, depth: number): unknown => {
    if (depth > 64) return node;
    if (typeof node === 'string') {
      const t = node.trimStart();
      if ((t.startsWith('{') || t.startsWith('[')) && node.length <= MAX_JSON_TEXT) {
        try {
          const before = removed;
          const parsed = visit(JSON.parse(node), depth + 1);
          return removed > before ? JSON.stringify(parsed) : node;
        } catch { return node; }
      }
      return node;
    }
    if (!node || typeof node !== 'object') return node;
    if (Array.isArray(node)) {
      let changed = false;
      const out = node.map(item => { const next = visit(item, depth + 1); if (next !== item) changed = true; return next; });
      return changed ? out : node;
    }
    const record = node as Record<string, unknown>;
    let copy: Record<string, unknown> | null = null;
    for (const key of Object.keys(record)) {
      const m = key.match(LAT);
      if (!m) continue;
      const lngKey = LNG_SUFFIXES.map(s => m[1] + s).find(k => k in record);
      const lat = record[key], lng = lngKey ? record[lngKey] : undefined;
      if (lngKey && finite(lat) && finite(lng) && insideHomeZone({ lat, lng }, zones)) {
        copy ??= { ...record };
        copy[key] = null; copy[lngKey] = null;
        removed++;
      }
    }
    for (const key of Object.keys(record)) {
      const child = (copy ?? record)[key];
      const next = visit(child, depth + 1);
      if (next !== child) { copy ??= { ...record }; copy[key] = next; }
    }
    return copy ?? node;
  };
  const out = visit(value, 0) as T;
  return { value: out, removed };
}
