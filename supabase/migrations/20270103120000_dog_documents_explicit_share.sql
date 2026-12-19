-- Hundedokumente (Versicherung, Zucht, Sport, Sonstiges) nur mit ausdrücklicher Freigabe.
--
-- Bisher galt das nur für Kontakte. Andere angenommene Verbindungen (Trainer, Gesundheitskontakt)
-- durften diese Dokumente pauschal lesen. Jetzt braucht jede Verbindung view_documents = true.
-- Gesundheitsdokumente laufen unverändert über die eigenen Gesundheits-Freigaben.
-- Eigentümer:innen sehen ihre Dokumente unverändert. Keine Daten werden verändert. Wiederholbar.
begin;

create or replace function public.can_view_legacy_dog_document(p_dog_id uuid)
returns boolean
language sql
security definer
stable
set search_path = pg_catalog, public
as $$
  select exists (
    select 1
    from public.dogs d
    join public.connections c on c.owner_user_id = d.owner_id
    join public.connection_permissions p on p.connection_id = c.id
    where d.id = p_dog_id
      and c.connected_user_id = auth.uid()
      and c.status = 'accepted'
      and p.view_documents
  );
$$;

commit;
