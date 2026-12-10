import React from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { Text, View as MockView } from 'react-native';
import { SlotSheet } from '../SlotSheet';

jest.mock('@/components/ui/AnyvoBottomSheet', () => ({
  AnyvoBottomSheet: ({ visible, children, title }: { visible: boolean; children: React.ReactNode; title?: string }) =>
    (visible ? <MockView testID={`sheet-${title}`}>{children}</MockView> : null),
}));
jest.mock('@/components/ui/AnyvoButton', () => ({
  AnyvoButton: ({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) =>
    <MockView testID={`btn-${label}`} {...{ onPress, disabled }} />,
}));
jest.mock('@/components/ui/DateField', () => ({ DateField: (p: Record<string, unknown>) => <MockView testID="other-time" {...p} /> }));
jest.mock('@/i18n/format', () => ({ formatDate: (d: Date) => `D${d.getDate()}`, formatNumber: (n: number) => String(n) }));
const tr = (key: string, params?: Record<string, unknown>) => (params ? `${key}:${Object.values(params).join(',')}` : key);
jest.mock('../i18n', () => ({ useUmfrageT: () => tr }));

const NOW = new Date(2026, 11, 10, 4, 0).getTime();
let node: ReactTestRenderer;
const onSave = jest.fn();
const press = (id: string) => node.root.findAll(n => n.props.testID === id && typeof n.props.onPress === 'function')[0].props.onPress();
const text = () => node.root.findAll(n => (n as unknown as { type: unknown }).type === Text).map(n => [n.props.children].flat().join('')).join(' | ');
const mount = (props: Partial<React.ComponentProps<typeof SlotSheet>> = {}) => {
  act(() => { node = TestRenderer.create(<SlotSheet visible initial={null} nr={1} taken={[]} places={[]} now={NOW} onClose={() => {}} onSave={onSave} {...props} />); });
};
afterEach(() => { act(() => node.unmount()); jest.clearAllMocks(); });

it('Von und Bis antippen: Endzeiten folgen dem Beginn, erst vollständig lässt sich speichern', () => {
  mount();
  expect(node.root.findAll(n => n.props.testID === 'btn-slotApply')[0].props.disabled).toBe(true);
  act(() => press('slot-day-12.12.2026'));
  act(() => press('slot-time-09:00'));
  // Endzeiten sind Uhrzeiten, nicht «Dauer».
  expect(text()).toContain('10:00 | 10:30 | 11:00 | 12:00');
  act(() => press('slot-end-90'));
  act(() => press('btn-slotApply'));
  expect(onSave).toHaveBeenCalledWith({ datum: '12.12.2026', von: '09:00', bis: '10:30', ort: '' }, false);
  act(() => press('slot-end-none'));
  act(() => press('btn-slotAnother'));
  expect(onSave).toHaveBeenLastCalledWith({ datum: '12.12.2026', von: '09:00', bis: '09:00', ort: '' }, true);
});

it('bestehendes eigenes Ende bleibt; Ende vor Beginn lässt sich nicht speichern; Ort nur wenn gewünscht', () => {
  mount({ initial: { datum: '13.12.2026', von: '10:02', bis: '19:03', ort: 'Windisch' }, title: 'Termin 2', showPlace: false });
  expect(node.root.findAll(n => n.props.testID === 'sheet-Termin 2').length).toBeGreaterThan(0);
  expect(node.root.findAll(n => n.props.placeholder === 'slotPlacePlaceholder')).toHaveLength(0);
  act(() => press('btn-slotApply'));
  expect(onSave).toHaveBeenCalledWith({ datum: '13.12.2026', von: '10:02', bis: '19:03', ort: 'Windisch' }, false);
  const other = node.root.findAll(n => n.props.testID === 'other-time' && typeof n.props.onChange === 'function');
  act(() => other[other.length - 1].props.onChange(new Date(2000, 0, 1, 9, 0)));
  expect(text()).toContain('slotEndAfter');
  expect(node.root.findAll(n => n.props.testID === 'btn-slotApply')[0].props.disabled).toBe(true);
});

it('neuer Termin übernimmt die letzte Länge, auch eine eigene', () => {
  mount({ defaultMinutes: 75 });
  act(() => press('slot-day-12.12.2026'));
  act(() => press('slot-time-14:00'));
  act(() => press('btn-slotApply'));
  expect(onSave).toHaveBeenCalledWith({ datum: '12.12.2026', von: '14:00', bis: '15:15', ort: '' }, false);
});
