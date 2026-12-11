/* eslint-disable @typescript-eslint/no-require-imports */
import { contactLink, CONTACT_LINK_PREFIX, parseContactCode } from '@/services/contactService';
import { normalizeCode, trainerInviteLink } from '@/services/trainerService';
import { inviteRoute } from '@/lib/inviteRoute';
import { GROUP_CODE_LENGTH, GROUP_JOIN_APP_LINK_PREFIX, groupJoinLink, parseGroupCode } from '@/features/tracking-exchange/groups/joinService';
// Einladungsseite /beitreten: Code aus dem Fragment lesen, App-Link nur mit festem Scheme.

const JoinInvite = require('../assets/join-invite.js') as {
  APP_LINK_PREFIX: string;
  CODE_LENGTH: number;
  parseInviteCode: (hash?: string) => string | null;
  formatCode: (code: string) => string;
  appLink: (code: string | null) => string;
  parseInvite: (hash?: string) => { kind: 'group' | 'contact' | 'trainer'; code: string } | null;
  inviteAppLink: (inv: { kind: 'group' | 'contact' | 'trainer'; code: string } | null) => string;
  CONTACT_APP_LINK_PREFIX: string;
  init: (win: unknown, doc: unknown) => void;
};

jest.mock('@/lib/supabase', () => ({ supabase: {} }));

const { parseInviteCode, formatCode, appLink } = JoinInvite;

