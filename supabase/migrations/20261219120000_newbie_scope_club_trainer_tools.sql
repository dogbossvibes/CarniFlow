-- ============================================================================
-- 20261219120000_newbie_scope_club_trainer_tools.sql
-- Abo-Umfang neuer Funktionen (Entscheide der Nutzerin 2026-12-08):
--
--   A) Zughundesport: eigenes NEWBIE-Kontingent «2 Läufe pro Kalendermonat».
--   B) Vereinsprüfung NEU anlegen und «Termine ausgeben» nur noch mit Vereinsplatz in
--      dieser Gruppe oder Trainer-Abo (nicht mehr mit Active allein).
--   C) Trainer-Hub-Werkzeuge (Mitteilungen, Mini-Umfragen, Training fällt aus,
--      Terminumfrage an Gruppen) und der Trainer Hub im Browser nur noch mit
--      Vereinsplatz in der Gruppe oder Trainer-Abo.
--
-- Rein additiv, keine Daten werden verändert oder gelöscht:
--   * Bestehende Prüfungen, Ergebnisse, Gelände, Trainingstage, Mitteilungen, Umfragen
--     bleiben sichtbar und bearbeitbar (Bearbeiten prüft weiterhin gd_active wie bisher).
--   * Gesperrt wird nur das NEU-Anlegen, über BEFORE-INSERT-Trigger. Die bestehenden
--     Funktionen (training_group_exam_v1, plan_batch_create, group_announce,
--     group_poll_create, trainer_cancel_trainings, umfrage_create_v2) bleiben unverändert.
--   * Ohne angemeldete Person (auth.uid() null: Wartung, Service-Role, Cron) greifen die
--     Trigger nicht.
--   * Abgelehnt wird mit errcode 42501 und message CLUB_PLAN_REQUIRED (die ganze Aktion
--     wird zurückgerollt, es entsteht nichts halb).
--
-- Rückweg: Trigger trg_anyvo_require_club_or_trainer_* entfernen, trainer_web_access
-- wie in 20261217120000 und das Kontingent wie in 20261125180000 zurücksetzen.
-- Anwendung: zuerst Staging; Production NUR mit ausdrücklicher Freigabe (MASTER II).
-- ============================================================================

-- ── A) Zughund-Kontingent ──────────────────────────────────────────────────

do $$
declare r record;
begin
  for r in
    select c.conname
      from pg_constraint c
     where c.conrelid = 'public.newbie_quota_claims'::regclass
       and c.contype = 'c'
       and pg_get_constraintdef(c.oid) ilike '%kind%'
  loop
    execute format('alter table public.newbie_quota_claims drop constraint %I', r.conname);
  end loop;
end $$;

alter table public.newbie_quota_claims
  add constraint newbie_quota_claims_kind_check
  check (kind in ('training', 'track', 'mantrail', 'zughund'));

-- Limits (single source of truth): dog = 1 · training = 2 · track = 1 · mantrail = 1 · zughund = 2
create or replace function public.newbie_quota_limit(p_kind text)
returns int language sql immutable as $$
  select case p_kind when 'dog' then 1 when 'training' then 2 when 'track' then 1 when 'mantrail' then 1
                     when 'zughund' then 2 else 0 end
$$;

-- Wortgleich zu 20261125180000, nur 'zughund' zusätzlich erlaubt.
create or replace function public.claim_newbie_quota(p_kind text, p_ref text)
returns table(success boolean, used int, "limit" int)
language plpgsql security definer set search_path = public as $$
declare
  v_uid    uuid := auth.uid();
  v_limit  int  := newbie_quota_limit(p_kind);
  v_period text := to_char(timezone('utc', now()), 'YYYY-MM');
  v_used   int;
begin
  if v_uid is null then return query select false, 0, v_limit; return; end if;
  if p_kind not in ('training','track','mantrail','zughund') then return query select false, 0, v_limit; return; end if;

  -- Premium → unbegrenzt; nichts zählen, nichts einfügen.
  if is_pro_member(v_uid) then return query select true, 0, 2147483647; return; end if;

  perform pg_advisory_xact_lock(hashtext(v_uid::text || ':' || p_kind));

  -- Idempotent: dieselbe ref_id bereits beansprucht → erlauben (Offline/Retry/Sync).
  if exists (select 1 from newbie_quota_claims
             where user_id = v_uid and kind = p_kind and ref_id = p_ref) then
    select count(*) into v_used from newbie_quota_claims
      where user_id = v_uid and kind = p_kind and period = v_period;
    return query select true, v_used, v_limit; return;
  end if;

  select count(*) into v_used from newbie_quota_claims
    where user_id = v_uid and kind = p_kind and period = v_period;
  if v_used >= v_limit then return query select false, v_used, v_limit; return; end if;

  insert into newbie_quota_claims(user_id, kind, period, ref_id)
    values (v_uid, p_kind, v_period, p_ref);
  return query select true, v_used + 1, v_limit;
