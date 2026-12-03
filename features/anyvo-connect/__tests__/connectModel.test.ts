import {
  badgeText, buildConversations, parseGroupInbox, sortConversations, summarize,
  type RawConnection, type RawLastMessage,
} from '../connectModel';
import { mergeChatMessages } from '@/services/chatService';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));

const ME = 'me';
const labels = { voice: 'Sprachnachricht', image: 'Bild', video: 'Video' };
const conn = (id: string, owner: string, connected: string, type: string, status = 'accepted'): RawConnection =>
  ({ id, owner_user_id: owner, connected_user_id: connected, connection_type: type, status });
const msg = (chat_id: string, sender_id: string, created_at: string, content = 'Hallo', message_type = 'text'): RawLastMessage =>
  ({ chat_id, sender_id, created_at, content, message_type });

describe('buildConversations', () => {
  const names = new Map([['anna', 'Anna'], ['tom', 'Tom'], ['kim', 'Kim']]);

  it('merges both directions of a contact into one conversation opened via my own connection', () => {
    const list = buildConversations({
      me: ME,
      connections: [conn('c-other', 'anna', ME, 'contact'), conn('c-mine', ME, 'anna', 'contact')],
      names,
      chatByConnection: new Map([['c-mine', 'chat-1'], ['c-other', 'chat-2']]),
      unreadByChat: new Map([['chat-2', 2], ['chat-1', 1]]),
      lastMessages: [msg('chat-1', ME, '2026-12-03T10:00:00Z', 'Hi'), msg('chat-2', 'anna', '2026-12-03T11:00:00Z', 'Hallo zurück')],
      groups: [], labels,
    });
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ kind: 'contact', connectionId: 'c-mine', title: 'Anna', unread: 3, lastText: 'Hallo zurück', lastMine: false });
  });

  it('tells trainer and client apart in trainer connections', () => {
    const list = buildConversations({
      me: ME,
      connections: [conn('t1', ME, 'tom', 'trainer_client'), conn('t2', 'kim', ME, 'trainer_client')],
      names, chatByConnection: new Map(), unreadByChat: new Map(), lastMessages: [], groups: [], labels,
    });
    expect(list.find(c => c.counterpartId === 'tom')?.kind).toBe('trainer');
    expect(list.find(c => c.counterpartId === 'kim')?.kind).toBe('client');
  });

  it('skips pending, blocked and unrelated connection types', () => {
    const list = buildConversations({
      me: ME,
      connections: [conn('p', ME, 'anna', 'contact', 'pending'), conn('b', ME, 'tom', 'contact', 'blocked'), conn('h', ME, 'kim', 'health_contact')],
      names, chatByConnection: new Map(), unreadByChat: new Map(), lastMessages: [], groups: [], labels,
    });
    expect(list).toEqual([]);
  });

  it('shows media as label and sorts newest first, silent ones by name', () => {
    const list = buildConversations({
      me: ME,
      connections: [conn('a', ME, 'anna', 'contact'), conn('k', ME, 'kim', 'contact'), conn('t', ME, 'tom', 'contact')],
      names,
      chatByConnection: new Map([['a', 'ca'], ['t', 'ct']]),
      unreadByChat: new Map(),
      lastMessages: [msg('ca', 'anna', '2026-12-01T10:00:00Z', 'x', 'voice'), msg('ct', 'tom', '2026-12-02T10:00:00Z', 'url', 'image')],
      groups: [{ groupId: 'g1', title: 'UO Mittwoch', lastText: 'Training fällt aus', lastSender: 'Otto', lastMine: false, lastAt: '2026-12-03T09:00:00Z', unread: 4 }],
      labels,
    });
    expect(list.map(c => c.key)).toEqual(['group:g1', 'contact:tom', 'contact:anna', 'contact:kim']);
    expect(list[1].lastText).toBe('Bild');
    expect(list[2].lastText).toBe('Sprachnachricht');
  });
});

describe('summary and helpers', () => {
  it('counts unread messages plus incoming requests for the badge', () => {
    const o = summarize(sortConversations([
      { key: 'a', kind: 'contact', title: 'A', lastText: null, lastSender: null, lastMine: false, lastAt: null, unread: 2 },
      { key: 'g', kind: 'group', title: 'G', lastText: null, lastSender: null, lastMine: false, lastAt: null, unread: 3 },
      { key: 't', kind: 'trainer', title: 'T', lastText: null, lastSender: null, lastMine: false, lastAt: null, unread: 0 },
    ]), 1);
    expect(o).toMatchObject({ badge: 6, contacts: 1, groups: 1, trainers: 1, incomingRequests: 1 });
  });

  it('formats the badge', () => {
    expect(badgeText(0)).toBeNull();
    expect(badgeText(7)).toBe('7');
    expect(badgeText(120)).toBe('99+');
  });

  it('parses the group inbox, including deleted accounts and bad rows', () => {
    const out = parseGroupInbox([
      { group_id: 'g1', title: 'KV', unread: 2, last: { body: 'Hi', sender_name: 'Lea', sender_id: 'u1', mine: false, created_at: '2026-12-03T10:00:00Z' } },
      { group_id: 'g2', title: 'UO', unread: '0', last: { body: 'Alt', sender_name: null, sender_id: null, sender_deleted: true, created_at: '2026-12-02T10:00:00Z' } },
      { title: 'kaputt' }, null,
    ]);
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({ groupId: 'g1', lastSender: 'Lea', unread: 2 });
    expect(out[1]).toMatchObject({ lastSender: null, unread: 0 });
    expect(parseGroupInbox(null)).toEqual([]);
  });
});

describe('mergeChatMessages', () => {
  it('merges both contact chats without duplicates, oldest first', () => {
    const m = (id: string, at: string) => ({ id, chat_id: 'c', sender_id: 's', message_type: 'text' as const, content: id, created_at: at, read_at: null });
    const out = mergeChatMessages([m('1', '2026-12-01'), m('3', '2026-12-03')], [m('2', '2026-12-02'), m('3', '2026-12-03')]);
    expect(out.map(x => x.id)).toEqual(['1', '2', '3']);
  });
});
