-- Konto löschen: alle eigenen Zeilen gehen mit dem Konto in EINER Transaktion mit.
--
-- Befund 19.12.2026 (Production, nur gelesen): Fünf Fremdschlüssel auf auth.users hatten keine
-- Löschregel. Für Personen mit Abo-Beleg, eigener Umfrage, Umfrage-Antwort oder -Einladung scheiterte
-- damit das Löschen des Kontos, nachdem delete-account Daten und Dateien schon entfernt hatte.
--
-- Wirkung nur beim Löschen eines Kontos. Heute ändert sich keine Zeile. Eine Umfrage der gelöschten
-- Person verschwindet wie bisher samt Terminen und Antworten; Antworten und Einladungen der Person in
-- fremden Umfragen gehen mit. Der Beleg-Vermerk muss weg, damit ein neues Konto den Kauf
-- wiederherstellen kann. Wiederholbar.
begin;

set local lock_timeout = '5s';

do $mig$
declare
  r record;
begin
  for r in select * from (values
    ('dogs',                        'owner_id',   'dogs_owner_id_fkey'),
    ('subscription_owned_receipts', 'owner_id',   'subscription_owned_receipts_owner_id_fkey'),
    ('trainer_umfragen',            'trainer_id', 'trainer_umfragen_trainer_id_fkey'),
    ('umfrage_antworten',           'user_id',    'umfrage_antworten_user_id_fkey'),
    ('umfrage_einladungen',         'user_id',    'umfrage_einladungen_user_id_fkey')
  ) as t(tab, col, con) loop
    if to_regclass('public.' || r.tab) is null then continue; end if;
    execute format('alter table public.%I drop constraint if exists %I', r.tab, r.con);
    execute format('alter table public.%I add constraint %I foreign key (%I) references auth.users(id) on delete cascade', r.tab, r.con, r.col);
  end loop;

  -- Kontrolle: kein Fremdschlüssel aus public darf das Löschen eines Kontos noch blockieren.
  if exists (
    select 1 from pg_constraint c
    where c.contype = 'f' and c.confrelid = 'auth.users'::regclass
      and c.connamespace = 'public'::regnamespace and c.confdeltype in ('a', 'r')
  ) then
    raise exception 'ACCOUNT_DELETE_STILL_BLOCKED';
  end if;
end
$mig$;

commit;
