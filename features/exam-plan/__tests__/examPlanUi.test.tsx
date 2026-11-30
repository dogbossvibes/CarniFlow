import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { Linking, Text, TouchableOpacity } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { defaultChecklist, type PlanInput } from '../model';
import { loadPlans, savePlan } from '../store';

const mockBack = jest.fn();
let mockParams: Record<string, string> = { dogId: 'dog-1' };
jest.mock('expo-router', () => ({
  useRouter: () => ({ back: mockBack, push: jest.fn() }),
  useLocalSearchParams: () => mockParams,
  useFocusEffect: (cb: () => void) => { const { useEffect } = jest.requireActual('react'); useEffect(() => { cb(); }, [cb]); },
}));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual('react-native');
  return { SafeAreaView: ({ children }: { children?: React.ReactNode }) => <View>{children}</View> };
});
jest.mock('@/components/ui/KeyboardAwareScrollView', () => {
  const { ScrollView } = jest.requireActual('react-native');
  return { KeyboardAwareScrollView: ScrollView };
});
jest.mock('@/components/ui/DateField', () => ({ DateField: () => null }));
jest.mock('@/lib/session-context', () => ({ useSession: () => ({ user: { id: 'owner' } }) }));
jest.mock('@/lib/undoToast', () => ({ showUndoToast: jest.fn() }));
jest.mock('@/i18n', () => ({ useT: () => ({ t: (k: string) => k }), getLocale: () => 'gsw' }));
jest.mock('@/i18n/format', () => ({ formatDate: (d: Date) => d.toISOString().slice(0, 10) }));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string, p?: Record<string, unknown>) => (p ? `${k}:${JSON.stringify(p)}` : k) }),
}));
jest.mock('@/features/training-groups/registerResources', () => ({ registerGroupResources: jest.fn() }));
jest.mock('expo-crypto', () => { let n = 0; return { randomUUID: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}` }; });

import { PlannedExamsCard } from '../ui/PlannedExamsCard';
import ExamPlanEditScreen from '../../../app/dog-exam-plan/edit';

const input = (over: Partial<PlanInput> = {}): PlanInput => ({
  dog_id: 'dog-1', exam_date: '2027-01-02', exam_type: 'igp', exam_level: '2', location: null, club: 'KV Muster',
  status: 'registered', country: 'CH', org_id: 'ch_tkgs', own_url: null, checklist: defaultChecklist(), notes: null, ...over,
});
const texts = (r: ReactTestRenderer) => r.root.findAllByType(Text).map(t => String(t.props.children));
const press = async (r: ReactTestRenderer, label: string) => {
  const btn = r.root.findAllByType(TouchableOpacity).find(b => b.findAllByType(Text).some(t => String(t.props.children) === label));
  if (!btn) throw new Error(`kein Knopf ${label}`);
  await act(async () => { btn.props.onPress(); });
};

beforeEach(async () => { await AsyncStorage.clear(); mockBack.mockReset(); mockParams = { dogId: 'dog-1' }; });

describe('PlannedExamsCard', () => {
  it('zeigt Countdown, Checkliste und den Link zur Anmeldung', async () => {
    await savePlan('owner', input());
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    let r!: ReactTestRenderer;
    await act(async () => { r = TestRenderer.create(<PlannedExamsCard ownerId="owner" dogId="dog-1" onPlan={jest.fn()} onEdit={jest.fn()} onRecord={jest.fn()} today="2026-11-30" />); });
    const all = texts(r);
    expect(all).toContain('inDays:{"days":33}');
    expect(all).toContain('check.registration');
    await press(r, 'open.register:{"name":"TKGS"}');
    expect(open).toHaveBeenCalledWith('https://www.tkgs.ch/de/pruefungswesen');
    open.mockRestore();
  });

  it('bietet nach dem Termin «Ergebnis eintragen» an', async () => {
    const plan = await savePlan('owner', input());
    const onRecord = jest.fn();
    let r!: ReactTestRenderer;
    await act(async () => { r = TestRenderer.create(<PlannedExamsCard ownerId="owner" dogId="dog-1" onPlan={jest.fn()} onEdit={jest.fn()} onRecord={onRecord} today="2027-01-05" />); });
    await press(r, 'recordResult');
    expect(onRecord).toHaveBeenCalledWith(expect.objectContaining({ id: plan.id }));
  });

  it('zeigt ohne Planung nur «Prüfung planen»', async () => {
    const onPlan = jest.fn();
    let r!: ReactTestRenderer;
    await act(async () => { r = TestRenderer.create(<PlannedExamsCard ownerId="owner" dogId="dog-1" onPlan={onPlan} onEdit={jest.fn()} onRecord={jest.fn()} today="2026-11-30" />); });
    expect(texts(r)).not.toContain('section');
    await press(r, 'add');
    expect(onPlan).toHaveBeenCalled();
  });
});

describe('ExamPlanEditScreen', () => {
  it('legt eine Planung mit Schweiz und TKGS als Vorgabe an', async () => {
    let r!: ReactTestRenderer;
    await act(async () => { r = TestRenderer.create(<ExamPlanEditScreen />); });
    await press(r, 'save');
    expect(mockBack).toHaveBeenCalled();
    const { plans, country } = await loadPlans('owner');
    expect(country).toBe('CH');
    expect(plans).toHaveLength(1);
    expect(plans[0]).toMatchObject({ dog_id: 'dog-1', exam_type: 'igp', country: 'CH', org_id: 'ch_tkgs', status: 'planned' });
  });

  it('wechselt bei Agility auf TKAMO und bei Frankreich auf die FCI-Liste', async () => {
    let r!: ReactTestRenderer;
    await act(async () => { r = TestRenderer.create(<ExamPlanEditScreen />); });
    await press(r, 'Agility');
    await press(r, 'country.FR');
    expect(texts(r)).toContain('fallbackNote');
    await press(r, 'country.CH');
    await press(r, 'save');
    expect((await loadPlans('owner')).plans[0].org_id).toBe('ch_tkamo');
  });

  it('bearbeitet eine bestehende Planung, ohne das Ergebnis zu verlieren', async () => {
    const plan = await savePlan('owner', input());
    mockParams = { dogId: 'dog-1', planId: plan.id };
    let r!: ReactTestRenderer;
    await act(async () => { r = TestRenderer.create(<ExamPlanEditScreen />); });
    await press(r, 'status.confirmed');
    await press(r, 'save');
    const after = (await loadPlans('owner')).plans;
    expect(after).toHaveLength(1);
    expect(after[0]).toMatchObject({ id: plan.id, status: 'confirmed', created_at: plan.created_at });
  });
});
