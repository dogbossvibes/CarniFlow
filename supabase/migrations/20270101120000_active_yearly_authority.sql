-- Active-Jahresabo auf dem Server anerkennen.
--
-- Befund 19.12.2026 (Production, nur gelesen): App, Normalizer und Katalog kennen
-- 'anyvo_active_yearly' seit #488. Die beiden Datenbankfunktionen, die einen geprüften
-- Beleg speichern, liessen aber nur das Monatsprodukt zu ('OWNERSHIP_PRODUCT' bzw.
-- 'SUBSCRIPTION_INVALID_SNAPSHOT'). Ein Jahreskauf wäre bezahlt, aber nie freigeschaltet.
--
-- Die Funktionen liegen nicht als SQL im Repo. Darum wird die vorhandene Fassung gezielt
-- ergänzt, statt sie neu abzuschreiben. Passt eine Stelle nicht genau einmal, bricht die
-- Migration ab und ändert nichts. Wiederholbar. Rechte und Besitz bleiben (create or replace).
-- Keine Tabelle und keine Kundendaten werden verändert.
begin;

create function pg_temp.anyvo_replace_once(p_src text, p_old text, p_new text)
returns text language plpgsql as $fn$
begin
  if (length(p_src) - length(replace(p_src, p_old, ''))) / length(p_old) <> 1 then
    raise exception 'ACTIVE_YEARLY_PATCH_MISMATCH';
  end if;
  return replace(p_src, p_old, p_new);
end
$fn$;

do $mig$
declare
  v_def text;
begin
  -- 1) Belege: Jahresprodukt zulassen. Es hängt am bestehenden Active-Entitlement.
  v_def := pg_get_functiondef('public.subscription_apply_owned_v1(jsonb,jsonb)'::regprocedure);
  if position('anyvo_active_yearly' in v_def) = 0 then
    v_def := pg_temp.anyvo_replace_once(v_def,
      $a$r->>'product' not in ('anyvo_active_monthly_10','anyvo_founder_active_monthly_8.00','anyvo_trainer_monthly_30.00') or r->>'entitlement' is distinct from r->>'product'$a$,
      $b$r->>'product' not in ('anyvo_active_monthly_10','anyvo_active_yearly','anyvo_founder_active_monthly_8.00','anyvo_trainer_monthly_30.00') or r->>'entitlement' is distinct from (case r->>'product' when 'anyvo_active_yearly' then 'anyvo_active_monthly_10' else r->>'product' end)$b$);
    -- Gleicher Rang wie das Monatsabo, sonst stünde das Jahresabo (else 99) über Trainer.
    v_def := pg_temp.anyvo_replace_once(v_def,
      $a$when 'anyvo_active_monthly_10' then 1 else 99 end$a$,
      $b$when 'anyvo_active_monthly_10' then 1 when 'anyvo_active_yearly' then 1 else 99 end$b$);
    execute v_def;
  end if;

  -- 2) Geprüfter Stand: Plan 'active' darf vom Monats- oder vom Jahresprodukt kommen.
  v_def := pg_get_functiondef('public.subscription_apply_verified_v1(uuid,jsonb,uuid)'::regprocedure);
  if position('anyvo_active_yearly' in v_def) = 0 then
    v_def := pg_temp.anyvo_replace_once(v_def,
      $a$case plan when 'active' then 'anyvo_active_monthly_10' when$a$,
      $b$case plan when 'active' then (case when p_snapshot->>'productId'='anyvo_active_yearly' then 'anyvo_active_yearly' else 'anyvo_active_monthly_10' end) when$b$);
    execute v_def;
  end if;
end
$mig$;

drop function pg_temp.anyvo_replace_once(text, text, text);

commit;
