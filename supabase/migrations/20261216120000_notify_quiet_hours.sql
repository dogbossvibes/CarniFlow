-- Trainer Hub Stufe 4a: Ruhezeiten für Mitteilungen
-- (Mockup trainerhub/mockup-3-weitere-ideen.png «Ruhezeiten», Freigabe der Nutzerin 2026-12-06).
--
-- Mitteilungen, Mini-Umfragen (Art 'group_announcement') und Terminumfrage-Pushes
-- (Art 'umfrage'), die zwischen 21:00 und 07:00 Uhr (Europe/Zurich) entstehen, werden
-- erst um 07:00 Uhr verschickt. Der Text im Gruppenchat erscheint sofort, nur die Push wartet.
-- Alle anderen Arten (Fährte liegt, Beitrittsanfrage, normale Chat-Nachricht usw.) bleiben
-- unverändert sofort.
--
-- Rein additiv:
--   * group_notify_outbox.send_after (leer = sofort, wie bisher).
--   * BEFORE-INSERT-Trigger setzt send_after nur für die beiden Arten in der Ruhezeit.
--   * group_notify_send wird ersetzt: einzige Änderung ist der Filter auf send_after.
-- Datenwirkung: keine bestehende Zeile wird geändert oder gelöscht.
-- Reihenfolge: nach 20261215140000_trainer_cancel_polls.sql.

begin;

set check_function_bodies = off;

alter table public.group_notify_outbox add column if not exists send_after timestamptz;
create index if not exists group_notify_outbox_pending_idx on public.group_notify_outbox (created_at)
  where sent_at is null;

-- Nächster Versandzeitpunkt: in der Ruhezeit 07:00 Uhr Ortszeit, sonst null (sofort).
create or replace function public.group_notify_quiet_until(p_at timestamptz)
returns timestamptz
language sql
immutable
set search_path to ''
as $function$
  select case
    when extract(hour from (p_at at time zone 'Europe/Zurich')) >= 21
      then ((date_trunc('day', p_at at time zone 'Europe/Zurich') + interval '1 day 7 hours') at time zone 'Europe/Zurich')
    when extract(hour from (p_at at time zone 'Europe/Zurich')) < 7
      then ((date_trunc('day', p_at at time zone 'Europe/Zurich') + interval '7 hours') at time zone 'Europe/Zurich')
  end;
$function$;
revoke all on function public.group_notify_quiet_until(timestamptz) from public, anon, authenticated;

create or replace function public.group_notify_quiet_hours()
returns trigger
language plpgsql
set search_path to ''
as $function$
begin
  if new.send_after is null and new.kind in ('group_announcement', 'umfrage') then
    new.send_after := public.group_notify_quiet_until(coalesce(new.created_at, clock_timestamp()));
  end if;
  return new;
end $function$;
revoke all on function public.group_notify_quiet_hours() from public, anon, authenticated;

drop trigger if exists group_notify_quiet_hours on public.group_notify_outbox;
create trigger group_notify_quiet_hours before insert on public.group_notify_outbox
  for each row execute function public.group_notify_quiet_hours();

-- Wie 20261116170000; neu nur: Zeilen mit send_after in der Zukunft warten.
create or replace function public.group_notify_send()
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
 set lock_timeout to '1s'
as $function$
declare batch jsonb; ids bigint[]; response record; sent integer:=0;
begin
 if not pg_try_advisory_xact_lock(hashtextextended('anyvo-group-notify-v1',0)) then return jsonb_build_object('skipped',true); end if;
 delete from public.group_notify_outbox where created_at<clock_timestamp()-interval '7 days' or (sent_at is null and attempts>=10);
 select array_agg(o.id), jsonb_agg(jsonb_build_object('to',p.push_token,'title',o.title,'body',o.body,'sound','default','data',o.data))
  into ids, batch
  from (select * from public.group_notify_outbox where sent_at is null
          and (send_after is null or send_after<=clock_timestamp())
        order by created_at limit 100 for update skip locked) o
  join public.profiles p on p.id=o.user_id and p.push_token is not null;
 -- Ohne Token (abgemeldet): nicht weiter versuchen.
 update public.group_notify_outbox o set sent_at=clock_timestamp() where o.sent_at is null
  and not exists(select 1 from public.profiles p where p.id=o.user_id and p.push_token is not null);
 if ids is null then return jsonb_build_object('sent',0); end if;
 update public.group_notify_outbox set attempts=attempts+1 where id=any(ids);
 if to_regprocedure('anyvo_monitor_http.http_post(character varying,character varying,character varying)') is null then
  return jsonb_build_object('sent',0,'transport','missing');
 end if;
 begin
  perform anyvo_monitor_http.http_reset_curlopt();
  if not (anyvo_monitor_http.http_set_curlopt('CURLOPT_TIMEOUT_MS','8000')
   and anyvo_monitor_http.http_set_curlopt('CURLOPT_CONNECTTIMEOUT_MS','3000')
   and anyvo_monitor_http.http_set_curlopt('CURLOPT_SSL_VERIFYPEER','1')
   and anyvo_monitor_http.http_set_curlopt('CURLOPT_SSL_VERIFYHOST','2')) then
   return jsonb_build_object('sent',0,'transport','configuration_failed');
  end if;
  select status into response from anyvo_monitor_http.http_post('https://exp.host/--/api/v2/push/send'::varchar, batch::text::varchar, 'application/json'::varchar);
 exception when others then
  -- Fehlertexte können Push-Tokens enthalten: nie speichern oder weitergeben.
  return jsonb_build_object('sent',0,'transport','delivery_failed');
 end;
 if response.status=200 then
  update public.group_notify_outbox set sent_at=clock_timestamp() where id=any(ids);
  sent:=array_length(ids,1);
 end if;
 return jsonb_build_object('sent',sent,'httpStatus',response.status);
end $function$;

revoke all on function public.group_notify_send() from public, anon, authenticated;
grant execute on function public.group_notify_send() to service_role;

reset check_function_bodies;

commit;
