import React from 'react';
import renderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { Text } from 'react-native';
import type { HubEntry } from '../clubHubModel';
import ClubHubScreen from '../ClubHubScreen';
import { ClubHomeWidget } from '../ClubHomeWidget';

const mockPush = jest.fn();
let mockHub: Record<string, unknown> = {};
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, back: jest.fn() }) }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: 'SafeAreaView' }));
jest.mock('@/components/ui/AnyvoButton', () => ({ AnyvoButton: 'AnyvoButton' }));
jest.mock('@/features/contacts/ContactScreenHeader', () => ({ ContactScreenHeader: 'ContactScreenHeader' }));
jest.mock('@/hooks/useDogs', () => ({ useDogs: () => ({ dogs: [{ id: 'd1', name: 'Rex' }] }) }));
jest.mock('@/i18n/format', () => ({ formatDate: () => '1.1.', formatTime: () => '14:00' }));
jest.mock('../i18n', () => ({ useClubHubT: () => (k: string, p?: Record<string, unknown>) => (p ? `${k}:${JSON.stringify(p)}` : k) }));
jest.mock('../useClubHub', () => ({ useClubHub: () => mockHub }));

const club = { tier: 'club' as const, mySeat: true, seatLimit: 6, seatsUsed: 4, activeUntilMs: 2_000_000_000_000 };
const entry = (role: HubEntry['role'], withClub = true, groupId = 'g1'): HubEntry => ({ groupId, title: 'KV Muster', role, memberCount: 23, club: withClub ? club : null });
const hub = (over: Record<string, unknown>) => ({ status: 'ready', entries: [], selected: null, plan: null, exam: null, canPlanExam: false, savedAtMs: 1, pendingRequests: 0, ownRequests: [], reload: jest.fn(), select: jest.fn(), ...over });

let tree: ReactTestRenderer;
afterEach(() => { act(() => tree.unmount()); jest.clearAllMocks(); });
const allText = () => tree.root.findAllByType(Text).map(n => [n.props.children].flat(3).join('')).join('\n');
const has = (id: string) => tree.root.findAll(n => n.props.testID === id).length > 0;
const press = (id: string) => act(() => { tree.root.findAll(n => n.props.testID === id && typeof n.props.onPress === 'function')[0].props.onPress(); });

it('Leitung: Prüfungsplaner und alle Kacheln; Kacheln springen in den richtigen Abschnitt', () => {
  const e = entry('owner');
  mockHub = hub({ entries: [e], selected: e, exam: { examId: 'x1', title: 'IGP 2', examDate: '2027-01-02', startersCount: 6 }, canPlanExam: true });
  act(() => { tree = renderer.create(<ClubHubScreen />); });
  for (const k of ['members', 'plans', 'training', 'chat', 'invite', 'abo']) expect(has(`club-hub-tile-${k}`)).toBe(true);
  expect(has('club-hub-chip-new')).toBe(true);
  expect(has('club-hub-chip-ground')).toBe(true);
  expect(has('club-hub-chip-computer')).toBe(true); // Browser-Planer nur für die Leitung
  press('club-hub-tile-members');
  expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/groups/[id]', params: { id: 'g1', focus: 'members' } });
  press('club-hub-tile-abo');
  expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/groups/[id]', params: { id: 'g1', focus: 'club' } });
  press('club-hub-planner-open');
  expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/groups/exam/[id]', params: { id: 'x1', groupId: 'g1' } });
  press('club-hub-chip-ground');
  expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/groups/exam/ground', params: { examId: 'x1', groupId: 'g1' } });
  press('club-hub-exam-book');
  expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/dog-exams/[id]', params: { id: 'd1', name: 'Rex' } });
});

it('Mitglied ohne Rolle: keine Mitglieder-, Einladen- und Abo-Kacheln, kein Gelände', () => {
  const e = entry('member');
  mockHub = hub({ entries: [e], selected: e, exam: { examId: 'x1', title: 'IGP 2', examDate: '2027-01-02', startersCount: 0 } });
  act(() => { tree = renderer.create(<ClubHubScreen />); });
  for (const k of ['members', 'invite', 'abo']) expect(has(`club-hub-tile-${k}`)).toBe(false);
  for (const k of ['plans', 'training', 'chat']) expect(has(`club-hub-tile-${k}`)).toBe(true);
  expect(has('club-hub-chip-ground')).toBe(false);
  expect(has('club-hub-chip-new')).toBe(false);
  expect(has('club-hub-chip-computer')).toBe(false); // Browser nur für die Leitung
  press('club-hub-tile-chat');
  expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/groups/chat/[id]', params: { id: 'g1', title: 'KV Muster' } });
});

it('ohne Prüfung führt der Planer zur Prüfungsliste der Gruppe', () => {
  const e = entry('organizer');
  mockHub = hub({ entries: [e], selected: e });
  act(() => { tree = renderer.create(<ClubHubScreen />); });
  press('club-hub-planner-open');
  expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/groups/[id]', params: { id: 'g1', focus: 'exams' } });
});

it('offline: Hinweis mit Stand, Kacheln gesperrt, Prüfungsbuch bleibt', () => {
  const e = entry('owner');
  mockHub = hub({ status: 'offline', entries: [e], selected: e });
  act(() => { tree = renderer.create(<ClubHubScreen />); });
  expect(has('club-hub-offline')).toBe(true);
  const tile = tree.root.findAll(n => n.props.testID === 'club-hub-tile-members' && n.props.disabled !== undefined)[0];
  expect(tile.props.disabled).toBe(true);
  press('club-hub-exam-book');
  expect(mockPush).toHaveBeenCalledTimes(1);
});

