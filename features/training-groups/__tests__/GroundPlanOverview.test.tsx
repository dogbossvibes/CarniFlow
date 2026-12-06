import React from 'react';
import { Text } from 'react-native';
import renderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { GroundPlanOverview } from '../exams/GroundPlanOverview';
import { WebExamFrame } from '@/features/web/WebExamFrame';

// Planer im Browser: Tabelle der Felder und Hinweise vor dem Speichern; in der App ohne Rahmen.
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/components/ui/AnyvoCard', () => ({ AnyvoCard: 'AnyvoCard' }));
jest.mock('@/features/web/webI18n', () => ({ useWebT: () => (k: string, p?: Record<string, unknown>) => (p ? `${k}:${JSON.stringify(p)}` : k) }));
jest.mock('expo-router', () => ({ useRouter: () => ({ navigate: jest.fn() }), useFocusEffect: jest.fn() }));
jest.mock('@/features/training-groups/groupHub', () => ({ useGroupServices: () => ({ exams: null }) }));

const sq = [{ lat: 47.4, lng: 8.5 }, { lat: 47.4, lng: 8.502 }, { lat: 47.402, lng: 8.502 }, { lat: 47.402, lng: 8.5 }];
const f = (id: string, over: Record<string, unknown>) => ({ fieldId: id, label: id, polygon: sq, entryId: null, layerUserId: null, layAt: null, searchAt: null, note: null, start: null, ...over });
const entry = { entryId: 'e1', handlerUserId: 'u1', handlerName: 'Anna', dog: { dogId: 'd', name: 'Rex', breed: null }, examType: 'igp' as const, examLevel: '2', state: 'registered' as const, updatedAtMs: 1 };
const texts = (tree: ReactTestRenderer) => tree.root.findAllByType(Text).map(t => [t.props.children].flat().join(''));

it('zeigt Zuteilung, Prüfpunkte und wählt ein Feld', () => {
  const onSelect = jest.fn();
  let tree!: ReactTestRenderer;
  act(() => {
    tree = renderer.create(<GroundPlanOverview title="T" subtitle="S" outline={sq} permissionOk={false} dirty={false} lang="de"
      fields={[f('1', { entryId: 'e1', layerUserId: 'tom', layAt: '07:00', searchAt: '08:00' }), f('2', { layerUserId: 'tom', layAt: '07:10' })]}
      trackEntries={[entry]} entryOf={id => (id === 'e1' ? entry : null)} entryText={e => `${e.dog?.name} · IGP 2`}
      memberName={u => (u === 'tom' ? 'Tom' : '?')} selected={null} onSelect={onSelect} />);
  });
  const all = texts(tree);
  expect(all).toContain('Rex · IGP 2');
  expect(all).toContain('07:10');
  expect(all).toContain('10 min');
  expect(all).toContain('checkOpen');
  expect(all.some(t => t.startsWith('checkNoEntry'))).toBe(true);
  act(() => { tree.root.findAll(n => n.props.testID === 'plan-row-2' && typeof n.props.onPress === 'function')[0].props.onPress(); });
  expect(onSelect).toHaveBeenCalledWith('2');
  // Drucken gibt es nur im Browser.
  expect(tree.root.findAll(n => n.props.testID === 'plan-print')).toHaveLength(0);
});

it('lässt die App ohne Seitenleiste und Reiter', () => {
  let tree!: ReactTestRenderer;
  act(() => { tree = renderer.create(<WebExamFrame examId="x" active="ground"><Text>inhalt</Text></WebExamFrame>); });
  expect(texts(tree)).toEqual(['inhalt']);
  expect(tree.root.findAll(n => n.props.accessibilityRole === 'tablist')).toHaveLength(0);
});
