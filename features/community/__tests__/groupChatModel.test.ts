import { groupNotificationPath } from '@/features/training-groups/groupNotificationPath';
import {
  isNewDay, isPinned, isSendError, mergeMessages, nameColor, parseGroupChatMessage, parseGroupChatPage, parseGroupChatPoll, parseGroupChatSummary, pollShare, senderLabel,
  type GroupChatMessage,
} from '../groupChatModel';

const raw = (id: string, at: string, over: Record<string, unknown> = {}) => ({
  id, sender_id: 'u-' + id, sender_name: 'Max', sender_is_leader: false, mine: false, body: 'Hallo ' + id, state: 'visible', created_at: at, ...over,
});

describe('Gruppenchat: Modell', () => {
  it('liest eine Seite und dreht sie auf älteste zuerst', () => {
    const page = parseGroupChatPage({ role: 'leader', can_write: true, messages: [raw('b', '2026-12-03T10:00:00Z'), raw('a', '2026-12-03T09:00:00Z'), { bad: 1 }] });
    expect(page?.role).toBe('leader');
    expect(page?.messages.map(m => m.id)).toEqual(['a', 'b']);
  });

  it('kein Zugang oder unbekannte Rolle ergibt null', () => {
    expect(parseGroupChatPage(null)).toBeNull();
    expect(parseGroupChatPage({ role: 'admin', messages: [] })).toBeNull();
  });

  it('ausgeblendete oder zurückgezogene Nachrichten tragen nie Text', () => {
    expect(parseGroupChatMessage(raw('x', '2026-12-03T10:00:00Z', { state: 'hidden', body: 'geheim' }))?.body).toBeNull();
    expect(parseGroupChatMessage(raw('y', '2026-12-03T10:00:00Z', { state: 'withdrawn', body: 'weg' }))?.state).toBe('withdrawn');
  });

  it('Zusammenfassung zählt ungelesen nie negativ', () => {
    expect(parseGroupChatSummary({ last: null, unread: '3' })).toEqual({ last: null, unread: 3 });
    expect(parseGroupChatSummary({ last: null, unread: -2 })?.unread).toBe(0);
  });

  it('fügt neue Nachrichten ohne Doppelte nach Zeit ein', () => {
    const a = parseGroupChatMessage(raw('a', '2026-12-03T09:00:00Z'))!;
    const b = parseGroupChatMessage(raw('b', '2026-12-03T10:00:00Z'))!;
    const bHidden: GroupChatMessage = { ...b, state: 'hidden', body: null };
    expect(mergeMessages([b], [a, bHidden]).map(m => [m.id, m.state])).toEqual([['a', 'visible'], ['b', 'hidden']]);
  });

  it('erkennt Tageswechsel', () => {
    const a = parseGroupChatMessage(raw('a', '2026-12-02T12:00:00'))!;
    const b = parseGroupChatMessage(raw('b', '2026-12-03T12:00:00'))!;
    expect(isNewDay(undefined, a)).toBe(true);
    expect(isNewDay(a, b)).toBe(true);
    expect(isNewDay(b, b)).toBe(false);
  });

  it('Namensfarbe ist stabil pro Person', () => {
    expect(nameColor('abc')).toBe(nameColor('abc'));
    expect(nameColor(null)).toMatch(/^#/);
  });

  it('kennt die Fehlercodes beim Senden', () => {
    expect(isSendError('closed')).toBe(true);
    expect(isSendError('boom')).toBe(false);
  });

  it('Mitteilung öffnet den Chat der Gruppe', () => {
    const G = '9b000000-0000-0000-0000-0000000c0a01';
    expect(groupNotificationPath({ groupId: G, chat: true })).toBe(`/groups/chat/${G}`);
    expect(groupNotificationPath({ groupId: 'evil', chat: true })).toBe('/groups');
  });
});

describe('deleted account', () => {
  const base = { id: 'm1', created_at: '2026-12-03T10:00:00Z', body: 'Hallo', state: 'visible' };
  it('flags messages of deleted accounts and hides the stored name', () => {
    const m = parseGroupChatMessage({ ...base, sender_id: null, sender_name: null, sender_deleted: true })!;
    expect(m.senderDeleted).toBe(true);
    expect(senderLabel(m, 'Gelöschtes Konto')).toBe('Gelöschtes Konto');
    expect(m.body).toBe('Hallo');
  });
  it('treats a missing sender_id from an older server as deleted', () => {
    const m = parseGroupChatMessage({ ...base, sender_id: null, sender_name: 'Max' })!;
    expect(senderLabel(m, 'Gelöschtes Konto')).toBe('Gelöschtes Konto');
  });
  it('keeps the name of a living sender', () => {
    const m = parseGroupChatMessage({ ...base, sender_id: 'u1', sender_name: 'Max', sender_deleted: false })!;
    expect(m.senderDeleted).toBe(false);
    expect(senderLabel(m, 'Gelöschtes Konto')).toBe('Max');
  });
});

describe('Gruppenchat: Mitteilungen (Trainer Hub Stufe 1)', () => {
  it('ältere Server ohne neue Felder: Text, nicht angeheftet, keine Zahlen', () => {
    const m = parseGroupChatMessage(raw('a', '2026-12-03T10:00:00Z'))!;
    expect(m).toMatchObject({ kind: 'text', title: null, pinnedUntil: null, broadcastCount: null, readCount: null, readerTotal: null, senderIsTrainer: false });
    const page = parseGroupChatPage({ role: 'member', can_write: true, messages: [] })!;
    expect(page.canAnnounce).toBe(false);
    expect(page.pinned).toEqual([]);
  });

  it('liest Mitteilung mit Titel, Anheften, Gruppenzahl und Gelesen-Zahl', () => {
    const m = parseGroupChatMessage(raw('a', '2026-12-03T10:00:00Z', {
      kind: 'announcement', title: 'Platz gesperrt', pinned_until: '2026-12-09T22:59:00Z', broadcast_count: 2,
      read_count: 6, reader_total: '8', sender_is_trainer: true,
    }))!;
    expect(m).toMatchObject({ kind: 'announcement', title: 'Platz gesperrt', pinnedUntil: '2026-12-09T22:59:00Z', broadcastCount: 2, readCount: 6, readerTotal: 8, senderIsTrainer: true });
    expect(isPinned(m, Date.parse('2026-12-05T00:00:00Z'))).toBe(true);
    expect(isPinned(m, Date.parse('2026-12-10T00:00:00Z'))).toBe(false);
  });

  it('zurückgezogene Mitteilung zeigt weder Titel noch Anheften', () => {
    const m = parseGroupChatMessage(raw('a', '2026-12-03T10:00:00Z', { kind: 'announcement', state: 'withdrawn', title: 'x', pinned_until: '2099-01-01T00:00:00Z' }))!;
    expect(m.title).toBeNull();
    expect(isPinned(m)).toBe(false);
  });

  it('Seite liefert nur sichtbare Mitteilungen als angeheftet', () => {
    const page = parseGroupChatPage({
      role: 'leader', can_write: true, can_announce: true, messages: [],
      pinned: [raw('p1', '2026-12-03T10:00:00Z', { kind: 'announcement', title: 'T' }), raw('p2', '2026-12-03T10:00:00Z'), { bad: 1 }],
    })!;
    expect(page.canAnnounce).toBe(true);
    expect(page.pinned.map(m => m.id)).toEqual(['p1']);
  });

  it('Mini-Umfrage: Antworten, eigene Stimme, Anteil', () => {
    const m = parseGroupChatMessage(raw('u', '2026-12-03T10:00:00Z', { kind: 'poll', body: 'Thema?', poll: {
      options: [{ text: 'Futter', count: 3, voters: ['Max', 1] }, { text: 'Erste Hilfe', count: 1 }, { text: '' }],
      votes: 4, people: 9, my_vote: 2, anonymous: false, closes_at: null, open: true, can_close: false,
    } }))!;
    expect(m.kind).toBe('poll');
    expect(m.poll).toMatchObject({ votes: 4, people: 9, myVote: 2, anonymous: false, open: true });
    expect(m.poll!.options).toEqual([{ text: 'Futter', count: 3, voters: ['Max'] }, { text: 'Erste Hilfe', count: 1, voters: [] }]);
    expect(pollShare(m.poll!.options[0], 4)).toBe(75);
    expect(pollShare(m.poll!.options[0], 0)).toBe(0);
  });

  it('zurückgezogene oder kaputte Umfrage hat keine Umfrage-Daten', () => {
    expect(parseGroupChatMessage(raw('u', '2026-12-03T10:00:00Z', { kind: 'poll', state: 'withdrawn', poll: { options: [] } }))!.poll).toBeNull();
    expect(parseGroupChatPoll({ options: [{ text: 'nur eine' }] })).toBeNull();
    expect(parseGroupChatPoll({ options: [{ text: 'a' }, { text: 'b' }], my_vote: 7 })!.myVote).toBeNull();
  });
});
