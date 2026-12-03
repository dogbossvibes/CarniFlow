-- 20261208120000_club_web_access.sql
-- Browser-Planer nur für Vereine: Wer darf die Browser-Ansicht nach der Anmeldung öffnen?
--
-- Regel (serverseitig entschieden, nicht im Browser):
--   Besitzer:in oder Organisator:in einer laufenden Vereinsgruppe mit Vereinsplatz
--   (laufender Plan «Verein» oder «Verein Plus», Platz nach der Platzregel aus 20261130180000).
--   Mitglieder ohne Rolle haben keinen Browser-Zugang, auch nicht mit «Verein Plus».
--
-- Rein additiv: zwei neue Funktionen, keine Tabelle, keine Daten werden geändert.
-- Die Daten selbst schützen weiterhin die bestehenden Gruppen-RPCs (nur Mitglieder sehen ihre
-- Gruppe; Skizzen nur Leitung/Leger:in). Diese Prüfung entscheidet nur über den Zugang zur
-- Browser-Ansicht; ohne Zugang lädt der Browser keine Gruppen- oder Prüfungsdaten.

create or replace function public.club_web_access(p_user uuid)
 returns boolean
 language sql
 stable security definer
 set search_path to ''
as $function$
 select p_user is not null and exists (
  select 1
  from public.club_plans cp
  join public.training_private_groups g on g.id = cp.group_id and g.ended_at is null
  join public.training_private_members m on m.group_id = cp.group_id and m.user_id = p_user and m.left_at is null
  where cp.ended_at is null and cp.active_until > clock_timestamp()
    and (m.user_id = g.owner_id or m.role = 'organizer')
    and coalesce(public.club_plan_rank(cp.id, p_user), 2147483647) <= cp.seat_limit
 )
$function$;

revoke all on function public.club_web_access(uuid) from public, anon, authenticated;
grant execute on function public.club_web_access(uuid) to service_role;

-- Für die Browser-Ansicht: nur das eigene Ergebnis, ohne Gruppen- oder Plandetails.
create or replace function public.club_web_access_v1()
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to ''
as $function$
declare
 u uuid := auth.uid();
begin
 if u is null then raise exception using errcode='42501', message='CLUB_UNAVAILABLE'; end if;
 return jsonb_build_object('version', 1, 'serverNowMs', public.training_private_ms(clock_timestamp()),
  'allowed', public.club_web_access(u));
end $function$;

revoke all on function public.club_web_access_v1() from public, anon;
grant execute on function public.club_web_access_v1() to authenticated, service_role;
