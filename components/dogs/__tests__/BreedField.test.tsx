import React, { useState } from 'react';
import { Text, TextInput } from 'react-native';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';

jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
let mockLocale = 'de';
jest.mock('@/i18n', () => ({
  useT: () => ({ t: (key: string, p?: Record<string, string | number>) => (p ? `${key}:${JSON.stringify(p)}` : key), locale: mockLocale }),
}));

/* eslint-disable import/first -- Mocks müssen vor den Imports registriert sein */
import { BreedField } from '@/components/dogs/BreedField';
/* eslint-enable import/first */

type Node = any;
const state = { latest: '' };
function Harness({ initial }: { initial: string }) {
  const [value, setValue] = useState(initial);
  const change = (next: string) => { state.latest = next; setValue(next); };
  return <BreedField label="Rasse" value={value} onChangeText={change} testID="breed" />;
}
let r: ReactTestRenderer;
const mount = (initial: string) => { state.latest = initial; act(() => { r = TestRenderer.create(<Harness initial={initial} />); }); };
const input = (): Node => r.root.findAllByType(TextInput)[0];
const byId = (id: string): Node[] => r.root.findAll((n: Node) => n.props.testID === id && typeof n.type !== 'string');
const texts = () => r.root.findAllByType(Text).map((t: Node) => [].concat(t.props.children).join(''));

beforeEach(() => { jest.useFakeTimers(); mockLocale = 'de'; });
afterEach(() => { act(() => r.unmount()); jest.useRealTimers(); });

it('zeigt erst beim Fokus Vorschläge und ersetzt den Text nur beim Antippen', () => {
  mount('');
  expect(byId('breed-list')).toHaveLength(0);
  act(() => input().props.onFocus());
  expect(texts()).toEqual(expect.arrayContaining(['Mischling', 'Unbekannt']));
  act(() => input().props.onChangeText('Holl'));
  expect(texts()).toContain('Holländischer Schäferhund');
  expect(texts()).toContain('dog.breedFciMeta:{"number":223,"group":1}');
  expect(state.latest).toBe('Holl');
  act(() => byId('breed-option-fci-223')[0].props.onPress());
  expect(state.latest).toBe('Holländischer Schäferhund');
  act(() => { input().props.onBlur(); jest.runAllTimers(); });
  expect(byId('breed-list')).toHaveLength(0);
});

it('freie Eingabe: «übernehmen» behält den eigenen Text', () => {
  mount('');
  act(() => input().props.onFocus());
  act(() => input().props.onChangeText('Hofhund vom Nachbarn'));
  expect(byId('breed-use-typed').length).toBeGreaterThan(0);
  act(() => byId('breed-use-typed')[0].props.onPress());
  expect(state.latest).toBe('Hofhund vom Nachbarn');
});

it('Mischlinge zeigen die Elternrassen, Vorbelegung wird beim Antippen markiert', () => {
  mount('Mischling');
  expect(input().props.selectTextOnFocus).toBe(true);
  act(() => input().props.onFocus());
  expect(texts()).toEqual(expect.arrayContaining(['Mischling', 'Unbekannt']));
  act(() => input().props.onChangeText('labrad'));
  expect(texts()).toContain('Labradoodle');
  expect(texts()).toContain('Labrador Retriever × Pudel');
});

it('bestehender Eintrag bleibt beim Öffnen unverändert und wird nicht markiert', () => {
  mount('Malinois');
  expect(input().props.selectTextOnFocus).toBe(false);
  act(() => input().props.onFocus());
  act(() => { input().props.onBlur(); jest.runAllTimers(); });
  expect(state.latest).toBe('Malinois');
});

it('französisch: Name in der App-Sprache', () => {
  mockLocale = 'fr';
  mount('');
  act(() => input().props.onFocus());
  act(() => input().props.onChangeText('berger b'));
  expect(texts()).toContain('Berger belge');
});
