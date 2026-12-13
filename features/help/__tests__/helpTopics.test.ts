import { de } from '@/i18n/locales/de';
import { en } from '@/i18n/locales/en';
import { fr } from '@/i18n/locales/fr';
import { gsw } from '@/i18n/locales/gsw';
import { it as itLocale } from '@/i18n/locales/it';
import {
  GUIDED_TOUR_EVERYDAY_KEY,
  GUIDED_TOUR_KEY,
  HELP_CATEGORY_LABEL_KEY,
  HELP_CATEGORY_ORDER,
  HELP_CATEGORY_ORDER_EVERYDAY,
  HELP_TOPIC_BODY_KEYS,
  HELP_TOPIC_SHORT_KEY,
  HELP_TOPIC_TITLE_KEY,
  HELP_TOPICS,
  guidedTourKeys,
  helpCategoryOrder,
  topicsByCategory,
  type HelpTopicId,
} from '@/features/help/helpRegistry';

// Hilfe-Center: jedes Thema hat Titel, Kurztext und Details in allen fünf Sprachen,
// jede Kategorie erscheint in beiden Reihenfolgen genau einmal.
const LOCALES: Record<string, Record<string, string>> = { de, gsw, en, fr, it: itLocale };
const NEW_TOPICS: HelpTopicId[] = [
  'gassi_mode', 'activity_rings', 'route_plans', 'weather_card',
  'agility', 'ring_sport', 'pulling_sports', 'weight_growth',
];

describe('Hilfe-Themen', () => {
  const topicIds = Object.keys(HELP_TOPICS) as HelpTopicId[];

  it.each(Object.keys(LOCALES))('alle Schlüssel sind in %s übersetzt', (lang) => {
    const dict = LOCALES[lang];
    const keys = [
      ...topicIds.flatMap((id) => [HELP_TOPIC_TITLE_KEY[id], HELP_TOPIC_SHORT_KEY[id], ...(HELP_TOPIC_BODY_KEYS[id] ?? [])]),
      ...Object.values(HELP_CATEGORY_LABEL_KEY),
      ...GUIDED_TOUR_EVERYDAY_KEY.flatMap((s) => [s.titleKey, s.textKey]),
    ];
    // gsw darf auf Deutsch zurückfallen; alle anderen brauchen einen eigenen Text.
    const fallback = lang === 'gsw' ? de : {};
    const missing = keys.filter((k) => !(dict[k] ?? (fallback as Record<string, string>)[k])?.trim());
    expect(missing).toEqual([]);
  });

  it('neue Themen haben je drei Detailabsätze und eine Kategorie mit Titel', () => {
    for (const id of NEW_TOPICS) {
      expect(HELP_TOPIC_BODY_KEYS[id]).toHaveLength(3);
      expect(HELP_TOPICS[id].body).toHaveLength(3);
      expect(HELP_CATEGORY_LABEL_KEY[HELP_TOPICS[id].category]).toBeTruthy();
    }
  });

  it('beide Reihenfolgen enthalten jede Kategorie genau einmal, jede Kategorie hat Themen', () => {
    const all = Object.keys(HELP_CATEGORY_LABEL_KEY).sort();
    expect([...HELP_CATEGORY_ORDER].sort()).toEqual(all);
    expect([...HELP_CATEGORY_ORDER_EVERYDAY].sort()).toEqual(all);
    for (const cat of HELP_CATEGORY_ORDER) expect(topicsByCategory(cat).length).toBeGreaterThan(0);
  });

  it('Alltag zeigt Alltag und Gesundheit zuerst, sonst bleibt Fährte vorne', () => {
    expect(helpCategoryOrder('alltag').slice(0, 3)).toEqual(['start', 'everyday', 'health']);
    for (const l of ['sport', 'beides', 'trainer', null, undefined]) {
      expect(helpCategoryOrder(l).slice(0, 2)).toEqual(['start', 'tracking']);
    }
  });

  it('Rundgang: Alltag bekommt eigene 6 Schritte, alle anderen den bisherigen', () => {
    expect(guidedTourKeys('alltag')).toBe(GUIDED_TOUR_EVERYDAY_KEY);
    expect(guidedTourKeys('sport')).toBe(GUIDED_TOUR_KEY);
    expect(guidedTourKeys(null)).toBe(GUIDED_TOUR_KEY);
    expect(GUIDED_TOUR_EVERYDAY_KEY).toHaveLength(GUIDED_TOUR_KEY.length);
  });

  it('veraltete Angaben sind raus (7-Tage-Test, nur Einstellungs-Symbol)', () => {
    for (const dict of Object.values(LOCALES)) {
      expect(dict['help.faqActiveAnswer'] ?? '').not.toMatch(/7/);
    }
    expect(de['help.homeShort']).toMatch(/lange gedrückt/);
  });

  it('italienische Hilfe enthält keine Platzhalter mehr', () => {
    const helpIt = Object.entries(itLocale).filter(([k]) => k.startsWith('help.'));
    const bad = helpIt.filter(([, v]) => /titolo|Verstanil|tourchiudi|rapidostart|faq attivo/i.test(v));
    expect(bad).toEqual([]);
  });
});
