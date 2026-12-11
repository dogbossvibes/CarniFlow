import AsyncStorage from '@react-native-async-storage/async-storage';
import { __resetGuideCardsHiddenForTests, hideGuideCard, keyForUser, sanitizeHidden, setAllGuideCardsVisible } from '../guideCardsHidden';

describe('guideCardsHidden', () => {
  beforeEach(async () => { __resetGuideCardsHiddenForTests(); await AsyncStorage.clear(); });

  it('lässt nur bekannte Karten gelten, ohne Doppelte', () => {
    expect(sanitizeHidden(['trainer', 'trainer', 'x', 3, 'care-dog'])).toEqual(['trainer', 'care-dog']);
    expect(sanitizeHidden(null)).toEqual([]);
    expect(sanitizeHidden('kaputt')).toEqual([]);
  });

  it('speichert ausgeblendete Karten und holt alle zurück', async () => {
    hideGuideCard('trainer');
    hideGuideCard('trainer');
    await new Promise(r => setTimeout(r, 0));
    expect(JSON.parse((await AsyncStorage.getItem(keyForUser(null)))!)).toEqual(['trainer']);
    setAllGuideCardsVisible(false);
    await new Promise(r => setTimeout(r, 0));
    expect(JSON.parse((await AsyncStorage.getItem(keyForUser(null)))!)).toHaveLength(4);
    setAllGuideCardsVisible(true);
    await new Promise(r => setTimeout(r, 0));
    expect(JSON.parse((await AsyncStorage.getItem(keyForUser(null)))!)).toEqual([]);
  });

  it('Schlüssel je Konto', () => {
    expect(keyForUser('u1')).toBe('guide_cards_hidden:u1');
    expect(keyForUser(undefined)).toBe('guide_cards_hidden:anon');
  });
});
