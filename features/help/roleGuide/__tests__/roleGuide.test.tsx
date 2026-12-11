import React from 'react';
import renderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { ROLE_GUIDE_STEPS, isRoleGuideTopic, resolveTarget } from '../roleGuideModel';
import { roleGuideResources } from '../roleGuideI18n';
import RoleGuideScreen from '../RoleGuideScreen';

const mockPush = jest.fn();
let mockTrainer = false;
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, back: jest.fn() }) }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: 'SafeAreaView' }));
jest.mock('@/components/ui/AnyvoButton', () => ({ AnyvoButton: 'AnyvoButton' }));
jest.mock('@/features/contacts/ContactScreenHeader', () => ({ ContactScreenHeader: 'ContactScreenHeader' }));
jest.mock('@/hooks/useCapabilities', () => ({ useCapabilities: () => ({ isTrainerModule: mockTrainer }) }));
// Teilen-Karte als einfacher Baustein, damit die Knopf-Zählung der Schritte gleich bleibt.
jest.mock('../../guideShare/guideShare', () => ({
  ...jest.requireActual('../../guideShare/guideShare'),
  GuideShareCard: 'GuideShareCard',
  GuideShareHeaderButton: 'GuideShareHeaderButton',
}));
jest.mock('../roleGuideI18n', () => ({
  ...jest.requireActual('../roleGuideI18n'),
  useRoleGuideT: () => (k: string) => k,
}));

const render = (topic: 'care' | 'trainer') => {
  let r!: ReactTestRenderer;
  act(() => { r = renderer.create(<RoleGuideScreen topic={topic} />); });
  return r;
};
const byTestId = (r: ReactTestRenderer, id: string) => r.root.findAll(n => n.props.testID === id)[0];

beforeEach(() => { mockPush.mockClear(); mockTrainer = false; });

describe('roleGuideModel', () => {
  it('jede Rolle hat Schritte, jeder Knopf hat ein Ziel', () => {
    for (const topic of ['care', 'trainer'] as const) {
      for (const a of ['a', 'b'] as const) expect(ROLE_GUIDE_STEPS[topic][a].length).toBeGreaterThan(2);
    }
    expect(isRoleGuideTopic('care')).toBe(true);
    expect(isRoleGuideTopic('verein')).toBe(false);
  });
  it('Trainer-Start: Hub für Trainer:innen, sonst «Trainer werden»', () => {
    expect(resolveTarget('trainerStart', true)).toBe('/trainer-hub');
    expect(resolveTarget('trainerStart', false)).toBe('/premium');
    expect(resolveTarget('/shared-dogs', false)).toBe('/shared-dogs');
  });
  it('alle Texte in allen 5 Sprachen, Knopftext nur bei Schritten mit Ziel', () => {
    const de = roleGuideResources.de as Record<string, string>;
    for (const topic of ['care', 'trainer'] as const) {
      for (const a of ['a', 'b'] as const) {
        expect(de[`tab_${topic}_${a}`]).toBeTruthy();
        for (const st of ROLE_GUIDE_STEPS[topic][a]) {
          for (const f of ['title', 'sub', 'text']) expect(de[`${st.id}_${f}`]).toBeTruthy();
          expect(Boolean(de[`${st.id}_btn`])).toBe(st.target !== null);
        }
      }
    }
    const keys = Object.keys(de).sort();
    for (const lang of ['gsw', 'en', 'fr', 'it'] as const) {
      const res = roleGuideResources[lang] as Record<string, string>;
      expect(Object.keys(res).sort()).toEqual(keys);
      for (const k of keys) expect(res[k].trim()).not.toBe('');
    }
  });
});

describe('RoleGuideScreen', () => {
  it('Betreuung: «Ich gebe ab» zuerst, erster Schritt offen mit Knopf zu den Hunden', () => {
    const r = render('care');
    expect(byTestId(r, 'role-guide-step-give_open')).toBeTruthy();
    const btn = r.root.findByType('AnyvoButton' as never);
    expect(btn.props.label).toBe('give_open_btn');
    act(() => { btn.props.onPress(); });
    expect(mockPush).toHaveBeenCalledWith('/(tabs)/dogs');
  });
  it('Wechsel auf «Ich betreue» zeigt die Schritte der Betreuungsperson', () => {
    const r = render('care');
    act(() => { byTestId(r, 'role-guide-tab-b').props.onPress(); });
    expect(byTestId(r, 'role-guide-step-take_link')).toBeTruthy();
    expect(r.root.findAll(n => n.props.testID === 'role-guide-step-give_open')).toHaveLength(0);
  });
  it('Trainer: Knopf führt Nicht-Trainer:innen zu «Trainer werden», Trainer:innen zum Hub', () => {
    let r = render('trainer');
    act(() => { r.root.findByType('AnyvoButton' as never).props.onPress(); });
    expect(mockPush).toHaveBeenLastCalledWith('/premium');
    mockTrainer = true;
    r = render('trainer');
    act(() => { r.root.findByType('AnyvoButton' as never).props.onPress(); });
    expect(mockPush).toHaveBeenLastCalledWith('/trainer-hub');
  });
  it('Schritt ohne Ziel zeigt keinen Knopf; zuklappen schliesst alles', () => {
    const r = render('care');
    act(() => { byTestId(r, 'role-guide-toggle-give_prep').props.onPress(); });
    expect(r.root.findAllByType('AnyvoButton' as never)).toHaveLength(0);
    act(() => { byTestId(r, 'role-guide-toggle-give_prep').props.onPress(); });
    expect(r.root.findAllByType('AnyvoButton' as never)).toHaveLength(0);
  });
});

describe('Anleitung teilen', () => {
  it('teilt den offenen Teil als Link auf anyvo.app/anleitungen', async () => {
    const { Share } = jest.requireActual('react-native') as typeof import('react-native');
    const spy = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction', activityType: undefined });
    const r = render('care');
    act(() => { r.root.findByType('GuideShareCard' as never).props.onPress(); });
    expect(spy).toHaveBeenLastCalledWith({ message: 'msg_care_a:\nhttps://anyvo.app/anleitungen#betreuung-abgeben' });
    act(() => { byTestId(r, 'role-guide-tab-b').props.onPress(); });
    act(() => { r.root.findByType('GuideShareCard' as never).props.onPress(); });
    expect(spy).toHaveBeenLastCalledWith({ message: 'msg_care_b:\nhttps://anyvo.app/anleitungen#betreuung-betreuen' });
    const t = render('trainer');
    act(() => { t.root.findByType('GuideShareCard' as never).props.onPress(); });
    expect(spy).toHaveBeenLastCalledWith({ message: 'msg_trainer_a:\nhttps://anyvo.app/anleitungen#trainer-trainerin' });
    spy.mockRestore();
  });
});
