// «Als Nächstes» auf der Startseite (12.12.2026): fällige Impfungen,
// Parasitenbehandlungen und Tierarzttermine über alle eigenen Hunde.
// Reine Funktionen, nur lesend. Gleiche Tagesrechnung wie die Gesundheitsakte
// (healthDayDiff). Ältere Einträge derselben Impfung bzw. Behandlung werden
// übergangen, sobald es einen neueren Eintrag gibt — sonst stünde eine längst
// erneuerte Impfung als «überfällig» da.
import { healthDayDiff } from '@/features/dogs/healthOverview';

export type HomeDueKind = 'vaccination' | 'parasite' | 'vet';

export interface HomeDueItem {
  id: string;
  kind: HomeDueKind;
  dogId: string;
  dogName: string;
  title: string;          // Impfstoff/Behandlung/Grund (leer → Aufrufer setzt Standardtext)
  parasiteType: string | null;
  date: string;           // Fälligkeit bzw. Termin
  days: number;           // < 0 = überfällig
}

export interface HomeDueVaccination { id: string; dog_id: string; vaccine_type: string; vaccine_name: string | null; administered_on: string; next_due_on: string | null }
export interface HomeDueParasite { id: string; dog_id: string; treatment_date: string; product: string | null; treatment_type?: string | null; next_due_date: string | null }
export interface HomeDueVet { id: string; dog_id: string; appointment_at: string; reason: string | null; status: string | null }

// Zeitfenster: kommende 60 Tage; Überfälliges bis 90 Tage zurück.
export const DUE_AHEAD_DAYS = 60;
export const DUE_OVERDUE_DAYS = 90;
export const DUE_MAX_ITEMS = 4;

const norm = (value: string | null | undefined) => (value ?? '').trim().toLowerCase();
const validDate = (value: string | null | undefined): value is string => !!value && Number.isFinite(Date.parse(value));

// Pro Hund und Art nur der neueste Eintrag zählt.
function latestBy<T>(rows: T[], key: (row: T) => string, date: (row: T) => string): T[] {
  const best = new Map<string, T>();
  for (const row of rows) {
    const k = key(row);
    const current = best.get(k);
    if (!current || date(row).localeCompare(date(current)) > 0) best.set(k, row);
  }
  return [...best.values()];
}

export function buildHomeDueItems(
  input: {
    dogs: { id: string; name: string }[];
    vaccinations: HomeDueVaccination[];
    parasites: HomeDueParasite[];
    vets: HomeDueVet[];
  },
  now = new Date(),
  limit = DUE_MAX_ITEMS,
): HomeDueItem[] {
  const names = new Map(input.dogs.map(d => [d.id, d.name]));
  const own = <T extends { dog_id: string }>(rows: T[]) => rows.filter(r => names.has(r.dog_id));
  const items: HomeDueItem[] = [];
  const add = (item: Omit<HomeDueItem, 'days' | 'dogName'>) => {
    const days = healthDayDiff(item.date, now);
    if (days > DUE_AHEAD_DAYS || days < -DUE_OVERDUE_DAYS) return;
    items.push({ ...item, dogName: names.get(item.dogId) ?? '', days });
  };

  latestBy(own(input.vaccinations), r => `${r.dog_id}|${norm(r.vaccine_type)}|${norm(r.vaccine_name)}`, r => r.administered_on)
    .filter(r => validDate(r.next_due_on))
    .forEach(r => add({ id: `v-${r.id}`, kind: 'vaccination', dogId: r.dog_id, title: r.vaccine_name || r.vaccine_type, parasiteType: null, date: r.next_due_on as string }));

  latestBy(own(input.parasites), r => `${r.dog_id}|${norm(r.treatment_type ?? 'deworming')}`, r => r.treatment_date)
    .filter(r => validDate(r.next_due_date))
    .forEach(r => add({ id: `p-${r.id}`, kind: 'parasite', dogId: r.dog_id, title: r.product ?? '', parasiteType: r.treatment_type ?? null, date: r.next_due_date as string }));

  // Tierarzt: nur kommende, nicht abgesagte/abgeschlossene Termine.
  own(input.vets)
    .filter(r => validDate(r.appointment_at) && r.status !== 'cancelled' && r.status !== 'completed' && new Date(r.appointment_at) >= now)
    .forEach(r => add({ id: `vet-${r.id}`, kind: 'vet', dogId: r.dog_id, title: r.reason ?? '', parasiteType: null, date: r.appointment_at }));

  return items
    .sort((a, b) => a.days - b.days || a.date.localeCompare(b.date) || a.id.localeCompare(b.id))
    .slice(0, limit);
}
