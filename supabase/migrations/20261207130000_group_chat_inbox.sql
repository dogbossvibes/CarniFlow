-- ANYVO Connect: alle Gruppenchats der Person in einem Aufruf
-- (Übersicht und Ungelesen-Zahl, Mockup freigegeben 2026-12-03).
--
-- Rein additiv: eine neue lesende Funktion, keine Tabellen- oder Datenänderung.
-- Sie liefert dieselben Inhalte wie group_chat_summary, nur für alle Gruppen, in
-- denen die Person Leitung oder aktives Mitglied ist. Blockierte Personen,
-- zurückgezogene und ausgeblendete Nachrichten zählen nicht.

begin;

create or replace function public.group_chat_inbox()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'group_id', g.id,
      'title', g.title,
      'open', g.ended_at is null,
      'last', (
        select public.group_chat_message_json(m, v_uid)
        from public.group_chat_messages m
        where m.group_id = g.id and m.withdrawn_at is null and m.hidden_at is null
          and not public.group_chat_blocked(v_uid, m.sender_id)
        order by m.created_at desc limit 1),
      'unread', (
        select count(*)
        from public.group_chat_messages m
        left join public.group_chat_reads r on r.group_id = g.id and r.user_id = v_uid
        where m.group_id = g.id and m.sender_id is distinct from v_uid
          and m.withdrawn_at is null and m.hidden_at is null
          and (r.last_read_at is null or m.created_at > r.last_read_at)
          and not public.group_chat_blocked(v_uid, m.sender_id))
    ))
    from public.training_private_groups g
    where g.owner_id = v_uid
       or exists (select 1 from public.training_private_members pm
                  where pm.group_id = g.id and pm.user_id = v_uid and pm.left_at is null)
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.group_chat_inbox() from public, anon;
grant execute on function public.group_chat_inbox() to authenticated;

commit;
