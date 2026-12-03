-- Gruppenchat: Nachrichten gelöschter Konten zeigen «Gelöschtes Konto»
-- (Entscheid der Nutzerin 2026-12-03).
--
-- Beim Löschen eines Kontos setzt der Fremdschlüssel sender_id auf null.
-- Ab jetzt:
--   * group_chat_message_json liefert für solche Nachrichten keinen Namen mehr,
--     sondern sender_deleted = true; die App zeigt «Gelöschtes Konto».
--     Das gilt auch für Nachrichten, deren Konto schon vor dieser Migration
--     gelöscht wurde. Die Spalte sender_name wird dafür nicht verändert.
--   * Ein Trigger ersetzt den gespeicherten Namen durch '—', sobald sender_id
--     durch eine Kontolöschung auf null fällt. Er greift nur bei diesem
--     Übergang (nicht null → null), nie bei anderen Änderungen.
-- Text der Nachrichten, Zeitpunkte, Meldungen: unverändert.

begin;

create or replace function public.group_chat_message_json(m public.group_chat_messages, p_viewer uuid)
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select jsonb_build_object(
    'id', m.id,
    'sender_id', m.sender_id,
    'sender_name', case when m.sender_id is null then null else m.sender_name end,
    'sender_deleted', m.sender_id is null,
    'sender_is_leader', coalesce(public.group_chat_role(m.group_id, m.sender_id) = 'leader', false),
    'mine', m.sender_id = p_viewer,
    'body', case when m.withdrawn_at is null and m.hidden_at is null then m.body end,
    'state', case when m.withdrawn_at is not null then 'withdrawn' when m.hidden_at is not null then 'hidden' else 'visible' end,
    'created_at', m.created_at);
$$;
revoke all on function public.group_chat_message_json(public.group_chat_messages, uuid) from public, anon, authenticated;

create or replace function public.group_chat_forget_sender_name()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if old.sender_id is not null and new.sender_id is null then
    new.sender_name := '—';
  end if;
  return new;
end;
$$;
revoke all on function public.group_chat_forget_sender_name() from public, anon, authenticated;

drop trigger if exists group_chat_forget_sender_name on public.group_chat_messages;
create trigger group_chat_forget_sender_name before update of sender_id on public.group_chat_messages
  for each row execute function public.group_chat_forget_sender_name();

commit;
