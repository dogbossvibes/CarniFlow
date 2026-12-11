/* eslint-disable @typescript-eslint/no-require-imports */
import { GROUP_CODE_LENGTH, GROUP_JOIN_APP_LINK_PREFIX, groupJoinLink, parseGroupCode } from '@/features/tracking-exchange/groups/joinService';
// Einladungsseite /beitreten: Code aus dem Fragment lesen, App-Link nur mit festem Scheme.

const JoinInvite = require('../assets/join-invite.js') as {
  APP_LINK_PREFIX: string;
  CODE_LENGTH: number;
  parseInviteCode: (hash?: string) => string | null;
  formatCode: (code: string) => string;
  appLink: (code: string | null) => string;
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
});
