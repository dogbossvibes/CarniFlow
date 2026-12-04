import { readFileSync } from 'fs';

// Statischer Vertrag für 20261210130000_community_shares.sql (Spec 7, PR A1).
// Die echten Abläufe prüft supabase/local/community_shares_cases.sql.
const strip = (s: string) => s.replace(/--.*$/gm, '');
const sql = strip(readFileSync('supabase/migrations/20261210130000_community_shares.sql', 'utf8'));
const norm = (s: string) => s.replace(/\s+/g, ' ');
const fn = (name: string) => {
  const start = sql.indexOf(`create or replace function public.${name}(`);
  expect(start).toBeGreaterThanOrEqual(0);
  const next = sql.indexOf('create or replace function', start + 10);
  return sql.slice(start, next < 0 ? undefined : next);
};

const APP_FUNCTIONS = [
  'community_share_create(text, jsonb, text, uuid, text, text)',
  'community_share_withdraw(uuid, text)',
  'community_share_list(text, uuid, timestamptz, int)',
  'community_share_react(uuid, boolean)',
  'community_share_hide(uuid, boolean)',
  'community_share_report(uuid, text, text, boolean)',
  'community_share_mark_seen()',
  'community_share_paws_setting(boolean)',
];

describe('Migration community_shares (A1)', () => {
  it('ist rein additiv und schreibt nur in eigene Tabellen und den Push-Ausgang', () => {
    expect(sql).not.toMatch(/\b(truncate|drop\s+table|drop\s+function|drop\s+column|alter\s+column)\b/i);
    const writes = [...sql.matchAll(/(?:update|delete\s+from|insert\s+into)\s+public\.(\w+)/gi)].map(m => m[1]);
    expect(new Set(writes)).toEqual(new Set([
      'community_shares', 'community_share_reactions', 'community_share_user_state',
      'community_reports', 'group_notify_settings', 'group_notify_outbox', 'community_moderation_actions',
    ]));
    // Löschen nur: eigene Pfote zurücknehmen und die G1-Entscheide nach 6 Monaten.
    expect([...sql.matchAll(/delete\s+from\s+public\.(\w+)/gi)].map(m => m[1]))
      .toEqual(['community_share_reactions', 'community_moderation_actions']);
    // Bestehende Tabellen bekommen nur eine neue Spalte bzw. eine erweiterte Art-Liste.
    expect(sql).toContain('alter table public.group_notify_settings add column if not exists share_paws boolean not null default false;');
    expect(norm(sql)).toContain('union select distinct kind from public.group_notify_outbox');
  });

  it('setzt G1 voraus', () => {
    expect(sql).toContain("to_regprocedure('public.community_switch_enabled(text)') is null");
    expect(sql).toContain("raise exception 'Zuerst 20261210120000_community_foundation.sql (G1) ausführen'");
  });

  it('Tabellen ohne Rechte für App-Rollen, alles über Funktionen', () => {
    expect(norm(sql)).toContain('revoke all on table public.community_shares, public.community_share_reactions, public.community_share_user_state, public.community_word_filter from public, anon, authenticated;');
    for (const t of ['community_shares', 'community_share_reactions', 'community_share_user_state', 'community_word_filter']) {
      expect(sql).toContain(`alter table public.${t} enable row level security;`);
    }
    const grants = [...sql.matchAll(/grant ([^;]*) to (anon|authenticated)\s*;/gi)].map(m => norm(m[1]).trim());
    expect(grants).toEqual([`execute on function ${APP_FUNCTIONS.map(f => `public.${f}`).join(', ')}`]);
    for (const f of APP_FUNCTIONS) expect(sql).toContain(`revoke all on function public.${f} from public, anon;`);
    for (const helper of ['community_text_blocked(text)', 'community_share_can_see(public.community_shares, uuid)',
      'community_share_json(public.community_shares, uuid)', 'community_share_paws_digest()', 'community_share_date(text)']) {
      expect(sql).toContain(`revoke all on function public.${helper} from public, anon, authenticated;`);
    }
  });

  it('alle Funktionen haben einen festen search_path', () => {
    const defs = [...sql.matchAll(/create or replace function public\.(\w+)\([\s\S]*?\bas \$(?:function)?\$/g)];
    expect(defs.length).toBe(15);
    for (const d of defs) expect(d[0]).toMatch(/set search_path (to ''|= pg_catalog, public)/);
  });

  it('Inhalt nur aus fester Schlüsselliste, nie Ort, Fährte oder Notizen', () => {
    const n = norm(sql);
    expect(n).toContain("(payload - array['key', 'badge_id', 'tier', 'date', 'exam_type', 'exam_label', 'exam_level', 'points', 'max_points', 'rating', 'milestone_id', 'count']) = '{}'::jsonb");
    expect(n).toContain('length(payload::text) <= 1000');
    expect(n).toContain('note text check (note is null or length(note) between 1 and 280)');
    expect(n).toContain('dog_name text check (dog_name is null or length(dog_name) between 1 and 60)');
    const create = norm(fn('community_share_create'));
    for (const forbidden of ['location', 'club', 'judge', 'notes', 'sections', 'placement']) {
      expect(create).not.toMatch(new RegExp(`e\\.${forbidden}\\b`));
    }
  });

  it('Prüfung: nur bestanden, Punkte nur mit eigenem Schalter (E10)', () => {
    const create = norm(fn('community_share_create'));
    expect(create).toContain('and e.deleted_at is null and e.passed is true');
    expect(create).toContain("if (p_payload ->> 'show_points') = 'true' then");
    expect(create).toContain('where e.owner_id = v_uid and e.client_local_id = v_id');
  });

  it('genau eine Zielgruppe, Doppel-Schutz, Ratenbremse, Notbremse, Wortliste', () => {
    const n = norm(sql);
    expect(n).toContain("constraint community_shares_audience_group check ((audience = 'group') = (group_id is not null))");
    expect(n).toContain("audience text not null check (audience in ('contacts', 'group'))");
    expect(n).toContain("create unique index if not exists community_shares_active_key on public.community_shares (author_id, kind, (payload ->> 'key')) where withdrawn_at is null;");
    const create = norm(fn('community_share_create'));
    expect(create).toContain("if not public.community_switch_enabled('shares') then return jsonb_build_object('error', 'disabled'); end if;");
    expect(create).toContain("s.created_at > clock_timestamp() - interval '1 day') >= 10");
    expect(create).toContain('public.community_text_blocked(v_note) or public.community_text_blocked(v_dog)');
    const react = norm(fn('community_share_react'));
    expect(react).toContain("if not public.community_switch_enabled('shares')");
    // Zurückziehen, Ausblenden und Melden gehen auch mit Notbremse.
    for (const f of ['community_share_withdraw', 'community_share_hide', 'community_share_report']) {
      expect(fn(f)).not.toContain('community_switch_enabled');
    }
  });

  it('Sichtbarkeit: Blockieren beidseitig, nur bestätigte Kontakte, nur aktive Gruppenmitglieder', () => {
    const see = norm(fn('community_share_can_see'));
    expect(see).toContain('not public.contact_is_blocked(p_viewer, s.author_id)');
    expect(see).toContain("c.status = 'accepted'");
    expect(see).toContain('public.group_chat_role(s.group_id, s.author_id) is not null');
    expect(see).toContain("s.withdrawn_at is null");
    const list = norm(fn('community_share_list'));
    expect((list.match(/public\.community_share_can_see\(s, v_uid\)/g) ?? []).length).toBe(3);
  });

  it('Melden mit Quelle share, content_id und Kopie der Karte; Gründe wie heute', () => {
    const r = norm(fn('community_share_report'));
    expect(r).toContain("p_reason not in ('harassment', 'spam', 'inappropriate', 'animal_welfare', 'other')");
    expect(r).toContain("values (v_uid, v_share.author_id, 'share', p_reason, v_note, v_share.group_id, v_share.id,");
    expect(r).toContain("r.created_at > now() - interval '1 day') >= 10");
    expect(r).toContain('perform public.contact_block(v_share.author_id);');
  });

  it('Pfoten-Sammelmitteilung: Standard aus, höchstens eine pro Tag, ohne Blockierte (E3)', () => {
    const d = norm(fn('community_share_paws_digest'));
    expect(d).toContain('where st.share_paws');
    expect(d).toContain("o.created_at > clock_timestamp() - interval '20 hours'");
    expect(d).toContain('not public.contact_is_blocked(st.user_id, x.user_id)');
    expect(d).toContain('join public.profiles p on p.id = st.user_id and p.push_token is not null');
    expect(norm(fn('community_share_paws_setting'))).toContain('return coalesce(v_on, false);');
    expect(sql).toContain("cron.schedule('anyvo-community-share-paws-v1', '5 17 * * *'");
    expect(sql).toContain("if to_regclass('cron.job') is null then");
  });

  it('Aufräumen: G1 bleibt gleich, Karten nach 30 Tagen leeren, ausser offene Meldung oder keep', () => {
    const p = norm(fn('community_purge'));
    expect(p).toContain("delete from public.community_moderation_actions where not keep and created_at < now() - interval '6 months';");
    expect(p).toContain("set note = null, dog_name = null, purged_at = now()");
    expect(p).toContain("coalesce(s.withdrawn_at, s.hidden_at) < now() - interval '30 days'");
    expect(p).toContain("(r.status in ('open','in_review') or r.keep)");
    expect(sql).toContain('grant execute on function public.community_purge() to service_role;');
  });

  it('Konto löschen löscht Karten und Pfoten', () => {
    expect(sql).toContain('author_id     uuid not null references auth.users(id) on delete cascade');
    expect(sql).toContain('user_id    uuid not null references auth.users(id) on delete cascade');
    expect(sql).toContain('share_id   uuid not null references public.community_shares(id) on delete cascade');
  });
});
