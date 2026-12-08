import { readFileSync } from 'fs';
import { NEWBIE_QUOTA, quotaLimit } from '@/features/subscription/plans';

// Statischer Vertrag der Migration zum Abo-Umfang (Entscheide der Nutzerin 2026-12-08):
// Zughund-Kontingent, Vereinsprüfung/Termine ausgeben und Trainer-Hub-Werkzeuge nur mit
// Vereinsplatz oder Trainer-Abo. Rein additiv: nur Neu-Anlegen wird gesperrt.
const sql = readFileSync('supabase/migrations/20261219120000_newbie_scope_club_trainer_tools.sql', 'utf8');
const body = sql.replace(/--.*$/gm, '');
const prev = readFileSync('supabase/migrations/20261125180000_newbie_mantrail_quota.sql', 'utf8').replace(/--.*$/gm, '');

const fnBody = (src: string, name: string) => {
  const start = src.indexOf(`function public.${name}(`);
  expect(start).toBeGreaterThan(-1);
  return src.slice(start, src.indexOf('$$;', src.indexOf('as $$', start)));
};

describe('Migration newbie_scope_club_trainer_tools', () => {
  it('ändert keine Daten: kein delete/update/truncate, keine Tabelle oder Funktion gelöscht', () => {
    expect(body).not.toMatch(/\b(delete\s+from|update\s+\w|truncate|drop\s+table|drop\s+function)\b/i);
    // Einziges insert ist der unveränderte Claim in claim_newbie_quota.
    expect(body.match(/insert into/gi)).toHaveLength(1);
  });

  it('Zughund: 2 Läufe pro Monat, sonst wortgleich zum bisherigen Claim', () => {
    expect(body).toContain("check (kind in ('training', 'track', 'mantrail', 'zughund'))");
    expect(body).toContain("when 'zughund' then 2 else 0 end");
    expect(NEWBIE_QUOTA.zughund).toBe(2);
    expect(quotaLimit(true, 'zughund')).toBe(Infinity);
    const now = fnBody(body, 'claim_newbie_quota').replace("'training','track','mantrail','zughund'", "'training','track','mantrail'");
    const before = fnBody(prev, 'claim_newbie_quota');
    const norm = (s: string) => s.replace(/\s+/g, ' ').trim();
    expect(norm(now)).toBe(norm(before));
  });

  it('sperrt nur das Neu-Anlegen (BEFORE INSERT), nie Bearbeiten oder Lesen', () => {
    const triggers = body.match(/create trigger[\s\S]*?;/gi) ?? [];
    expect(triggers).toHaveLength(4);
    for (const t of triggers) {
      expect(t).toMatch(/before insert on public\./i);
      expect(t).not.toMatch(/update|delete/i);
    }
    expect(body).toMatch(/before insert on public\.training_private_exams/);
    expect(body).toMatch(/before insert on public\.training_private_plans\s+for each row when \(new\.batch_id is not null\)/);
    expect(body).toMatch(/before insert on public\.group_chat_messages\s+for each row when \(new\.kind in \('announcement', 'poll'\)\)/);
    expect(body).toMatch(/before insert on public\.umfrage_gruppen/);
  });

  it('normale Chatnachrichten und einzelne Trainingstage bleiben frei', () => {
    expect(body).not.toMatch(/new\.kind in \([^)]*'text'/);
    expect(body).not.toMatch(/before insert on public\.training_private_plans\s+for each row execute/);
  });

  it('Recht = Trainer-Abo oder Vereinsplatz in DIESER Gruppe; ohne Anmeldung greift nichts', () => {
    expect(body).toContain('cp.group_id = p_group');
    expect(body).toContain('coalesce(public.club_plan_rank(cp.id, p_user), 2147483647) <= cp.seat_limit');
    expect(body).toContain('uc.trainer_module from public.user_capabilities uc where uc.user_id = p_user');
    expect(body).toContain('if u is null then return new; end if;');
    expect(body).toContain("message = 'CLUB_PLAN_REQUIRED'");
  });

  it('Browser-Trainer-Hub verlangt zusätzlich Abo; Hilfsfunktionen nicht für Clients aufrufbar', () => {
    expect(fnBody(body, 'trainer_web_access')).toContain('public.club_or_trainer_tools(g.id, p_user)');
    expect(fnBody(body, 'trainer_web_access')).toContain('public.group_chat_can_announce(g.id, p_user)');
    for (const fn of ['club_seat_in_group(uuid, uuid)', 'club_or_trainer_tools(uuid, uuid)', 'trainer_web_access(uuid)']) {
      expect(body).toContain(`revoke all on function public.${fn} from public, anon, authenticated;`);
    }
    expect(body).not.toMatch(/to anon|to public|to authenticated, service_role/i);
  });
});
