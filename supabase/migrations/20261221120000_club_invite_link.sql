-- Vereinslink (Entscheid der Nutzerin 2026-12-11, Thread «Vereins-Ablauf in der App einfach machen»):
-- Einladungscodes von Gruppen mit laufendem Vereins-Abo gelten 30 Tage und reichen für so viele
-- Personen, wie das Abo Plätze hat (mindestens 8 wie bisher). Jede Anfrage bestätigt weiterhin
-- die Leitung. Alle anderen Gruppen bleiben bei 24 Stunden und 8 Personen.
--
-- Rein additiv: training_group_join_v1 bleibt unverändert. Ein BEFORE-INSERT-Trigger passt nur
-- neu erstellte Codes an; bestehende Codes, Anfragen und Mitgliedschaften werden nicht berührt.
-- Die Antwort von code_create («returning *») zeigt die angepassten Werte automatisch.

-- Bisher höchstens 50 Nutzungen je Code; Verein Plus 60 braucht mehr. Nur erweitert, nie verengt.
alter table public.training_private_join_codes drop constraint if exists training_private_join_codes_uses_check;
alter table public.training_private_join_codes add constraint training_private_join_codes_uses_check
  check (max_uses between 1 and 500 and uses between 0 and max_uses);

create or replace function public.training_private_club_invite_defaults()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare seats integer;
begin
 select max(p.seat_limit) into seats from public.club_plans p
  where p.group_id = new.group_id and p.ended_at is null and p.active_until > clock_timestamp();
 if seats is not null then
  new.expires_at := greatest(new.expires_at, clock_timestamp() + interval '30 days');
  new.max_uses := least(500, greatest(new.max_uses, seats));
 end if;
 return new;
end $function$;

revoke all on function public.training_private_club_invite_defaults() from public, anon, authenticated;

drop trigger if exists training_private_join_codes_club_defaults on public.training_private_join_codes;
create trigger training_private_join_codes_club_defaults
 before insert on public.training_private_join_codes
 for each row execute function public.training_private_club_invite_defaults();
