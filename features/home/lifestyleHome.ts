import type { HomeScreenConfig, HomeWidgetId } from '@/stores/homeScreenConfig';
import type { DogLifestyle } from '@/stores/dogLifestyle';

// Startseite passend zur Wahl «Wie lebst du mit deinem Hund?» (12.12.2026).
// «Alltag mit Hund»: reine Trainings-Widgets ausblenden (nicht löschen — alles
// bleibt über «Startseite anpassen» wieder einschaltbar) und «Als Nächstes» zeigen.
// «Beides»: nur «Als Nächstes» zusätzlich zeigen. Hundesport/Trainer: unverändert.
// Wird nur auf ausdrücklichen Wunsch angewandt (Onboarding ohne gespeicherte
// Startseite oder Knopf in der Einstellung), nie still im Hintergrund.
export const EVERYDAY_HIDDEN_WIDGETS: HomeWidgetId[] = ['week', 'track_weather', 'smart_analysis', 'quick_actions', 'recent_sessions', 'badges'];

export function applyLifestyleToHomeConfig(cfg: HomeScreenConfig, lifestyle: DogLifestyle | null): HomeScreenConfig {
  if (lifestyle !== 'alltag' && lifestyle !== 'beides') return cfg;
  const hidden: HomeWidgetId[] = cfg.hiddenWidgets.filter((id) => id !== 'due');
  if (lifestyle === 'alltag') {
    for (const id of EVERYDAY_HIDDEN_WIDGETS) if (!hidden.includes(id)) hidden.push(id);
  }
  return { ...cfg, hiddenWidgets: hidden };
}
