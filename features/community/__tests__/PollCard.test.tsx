import React from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { Text } from 'react-native';
import { PollCard } from '../PollCard';
import type { GroupChatMessage, GroupChatPoll } from '../groupChatModel';

jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Icon' }));
jest.mock('@/i18n/format', () => ({ formatDate: () => 'Fr 18.12.', formatTime: () => '09:41' }));
const tr = (key: string, params?: Record<string, unknown>) => (params ? `${key}:${Object.values(params).join(',')}` : key);
jest.mock('@/features/trainer-hub/i18nStage3', () => ({ useTrainerHub3T: () => tr }));

const msg = { id: 'm1', body: 'Welches Thema?', createdAt: '2026-12-06T08:41:00Z', broadcastCount: 2 } as GroupChatMessage;
const poll = (over: Partial<GroupChatPoll> = {}): GroupChatPoll => ({
  options: [{ text: 'Futter', count: 9, voters: [] }, { text: 'Erste Hilfe', count: 5, voters: ['Otto'] }],
  votes: 14, people: 19, myVote: 2, anonymous: false, closesAt: '2026-12-18T22:59:00Z', open: true, canClose: false, ...over,
});

let node: ReactTestRenderer;
const text = () => node.root.findAll(n => (n as unknown as { type: unknown }).type === Text).map(n => [n.props.children].flat().join('')).join(' | ');
afterEach(() => { if (node) act(() => node.unmount()); });

it('zeigt Frage, Zahlen, eigene Stimme und Namen; Tippen stimmt ab', () => {
  const onVote = jest.fn();
  act(() => { node = TestRenderer.create(<PollCard message={msg} poll={poll()} onVote={onVote} />); });
  expect(text()).toContain('Welches Thema?');
  expect(text()).toContain('pollMyVote:Erste Hilfe');
  expect(text()).toContain('pollVotes:14,19 · pollUntil:Fr 18.12.');
  expect(text()).toContain('Otto');
  act(() => { node.root.findAll(n => n.props.testID === 'poll-m1-option-1' && typeof n.props.onPress === 'function')[0].props.onPress(); });
  expect(onVote).toHaveBeenCalledWith(1);
});

it('beendete Umfrage: gesperrt und als beendet markiert', () => {
  act(() => { node = TestRenderer.create(<PollCard message={msg} poll={poll({ open: false, myVote: null })} onVote={jest.fn()} />); });
  expect(text()).toContain('pollClosed');
  expect(text()).toContain('pollIsClosed');
  expect(node.root.findAll(n => n.props.testID === 'poll-m1-option-1' && n.props.disabled === true).length).toBeGreaterThan(0);
});
