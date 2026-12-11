import React from 'react';
import renderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { GuideEntryCard } from '../GuideEntryCard';
import { __resetGuideCardsHiddenForTests, setAllGuideCardsVisible } from '@/stores/guideCardsHidden';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
jest.mock('@/hooks/useSession', () => ({ useSession: () => ({ session: { user: { id: 'u1' } } }) }));
jest.mock('@/features/help/roleGuide/roleGuideI18n', () => ({ useRoleGuideT: () => (k: string) => k }));

const flush = () => act(async () => { await new Promise(r => setTimeout(r, 0)); });

describe('GuideEntryCard', () => {
  let r: ReactTestRenderer;
  beforeEach(() => { __resetGuideCardsHiddenForTests(); mockPush.mockClear(); });
  afterEach(() => { act(() => r.unmount()); });
  const press = (id: string) => act(() => { r.root.findAll(n => n.props.testID === id && typeof n.props.onPress === 'function')[0].props.onPress(); });
  const has = (id: string) => r.root.findAll(n => n.props.testID === id).length > 0;
  const card = () => <GuideEntryCard id="trainer" title="T" sub="S" route="/trainer-guide" shareTitle="Titel" shareId="trainer-trainerin" />;

  it('öffnet, teilt und blendet aus; der Schalter holt die Karte zurück', async () => {
    const { Share } = jest.requireActual('react-native') as typeof import('react-native');
    const spy = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction', activityType: undefined });
    act(() => { r = renderer.create(card()); });
    await flush();
    press('guide-entry-trainer-open');
    expect(mockPush).toHaveBeenCalledWith('/trainer-guide');
    press('guide-entry-trainer-share');
    expect(spy).toHaveBeenCalledWith({ message: 'Titel:\nhttps://anyvo.app/anleitungen#trainer-trainerin' });
    press('guide-entry-trainer-hide');
    expect(has('guide-entry-trainer')).toBe(false);
    expect(has('guide-entry-trainer-hidden')).toBe(true);
    // Neu geöffnet bleibt sie weg …
    act(() => r.unmount());
    act(() => { r = renderer.create(card()); });
    expect(has('guide-entry-trainer')).toBe(false);
    expect(has('guide-entry-trainer-hidden')).toBe(false);
    // … bis zum Schalter im Hilfe-Center.
    act(() => setAllGuideCardsVisible(true));
    expect(has('guide-entry-trainer')).toBe(true);
    spy.mockRestore();
  });

  it('Zeile im Hundeprofil hat dieselben Knöpfe', async () => {
    act(() => { r = renderer.create(<GuideEntryCard id="care-dog" variant="row" title="A" route="/care-guide" shareTitle="x" shareId="betreuung-abgeben" />); });
    await flush();
    expect(has('guide-entry-care-dog-hide')).toBe(true);
    press('guide-entry-care-dog-open');
    expect(mockPush).toHaveBeenCalledWith('/care-guide');
  });
});