describe('Einladungsseite /beitreten', () => {
  it('liest den Code aus #code=…', () => {
    expect(parseInviteCode('#code=ABCDEF012345')).toBe('ABCDEF012345');
    expect(parseInviteCode('#code=abcd-ef01-2345')).toBe('ABCDEF012345');
    expect(parseInviteCode('#ABCD-EF01-2345')).toBe('ABCDEF012345');
  });

  it('lehnt fehlende, zu kurze oder fremde Codes ab', () => {
    expect(parseInviteCode('')).toBeNull();
    expect(parseInviteCode('#code=ABC')).toBeNull();
    expect(parseInviteCode('#code=ZZZZZZZZZZZZ')).toBeNull();
    expect(parseInviteCode('#code=ABCDEF012345%22onload%3D')).toBeNull();
  });

  it('öffnet nur das ANYVO-Scheme', () => {
    expect(appLink('ABCDEF012345')).toBe('anyvo://groups/join?code=ABCDEF012345');
    expect(appLink(null)).toBe('anyvo://');
    expect(formatCode('ABCDEF012345')).toBe('ABCD-EF01-2345');
  });

  it('passt zur App: gleicher Präfix, gleiche Codelänge, App-Link wird verstanden', () => {
    expect(JoinInvite.APP_LINK_PREFIX).toBe(GROUP_JOIN_APP_LINK_PREFIX);
    expect(JoinInvite.CODE_LENGTH).toBe(GROUP_CODE_LENGTH);
    const shared = groupJoinLink('ABCDEF012345');
    expect(parseInviteCode(new URL(shared).hash)).toBe('ABCDEF012345');
    expect(parseGroupCode(shared)).toBe('ABCDEF012345');
  });

  it('Kontakt- und Trainer-Einladungen: eigener Schlüssel, eigenes festes Ziel', () => {
    expect(JoinInvite.parseInvite('#kontakt=abcd-ef01-2345')).toEqual({ kind: 'contact', code: 'ABCDEF012345' });
    expect(JoinInvite.parseInvite('#trainer=CANIS-4827')).toEqual({ kind: 'trainer', code: 'CANIS-4827' });
    expect(JoinInvite.parseInvite('#trainer=canis4827')).toEqual({ kind: 'trainer', code: 'CANIS-4827' });
    expect(JoinInvite.parseInvite('#code=ABCDEF012345')).toEqual({ kind: 'group', code: 'ABCDEF012345' });
    expect(JoinInvite.inviteAppLink({ kind: 'contact', code: 'ABCDEF012345' })).toBe('anyvo://contacts/add?code=ABCDEF012345');
    expect(JoinInvite.inviteAppLink({ kind: 'trainer', code: 'CANIS-4827' })).toBe('anyvo://trainer?code=CANIS-4827');
    expect(JoinInvite.inviteAppLink(null)).toBe('anyvo://');
    // Kein Gruppenbeitritt über einen Kontakt- oder Trainer-Link.
    expect(parseInviteCode('#kontakt=ABCDEF012345')).toBeNull();
    expect(parseInviteCode('#trainer=CANIS-4827')).toBeNull();
  });

  it('verwirft kaputte Kontakt- und Trainer-Codes statt auf die Gruppe auszuweichen', () => {
    expect(JoinInvite.parseInvite('#kontakt=ABC')).toBeNull();
    expect(JoinInvite.parseInvite('#kontakt=ZZZZZZZZZZZZ')).toBeNull();
    expect(JoinInvite.parseInvite('#trainer=CANIS-48')).toBeNull();
    expect(JoinInvite.parseInvite('#trainer=CANIS-4827%22onload')).toBeNull();
    expect(JoinInvite.parseInvite('#trainer=x&code=ABCDEF012345')).toBeNull();
  });

  it('passt zur App: geteilte Links landen auf der Webseite und öffnen das richtige Ziel', () => {
    expect(JoinInvite.CONTACT_APP_LINK_PREFIX).toBe(CONTACT_LINK_PREFIX);
    const c = contactLink('ABCDEF012345');
    expect(JoinInvite.parseInvite(new URL(c).hash)).toEqual({ kind: 'contact', code: 'ABCDEF012345' });
    expect(parseContactCode(JoinInvite.inviteAppLink({ kind: 'contact', code: 'ABCDEF012345' }))).toBe('ABCDEF012345');
    const t = trainerInviteLink('canis-4827');
    expect(t).toBe('https://anyvo.app/beitreten#trainer=CANIS-4827');
    const inv = JoinInvite.parseInvite(new URL(t).hash);
    expect(inv).toEqual({ kind: 'trainer', code: 'CANIS-4827' });
    expect(normalizeCode(new URL(JoinInvite.inviteAppLink(inv)).searchParams.get('code') ?? '')).toBe('CANIS-4827');
  });

  it('App-Route für Universal Links wählt das Ziel nach Schlüssel', () => {
    expect(inviteRoute('https://anyvo.app/beitreten#trainer=CANIS-4827')).toEqual({ pathname: '/trainer', params: { code: 'CANIS-4827' } });
    expect(inviteRoute('https://anyvo.app/beitreten#kontakt=ABCDEF012345')).toEqual({ pathname: '/contacts/add', params: { code: 'ABCDEF012345' } });
    expect(inviteRoute('https://anyvo.app/beitreten#code=ABCDEF012345')).toEqual({ pathname: '/groups/join', params: { code: 'ABCDEF012345' } });
    expect(inviteRoute('https://anyvo.app/beitreten#kontakt=xx')).toEqual({ pathname: '/contacts/add' });
    expect(inviteRoute(null)).toEqual({ pathname: '/groups/join' });
  });

  it('Seite zeigt die Texte der passenden Art und setzt nur feste Ziele', () => {
    const mk = (attr: string | null) => {
      const el: Record<string, unknown> = { hidden: false, textContent: '', href: '' };
      el.getAttribute = (n: string) => (n === 'data-for' ? attr : null);
      el.setAttribute = (n: string, v: string) => { el[n] = v; };
      return el;
    };
    const parts = [mk('group'), mk('contact'), mk('trainer')];
    const open = mk(null); const box = mk(null); const step = mk(null); const noCode = mk(null);
    const doc = {
      title: '',
      querySelectorAll: () => parts,
      querySelector: (sel: string) => ({ '[data-open-app]': open, '[data-code]': box, '[data-code-step]': step, '[data-no-code]': noCode } as Record<string, unknown>)[sel] ?? null,
    };
    JoinInvite.init({ location: { hash: '#trainer=CANIS-4827' } }, doc);
    expect(parts.map(p => p.hidden)).toEqual([true, true, false]);
    expect(open.href).toBe('anyvo://trainer?code=CANIS-4827');
    expect(box.textContent).toBe('CANIS-4827');
    JoinInvite.init({ location: { hash: '' } }, doc);
    expect(parts.map(p => p.hidden)).toEqual([false, true, true]);
    expect(open.href).toBe('anyvo://');
    expect(noCode.hidden).toBe(false);
  });
});
