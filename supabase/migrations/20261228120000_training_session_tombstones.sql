-- ANYVO Löschvermerk für Sitzungen (14.12.2026).
--
-- Anlass: Ein auf Gerät B gelöschter, nachgetragener Spaziergang blieb auf Gerät A stehen
-- und wurde beim Bearbeiten dort neu angelegt. Der Server löscht Sitzungen ganz; ein Gerät
-- konnte «gelöscht» nicht von «Upload nie angekommen» unterscheiden.
--
-- Rein additiv: eine neue Tabelle und zwei Trigger an training_sessions. Keine Änderung an
-- bestehenden Spalten oder Daten, keine Datenmigration. Die Trigger löschen nie eine
-- Sitzung und können ein Löschen oder Anlegen nie verhindern (Fehler werden geschluckt).
--
-- Gespeichert wird nur: Id der gelöschten Sitzung, Konto, Art (z. B. 'gassi'), Zeitpunkt und
-- die Id des Hundes, an dem die Sitzung hing. Kein Inhalt, keine Route, kein Name. Lesen nur durch das eigene Konto; schreiben kann
-- niemand direkt, nur der Trigger. Beim Löschen des Kontos verschwinden die Vermerke mit.
-- Vermerke älter als 400 Tage räumt der Trigger beiläufig weg (die App zeigt 400 Tage).
--
-- Ein Vermerk entsteht nur, wenn die Sitzung selbst gelöscht wird. Verschwindet sie, weil
-- ihr Hund gelöscht wird (Kaskade), entsteht keiner: Ein Spaziergang mit mehreren Hunden
-- hängt am ersten Hund und soll auf den Geräten für die anderen Hunde stehen bleiben.
-- Die App löscht beim Hund-Löschen die Sitzungen zuerst direkt und danach den Hund; die
-- dabei entstandenen Vermerke (jünger als 10 Minuten) nimmt ein Trigger am Hund wieder weg.

create table if not exists public.training_session_tombstones (
  session_id  uuid primary key,
  owner_id    uuid not null references auth.users(id) on delete cascade,
  kind        text,
  deleted_at  timestamptz not null default now(),
  dog_id      uuid
);

-- Wiederholbar auch dort, wo die Tabelle schon ohne dog_id besteht.
alter table public.training_session_tombstones add column if not exists dog_id uuid;

create index if not exists training_session_tombstones_dog_idx
  on public.training_session_tombstones (dog_id);

create index if not exists training_session_tombstones_owner_idx
  on public.training_session_tombstones (owner_id, deleted_at);

alter table public.training_session_tombstones enable row level security;

drop policy if exists training_session_tombstones_select on public.training_session_tombstones;
create policy training_session_tombstones_select on public.training_session_tombstones
  for select using (owner_id = auth.uid());

revoke all on public.training_session_tombstones from anon, authenticated;
grant select on public.training_session_tombstones to authenticated;

-- Nach dem Löschen einer Sitzung: Vermerk schreiben. Wird das Konto oder der Hund gerade
-- gelöscht (Kaskade), gibt es Konto bzw. Hund nicht mehr: dann kein Vermerk.
create or replace function public.training_session_note_deleted()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  begin
    insert into public.training_session_tombstones (session_id, owner_id, kind, dog_id)
    select old.id, old.owner_id, old.type, old.dog_id
    where exists (select 1 from auth.users u where u.id = old.owner_id)
      and exists (select 1 from public.dogs d where d.id = old.dog_id)
    on conflict (session_id) do update set deleted_at = now(), kind = excluded.kind, dog_id = excluded.dog_id;
    -- Aufräumen nur, wenn eben ein Vermerk entstand (nicht je Zeile einer Massenlöschung).
    if found then
      delete from public.training_session_tombstones
        where owner_id = old.owner_id and deleted_at < now() - interval '400 days';
    end if;
  exception when others then
    null; -- Der Vermerk darf ein Löschen nie verhindern.
  end;
  return old;
end;
$$;

-- Wird eine Sitzung mit derselben Id wieder angelegt (z. B. Upload von einem Gerät, das
-- sie noch hatte und ohne Netz geändert hat), gilt sie nicht mehr als gelöscht.
create or replace function public.training_session_clear_deleted()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  begin
    delete from public.training_session_tombstones where session_id = new.id;
  exception when others then
    null; -- Der Vermerk darf ein Anlegen nie verhindern.
  end;
  return new;
end;
$$;

-- Nach dem Löschen eines Hundes: Vermerke wegnehmen, die eben erst für seine Sitzungen
-- entstanden sind (die App löscht die Sitzungen unmittelbar vor dem Hund). Ältere Vermerke
-- bleiben: Das waren bewusst gelöschte Sitzungen.
create or replace function public.training_session_tombstones_dog_deleted()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  begin
    delete from public.training_session_tombstones
      where dog_id = old.id and deleted_at > now() - interval '10 minutes';
  exception when others then
    null; -- Der Vermerk darf das Löschen eines Hundes nie verhindern.
  end;
  return old;
end;
$$;

revoke all on function public.training_session_note_deleted() from public, anon, authenticated;
revoke all on function public.training_session_tombstones_dog_deleted() from public, anon, authenticated;
revoke all on function public.training_session_clear_deleted() from public, anon, authenticated;

drop trigger if exists training_sessions_note_deleted on public.training_sessions;
create trigger training_sessions_note_deleted
  after delete on public.training_sessions
  for each row execute function public.training_session_note_deleted();

drop trigger if exists dogs_clear_session_tombstones on public.dogs;
create trigger dogs_clear_session_tombstones
  after delete on public.dogs
  for each row execute function public.training_session_tombstones_dog_deleted();

drop trigger if exists training_sessions_clear_deleted on public.training_sessions;
create trigger training_sessions_clear_deleted
  after insert on public.training_sessions
  for each row execute function public.training_session_clear_deleted();
