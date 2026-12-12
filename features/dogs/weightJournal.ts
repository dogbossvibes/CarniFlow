import type { DogHealthEntryRow } from '@/services/dogHub';
import { weightMeasurements } from './health';

export type WeightPeriod = 'month' | 'quarter' | 'year' | 'all';
export type WeightMeasurement = DogHealthEntryRow & { weight_kg: number };
export type WeightChartPoint = { entry: WeightMeasurement; day: number; x: number; y: number };

/** Date-only values stay calendar days, independent of timezone and DST. */
export function weightDay(value: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:$|T)/.exec(value);
  if (!match) return null;
  const year = Number(match[1]), month = Number(match[2]) - 1, day = Number(match[3]);
  const result = Date.UTC(year, month, day);
  const date = new Date(result);
  return date.getUTCFullYear() === year && date.getUTCMonth() === month && date.getUTCDate() === day ? result : null;
}

export function journalMeasurements(entries: DogHealthEntryRow[]): WeightMeasurement[] {
  // Reuse the existing definition/order of a recorded measurement. Never
  // merge equal weights or same-day records; ids and all original fields stay intact.
  return weightMeasurements(entries).filter((entry): entry is WeightMeasurement => entry.weight_kg !== null);
}

export function weightSeries(entries: WeightMeasurement[], period: WeightPeriod, today = new Date()) {
  const end = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  const months = period === 'month' ? 1 : period === 'quarter' ? 3 : 12;
  const start = new Date(Date.UTC(today.getFullYear(), today.getMonth() - months, 1));
  const lastDay = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0)).getUTCDate();
  start.setUTCDate(Math.min(today.getDate(), lastDay));
  return entries.flatMap(entry => {
    const day = weightDay(entry.entry_date);
    return day !== null && (period === 'all' || (day >= start.getTime() && day <= end)) ? [{ entry, day }] : [];
  }).sort((a, b) => a.day - b.day);
}

/** Kilogram axis and elapsed calendar time, without score limits or smoothing. */
export function weightChart(series: ReturnType<typeof weightSeries>, width: number, height: number, fontScale = 1, band?: { min: number | null; max: number | null } | null, growth?: { day: number; low: number; mid: number; high: number }[] | null) {
  const left = Math.min(width * 0.3, 42 * fontScale), right = 14;
  const top = 18, bottom = height - 30 * fontScale;
  if (!series.length || !Number.isFinite(width) || width < 80 || height <= 60) return null;
  // Wohlfühlbereich (falls gesetzt) gehört in die Skala, damit das Band sichtbar bleibt.
  const bandValues = [band?.min, band?.max].filter((value): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0);
  // Welpen-Wachstumsband (G): nur der Teil im sichtbaren Zeitraum zählt für die Skala.
  const growthPoints = (growth ?? []).filter(point => series.length > 1 && series[series.length - 1].day > series[0].day && point.day >= series[0].day && point.day <= series[series.length - 1].day && point.low > 0 && point.high >= point.low);
  const values = [...series.map(point => point.entry.weight_kg), ...bandValues, ...growthPoints.flatMap(point => [point.low, point.high])];
  const min = Math.min(...values), max = Math.max(...values);
  const padding = Math.max((max - min) * 0.15, Math.abs(max) * 0.005, 0.05);
  const step = 10 ** Math.floor(Math.log10(Math.max(max - min, 0.1)));
  const lower = Math.floor((min >= 0 ? Math.max(0, min - padding) : min - padding) / step) * step;
  const upper = Math.ceil((max + padding) / step) * step;
  const first = series[0].day, last = series[series.length - 1].day;
  const y = (value: number) => top + (upper - value) / (upper - lower) * (bottom - top);
  const points: WeightChartPoint[] = series.map(point => ({
    ...point,
    x: left + (last === first ? 0.5 : (point.day - first) / (last - first)) * (width - left - right),
    y: y(point.entry.weight_kg),
  }));
  const bandMin = typeof band?.min === 'number' && band.min > 0 ? band.min : null;
  const bandMax = typeof band?.max === 'number' && band.max > 0 ? band.max : null;
  return {
    points, left, right: width - right, bottom, top,
    /** Wohlfühlbereich in Bildschirmkoordinaten (offene Seite reicht bis zum Rand). */
    band: bandMin !== null || bandMax !== null ? { top: bandMax !== null ? y(bandMax) : top, bottom: bandMin !== null ? y(bandMin) : bottom, minY: bandMin !== null ? y(bandMin) : null, maxY: bandMax !== null ? y(bandMax) : null } : null,
    /** x-Position eines Kalendertags (UTC-ms) auf derselben Zeitachse wie die Punkte. */
    xOfDay: (day: number) => left + (last === first ? 0.5 : (day - first) / (last - first)) * (width - left - right),
    firstDay: first, lastDay: last,
    /** Wachstumsband als Fläche (9.–91. Perzentil) und Mittellinie (Median), sonst null. */
    growth: growthPoints.length > 1 ? (() => {
      const x = (day: number) => left + (day - first) / (last - first) * (width - left - right);
      const upperEdge = growthPoints.map((point, index) => `${index ? 'L' : 'M'}${x(point.day).toFixed(2)},${y(point.high).toFixed(2)}`).join(' ');
      const lowerEdge = growthPoints.slice().reverse().map(point => `L${x(point.day).toFixed(2)},${y(point.low).toFixed(2)}`).join(' ');
      return {
        area: `${upperEdge} ${lowerEdge} Z`,
        median: growthPoints.map((point, index) => `${index ? 'L' : 'M'}${x(point.day).toFixed(2)},${y(point.mid).toFixed(2)}`).join(' '),
        upper: upperEdge,
        lower: growthPoints.map((point, index) => `${index ? 'L' : 'M'}${x(point.day).toFixed(2)},${y(point.low).toFixed(2)}`).join(' '),
      };
    })() : null,
    ticks: [lower, (lower + upper) / 2, upper].map(value => ({ value, y: y(value) })),
    path: points.map((point, index) => `${index ? 'L' : 'M'}${point.x.toFixed(2)},${point.y.toFixed(2)}`).join(' '),
  };
}

