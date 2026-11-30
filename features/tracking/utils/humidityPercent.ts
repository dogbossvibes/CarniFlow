// training_sessions.humidity ist eine Integer-Spalte. MET Norway (seit 27.11.2026) liefert die
// Luftfeuchte mit einer Nachkommastelle (z. B. 81.3) → Server lehnt die ganze Fährte ab
// («invalid input syntax for type integer»). Hier auf ganze Prozent runden; Ungültiges → null.
// Lokal gespeicherte Werte bleiben unverändert, gerundet wird nur beim Senden.
export function humidityPercent(v: unknown): number | null {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isFinite(n)) return null;
  return Math.min(100, Math.max(0, Math.round(n)));
}