it('mehrere Vereine: Auswahl öffnet sich und wechselt', () => {
  const a = entry('owner'), b = entry('member', true, 'g2'), c = entry('owner', false, 'g3');
  const select = jest.fn();
  mockHub = hub({ entries: [a, b, c], selected: a, select });
  act(() => { tree = renderer.create(<ClubHubScreen />); });
  expect(has('club-hub-chooser')).toBe(false);
  press('club-hub-club');
  expect(has('club-hub-chooser')).toBe(true);
  press('club-hub-choose-g2');
  expect(select).toHaveBeenCalledWith('g2');
});

it('ohne Verein: Erklärseite mit Anmelden und Beitreten; Gruppe ohne Abo wird genannt', () => {
  mockHub = hub({ entries: [entry('owner', false)], selected: null });
  act(() => { tree = renderer.create(<ClubHubScreen />); });
  expect(has('club-hub-empty')).toBe(true);
  const labels = tree.root.findAll(n => (n.type as unknown) === 'AnyvoButton').map(n => n.props.label);
  expect(labels).toEqual(['register', 'joinCodeOrLink']);
  expect(tree.root.findAll(n => n.props.children === 'notUnlockedTitle').length).toBeGreaterThan(0);
  // Drei klare Schritte, kein veralteter Satz «Vereins-Abo … folgt»
  expect(has('club-hub-empty-steps')).toBe(true);
  const text = allText();
  expect(text).not.toContain('registerHint');
  expect(text).toContain('emptyMailHint');
});

it('Leitung: wartende Beitrittsanfragen oben, Tipp springt zu den Anfragen', () => {
  const e = entry('owner');
  mockHub = hub({ entries: [e], selected: e, pendingRequests: 2 });
  act(() => { tree = renderer.create(<ClubHubScreen />); });
  expect(allText()).toContain('requestsMany:{"n":2}');
  press('club-hub-requests');
  expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/groups/[id]', params: { id: 'g1', focus: 'requests' } });
  act(() => tree.unmount());
  const m = entry('member');
  mockHub = hub({ entries: [m], selected: m, pendingRequests: 2 });
  act(() => { tree = renderer.create(<ClubHubScreen />); });
  expect(has('club-hub-requests')).toBe(false); // nur die Leitung
  act(() => tree.unmount());
  mockHub = hub({ status: 'offline', entries: [e], selected: e, pendingRequests: 2 });
  act(() => { tree = renderer.create(<ClubHubScreen />); });
  expect(has('club-hub-requests')).toBe(false);
});

it('Mitglied nach der Anfrage: «Anfrage gesendet» statt leerer Seite', () => {
  mockHub = hub({ entries: [], selected: null, ownRequests: [{ requestId: 'r1', groupId: 'g9', groupTitle: 'HSV Muster', displayName: 'Lisa', createdAtMs: 1 }] });
  act(() => { tree = renderer.create(<ClubHubScreen />); });
  expect(has('club-hub-own-requests')).toBe(true);
  expect(allText()).toContain('HSV Muster');
  act(() => tree.unmount());
  mockHub = hub({ entries: [], selected: null });
  act(() => { tree = renderer.create(<ClubHubScreen />); });
  expect(has('club-hub-own-requests')).toBe(false);
});

it('gewählte Gruppe ohne Abo: Hinweis, Leitung kann anmelden, Mitglied nicht', () => {
  const lead = entry('owner', false);
  mockHub = hub({ entries: [lead], selected: lead });
  act(() => { tree = renderer.create(<ClubHubScreen />); });
  expect(has('club-hub-not-unlocked')).toBe(true);
  expect(tree.root.findAll(n => (n.type as unknown) === 'AnyvoButton').map(n => n.props.label)).toEqual(['openGroup', 'register']);
  act(() => tree.unmount());
  const m = entry('member', false);
  mockHub = hub({ entries: [m], selected: m });
  act(() => { tree = renderer.create(<ClubHubScreen />); });
  expect(tree.root.findAll(n => (n.type as unknown) === 'AnyvoButton').map(n => n.props.label)).toEqual(['openGroup']);
});

it('Startbildschirm-Widget: unsichtbar ohne Verein, sonst Verein mit nächstem Termin', () => {
  mockHub = hub({ entries: [], selected: null });
  act(() => { tree = renderer.create(<ClubHomeWidget />); });
  expect(tree.toJSON()).toBeNull();
  act(() => tree.unmount());
  const e = entry('owner');
  mockHub = hub({ entries: [e], selected: e, plan: { title: 'Fährtentag', startsAtMs: 1 } });
  act(() => { tree = renderer.create(<ClubHomeWidget />); });
  expect(JSON.stringify(tree.toJSON())).toContain('Fährtentag');
  press('home-club-widget');
  expect(mockPush).toHaveBeenCalledWith('/club-hub');
});

it('Anleitung für Vereine: grosse Karte für die Leitung mit offenen Schritten, sonst kleiner Link', () => {
  const lead = entry('owner');
  mockHub = hub({ entries: [lead], selected: lead });
  act(() => { tree = renderer.create(<ClubHubScreen />); });
  expect(has('club-hub-guide')).toBe(true);
  expect(has('club-hub-guide-link')).toBe(false);
  press('club-hub-guide');
  expect(mockPush).toHaveBeenLastCalledWith('/club-guide');
  act(() => tree.unmount());
  const member = entry('member');
  mockHub = hub({ entries: [member], selected: member });
  act(() => { tree = renderer.create(<ClubHubScreen />); });
  expect(has('club-hub-guide')).toBe(false);
  press('club-hub-guide-link');
  expect(mockPush).toHaveBeenLastCalledWith('/club-guide');
});