const DAY = 86_400_000;
const AVERAGE_MONTH_DAYS = 30.4375;

export type WeightPeriodChange = {
  from: WeightMeasurement; to: WeightMeasurement;
  delta: number; percent: number | null; days: number;
  /** Nur ab 4 Wochen Abstand, sonst ist «pro Monat» hochgerechnet und irreführend. */
  perMonth: number | null;
};

/** Veränderung zwischen erster und letzter Messung einer Zeitreihe (gewählter Zeitraum). */
export function weightPeriodChange(series: ReturnType<typeof weightSeries>): WeightPeriodChange | null {
  const first = series[0], last = series.at(-1);
  if (!first || !last || series.length < 2 || last.day <= first.day) return null;
  const delta = last.entry.weight_kg - first.entry.weight_kg;
  const days = Math.round((last.day - first.day) / DAY);
  const percent = first.entry.weight_kg > 0 ? delta / first.entry.weight_kg * 100 : null;
  return { from: first.entry, to: last.entry, delta, percent, days, perMonth: days >= 28 ? delta / (days / AVERAGE_MONTH_DAYS) : null };
}

/** Gerade durch die Punkte (kleinste Quadrate), nur als Lesehilfe ab 3 Messtagen. */
export function weightTrendLine(points: WeightChartPoint[]): { x1: number; y1: number; x2: number; y2: number } | null {
  if (new Set(points.map(point => point.day)).size < 3) return null;
  const n = points.length;
  const mx = points.reduce((sum, p) => sum + p.x, 0) / n, my = points.reduce((sum, p) => sum + p.y, 0) / n;
  const sxx = points.reduce((sum, p) => sum + (p.x - mx) ** 2, 0);
  if (!(sxx > 0)) return null;
  const k = points.reduce((sum, p) => sum + (p.x - mx) * (p.y - my), 0) / sxx;
  const x1 = points[0].x, x2 = points[n - 1].x;
  const line = { x1, y1: my + k * (x1 - mx), x2, y2: my + k * (x2 - mx) };
  return Object.values(line).every(Number.isFinite) ? line : null;
}

/** Vorherige Messung (chronologisch) je Messung, für «Veränderung je Messung». */
export function previousMeasurements(measurements: WeightMeasurement[]): Map<string, WeightMeasurement> {
  const result = new Map<string, WeightMeasurement>();
  measurements.forEach((entry, index) => { if (index > 0) result.set(entry.id, measurements[index - 1]); });
  return result;
}

/** Punkte für die Mini-Kurve in der Übersicht: 3 Monate, sonst die letzten Messungen. */
export function sparklineSeries(measurements: WeightMeasurement[], today = new Date()) {
  const quarter = weightSeries(measurements, 'quarter', today);
  if (quarter.length >= 2) return { series: quarter, period: 'quarter' as const };
  return { series: weightSeries(measurements, 'all', today).slice(-8), period: 'all' as const };
}

export function sparkline(series: ReturnType<typeof weightSeries>, width: number, height: number) {
  if (series.length < 2 || !(width > 8) || !(height > 8)) return null;
  const values = series.map(point => point.entry.weight_kg);
  const min = Math.min(...values), max = Math.max(...values);
  const first = series[0].day, last = series[series.length - 1].day;
  const pad = 4;
  const points = series.map(point => ({
    x: pad + (last === first ? 0.5 : (point.day - first) / (last - first)) * (width - pad * 2),
    y: pad + (max === min ? 0.5 : (max - point.entry.weight_kg) / (max - min)) * (height - pad * 2),
  }));
  const line = points.map((point, index) => `${index ? 'L' : 'M'}${point.x.toFixed(2)},${point.y.toFixed(2)}`).join(' ');
  const end = points[points.length - 1];
  return { line, area: `${line} L${end.x.toFixed(2)},${height} L${points[0].x.toFixed(2)},${height} Z`, end };
}

export const STRONG_LOSS_PERCENT = 10;
const STRONG_LOSS_WINDOW_DAYS = 91;

/**
 * Deutliche Abnahme: mehr als 10 % unter dem höchsten Wert der letzten 3 Monate vor der
 * neuesten Messung. Schwelle nach tiermedizinischer Praxis («klinisch relevant ab > 10 %»).
 * Nur Hinweis, keine Diagnose. Zunahme löst nichts aus.
 */
export function strongWeightLoss(measurements: WeightMeasurement[]): { from: WeightMeasurement; to: WeightMeasurement; loss: number; percent: number } | null {
  const dated = measurements.flatMap(entry => { const day = weightDay(entry.entry_date); return day === null ? [] : [{ entry, day }]; }).sort((a, b) => a.day - b.day);
  const latest = dated.at(-1);
  if (!latest) return null;
  const windowStart = latest.day - STRONG_LOSS_WINDOW_DAYS * DAY;
  const peak = dated.filter(point => point.day >= windowStart && point.day < latest.day)
    .reduce<typeof latest | null>((best, point) => !best || point.entry.weight_kg > best.entry.weight_kg ? point : best, null);
  if (!peak || !(peak.entry.weight_kg > 0)) return null;
  const loss = peak.entry.weight_kg - latest.entry.weight_kg;
  const percent = loss / peak.entry.weight_kg * 100;
  return percent > STRONG_LOSS_PERCENT ? { from: peak.entry, to: latest.entry, loss, percent } : null;
}