end; $$;

grant execute on function public.claim_newbie_quota(text, text) to authenticated;

-- ── Gemeinsame Prüfung: Vereinsplatz in dieser Gruppe oder Trainer-Abo ─────

create or replace function public.club_seat_in_group(p_group uuid, p_user uuid)
 returns boolean
 language sql
 stable security definer
 set search_path to ''
as $function$
 select p_group is not null and p_user is not null and exists (
  select 1 from public.club_plans cp
  where cp.group_id = p_group and cp.ended_at is null and cp.active_until > clock_timestamp()
    and coalesce(public.club_plan_rank(cp.id, p_user), 2147483647) <= cp.seat_limit
 )
$function$;
revoke all on function public.club_seat_in_group(uuid, uuid) from public, anon, authenticated;
grant execute on function public.club_seat_in_group(uuid, uuid) to service_role;

create or replace function public.club_or_trainer_tools(p_group uuid, p_user uuid)
 returns boolean
 language sql
 stable security definer
 set search_path to ''
as $function$
 select p_user is not null and (
   coalesce((select uc.trainer_module from public.user_capabilities uc where uc.user_id = p_user), false)
   or public.club_seat_in_group(p_group, p_user))
$function$;
revoke all on function public.club_or_trainer_tools(uuid, uuid) from public, anon, authenticated;
grant execute on function public.club_or_trainer_tools(uuid, uuid) to service_role;

-- Ein Trigger für alle vier Tabellen; die Gruppe steht immer in new.group_id.
create or replace function public.anyvo_require_club_or_trainer()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare u uuid := auth.uid();
begin
  if u is null then return new; end if;
  if not public.club_or_trainer_tools(new.group_id, u) then
    raise exception using errcode = '42501', message = 'CLUB_PLAN_REQUIRED';
  end if;
  return new;
end
$function$;
revoke all on function public.anyvo_require_club_or_trainer() from public, anon, authenticated;

-- ── B) Vereinsprüfung neu anlegen, Termine ausgeben ────────────────────────

drop trigger if exists trg_anyvo_require_club_or_trainer_exam on public.training_private_exams;
create trigger trg_anyvo_require_club_or_trainer_exam
  before insert on public.training_private_exams
  for each row execute function public.anyvo_require_club_or_trainer();

-- Nur Termine aus «Termine ausgeben» (batch_id gesetzt); einzelne Trainingstage bleiben wie bisher.
drop trigger if exists trg_anyvo_require_club_or_trainer_batch on public.training_private_plans;
create trigger trg_anyvo_require_club_or_trainer_batch
  before insert on public.training_private_plans
  for each row when (new.batch_id is not null)
  execute function public.anyvo_require_club_or_trainer();

-- ── C) Trainer-Hub-Werkzeuge ───────────────────────────────────────────────

-- Mitteilungen, Mini-Umfragen und «Training fällt aus» entstehen als Chatnachricht dieser Arten.
-- Normale Chatnachrichten (kind = 'text') bleiben für alle Mitglieder frei.
drop trigger if exists trg_anyvo_require_club_or_trainer_announce on public.group_chat_messages;
create trigger trg_anyvo_require_club_or_trainer_announce
  before insert on public.group_chat_messages
  for each row when (new.kind in ('announcement', 'poll'))
  execute function public.anyvo_require_club_or_trainer();

-- Terminumfrage an Gruppen (je Gruppe eine Zeile).
drop trigger if exists trg_anyvo_require_club_or_trainer_umfrage on public.umfrage_gruppen;
create trigger trg_anyvo_require_club_or_trainer_umfrage
  before insert on public.umfrage_gruppen
  for each row execute function public.anyvo_require_club_or_trainer();

-- Browser-Trainer-Hub: Leitung einer laufenden Gruppe UND (Trainer-Abo oder Vereinsplatz dort).
create or replace function public.trainer_web_access(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1 from public.training_private_groups g
    where g.ended_at is null and public.group_chat_can_announce(g.id, p_user)
      and public.club_or_trainer_tools(g.id, p_user));
$$;
revoke all on function public.trainer_web_access(uuid) from public, anon, authenticated;
grant execute on function public.trainer_web_access(uuid) to service_role;
