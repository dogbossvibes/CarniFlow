import type { HomeScreenConfig, HomeWidgetId } from '@/stores/homeScreenConfig';
import type { DogLifestyle } from '@/stores/dogLifestyle';

// Startseite passend zur Wahl «Wie lebst du mit deinem Hund?» (12.12.2026).
// Bei «Alltag mit Hund» werden reine Trainings-Widgets ausgeblendet (nicht
// gelöscht — alles bleibt über «Startseite anpassen» wieder einschaltbar).
// Andere Wahlen ändern nichts. Wird nur auf ausdrücklichen Wunsch angewandt
// (Onboarding oder Knopf in der Einstellung), nie still im Hintergrund.
export const EVERYDAY_HIDDEN_WIDGETS: HomeWidgetId[] = ['week', 'track_weather', 'smart_analysis', 'quick_actions', 'recent_sessions', 'badges'];

export function applyLifestyleToHomeConfig(cfg: HomeScreenConfig, lifestyle: DogLifestyle | null): HomeScreenConfig {
  if (lifestyle !== 'alltag') return cfg;
  const hidden = [...cfg.hiddenWidgets];
  for (const id of EVERYDAY_HIDDEN_WIDGETS) if (!hidden.includes(id)) hidden.push(id);
  return { ...cfg, hiddenWidgets: hidden };
}
