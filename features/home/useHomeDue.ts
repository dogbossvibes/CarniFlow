import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { DUE_MAX_ITEMS, buildHomeDueItems, type HomeDueParasite, type HomeDueVaccination, type HomeDueVet } from './homeDue';

// Lädt nur die Spalten, die «Als Nächstes» braucht, für alle eigenen Hunde in
// drei Abfragen (statt der ganzen Gesundheitsakte je Hund). Nur lesend; die
// Zugriffsregeln (RLS) der Tabellen gelten unverändert.
const ROW_LIMIT = 500;

export function useHomeDue(dogs: { id: string; name: string }[], enabled: boolean) {
  const ids = dogs.map(d => d.id).sort();
  const query = useQuery({
    queryKey: ['homeDue', ids],
    enabled: enabled && ids.length > 0,
    staleTime: 60_000,
    queryFn: async () => {
      const [vac, par, vet] = await Promise.all([
        supabase.from('dog_health_vaccinations')
          .select('id, dog_id, vaccine_type, vaccine_name, administered_on, next_due_on')
          .in('dog_id', ids).order('administered_on', { ascending: false }).limit(ROW_LIMIT),
        supabase.from('dog_deworming_entries')
          .select('id, dog_id, treatment_date, product, treatment_type, next_due_date')
          .in('dog_id', ids).order('treatment_date', { ascending: false }).limit(ROW_LIMIT),
        supabase.from('dog_vet_appointments')
          .select('id, dog_id, appointment_at, reason, status')
          .in('dog_id', ids).gte('appointment_at', new Date().toISOString())
          .order('appointment_at', { ascending: true }).limit(ROW_LIMIT),
      ]);
      // Ein Bereich mit Fehler blendet nur sich selbst aus, nie die ganze Karte.
      return {
        vaccinations: (vac.error ? [] : vac.data ?? []) as HomeDueVaccination[],
        parasites: (par.error ? [] : par.data ?? []) as HomeDueParasite[],
        vets: (vet.error ? [] : vet.data ?? []) as HomeDueVet[],
        failed: !!(vac.error || par.error || vet.error),
      };
    },
  });
  // Alle Fälligkeiten im Zeitfenster; die Karte zeigt die ersten vier, die
  // Zahl oben zählt alle in den nächsten 30 Tagen.
  const all = query.data ? buildHomeDueItems({ dogs, ...query.data }, new Date(), Number.POSITIVE_INFINITY) : [];
  const items = all.slice(0, DUE_MAX_ITEMS);
  const soonCount = all.filter(item => item.days <= 30).length;
  return { items, soonCount, loading: query.isPending && enabled && ids.length > 0, failed: query.data?.failed ?? false, refetch: query.refetch };
}
