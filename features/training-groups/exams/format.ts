/** JJJJ-MM-TT → kurzes, lokales Datum (Kalendertag, ohne Zeitzonenverschiebung). */
export function formatExamDate(day: string, long = false): string {
  const d = new Date(`${day}T12:00:00`);
  if (Number.isNaN(d.getTime())) return day;
  return d.toLocaleDateString(undefined, long
    ? { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }
    : { weekday: 'short', day: 'numeric', month: 'numeric', year: 'numeric' });
}
export const dayFromIso = (day: string | null) => (day ? new Date(`${day}T12:00:00`) : null);
