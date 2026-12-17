import { AnimatedPressable } from '@/components/ui/AnimatedPressable';
import { C } from '@/constants/colors';
import {
  HOME_QUICK_ACTIONS_META,
  actionIdOf,
  sparteOfQuickAction,
  type HomeLayoutMode,
  type HomeQuickActionEntry,
  type HomeQuickActionId,
} from '@/stores/homeScreenConfig';
import { useT, type TranslationKey } from '@/i18n';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SparteBadge } from '@/components/training/SparteBadge';
import { sparteStil } from '@/constants/spartenStil';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

const QUICK_ACTION_LABEL_KEY: Record<HomeQuickActionId, TranslationKey> = {
  add_dog: 'home.actionAddDog',
  start_timer: 'home.actionStartTimer',
  track_gps: 'home.actionTrackGps',
  lay_track: 'home.actionLayTrack',
  document_training: 'home.actionDocumentTraining',
  start_obedience: 'home.actionStartObedience',
  show_analysis: 'home.actionShowAnalysis',
  training_journal: 'home.actionTrainingJournal',
  dog_backpack: 'home.actionDogBackpack',
  sparte_schutzdienst: 'home.actionSparteSchutzdienst',
  sparte_obedience: 'home.actionSparteObedience',
  sparte_agility: 'home.actionSparteAgility',
  sparte_rally: 'home.actionSparteRally',
  sparte_mondioring: 'home.actionSparteMondioring',
  sparte_mantrailing: 'home.actionSparteMantrailing',
  sparte_zughund: 'home.actionSparteZughund',
};

/** Übersetzungs-Schlüssel des Namens einer Schnellzugriff-Aktion (auch für «Startbildschirm anpassen»). */
export function quickActionLabelKey(id: HomeQuickActionId): TranslationKey {
  return QUICK_ACTION_LABEL_KEY[id];
}

// Sparten-Aktionen (Entscheid Nutzerin 2026-12-02, Idee 2 «Gruppen»): bekommen
// den Sparten-Buchstaben und Farbstreifen und stehen als eigene Gruppe unter
// den allgemeinen Aktionen. Seit 17.12.2026 jede Sparte aus dem Profil.
const SPARTE_OF = (id: HomeQuickActionId) => sparteOfQuickAction(id);

// Schnellzugriffe-Widget: rendert die konfigurierten Aktionen aus der zentralen
// Registry in einem der drei Layouts. Reine Darstellung — jede Aktion nutzt die
// bestehende Route (kein doppelter Screen, keine Business-Logik hier).
export function QuickActionsWidget({
  actions: allActions,
  layout,
  dogs,
  availableSparten,
}: {
  actions: HomeQuickActionEntry[];
  layout: HomeLayoutMode;
  dogs: { id: string; name: string }[];
  /** Im Profil aktive Sparten-Aktionen; gewählte Sparten ausserhalb davon werden nicht gezeigt (nicht gelöscht). Fehlt = alle zeigen. */
  availableSparten?: readonly HomeQuickActionId[];
}) {
  const router = useRouter();
  const { t } = useT();
  const actions = availableSparten
    ? allActions.filter(entry => {
        const id = actionIdOf(entry);
        return !SPARTE_OF(id) || availableSparten.includes(id === 'lay_track' ? 'track_gps' : id);
      })
    : allActions;
  if (actions.length === 0) return null;

  const go = (entry: HomeQuickActionEntry) => {
    const actionId = actionIdOf(entry);
    const meta = HOME_QUICK_ACTIONS_META[actionId];
    if (actionId !== 'dog_backpack') {
      router.push(meta.route as never);
      return;
    }
    const dogId = typeof entry === 'string' ? undefined : entry.dogId;
    const dog = dogId ? dogs.find(item => item.id === dogId) : undefined;
    if (!dog) {
      Alert.alert(t('home.dogUnavailable'), t('home.removeUnavailableAction'));
      return;
    }
    router.push({ pathname: '/dog-backpack/[id]', params: { id: dog.id, name: dog.name } } as never);
  };

  const sparteRow = (entry: HomeQuickActionEntry, key: string) => {
    const id = actionIdOf(entry);
    const sparte = SPARTE_OF(id)!;
    const farbe = sparteStil(sparte).buchstabenFarbe;
    const label = t(QUICK_ACTION_LABEL_KEY[id]);
    return (
      <AnimatedPressable
        key={key}
        style={s.sparteRow}
        scale={0.98}
        onPress={() => go(entry)}
        accessibilityRole="button"
        accessibilityLabel={label}
      >
        <View style={[s.stripe, { backgroundColor: farbe }]} pointerEvents="none" />
        <SparteBadge sparteKey={sparte} size={32} borderColor={`${farbe}33`} />
        <Text style={s.listLabel} numberOfLines={1}>{label}</Text>
        <Ionicons name="chevron-forward" size={18} color={C.muted} />
      </AnimatedPressable>
    );
  };

  if (layout !== 'list') {
    const known = actions.filter(entry => !!HOME_QUICK_ACTIONS_META[actionIdOf(entry)]);
    const general = known.filter(entry => !SPARTE_OF(actionIdOf(entry)));
    const sparten = known.filter(entry => !!SPARTE_OF(actionIdOf(entry)));
    const keyOf = (entry: HomeQuickActionEntry) => (typeof entry === 'string' ? entry : entry.instanceId);
    return (
      <View style={s.wrap}>
        <View style={s.kopf}>
          <Text style={s.titel}>{t('home.quickStart')}</Text>
        </View>
        {general.length > 0 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.rowScroll} style={s.rowScrollWrap}>
            {general.map(entry => {
              const id = actionIdOf(entry);
              const meta = HOME_QUICK_ACTIONS_META[id];
              const label = t(QUICK_ACTION_LABEL_KEY[id]);
              return (
                <AnimatedPressable
                  key={keyOf(entry)}
                  style={s.smallTile}
                  scale={0.96}
                  onPress={() => go(entry)}
                  accessibilityRole="button"
                  accessibilityLabel={label}
                >
                  <View style={s.smallIcon}>
                    <Ionicons name={meta.icon as IconName} size={20} color={C.accent} />
                  </View>
                  <Text style={s.smallLabel} numberOfLines={2}>{label}</Text>
                </AnimatedPressable>
              );
            })}
          </ScrollView>
        )}
        {sparten.length > 0 && (
          <>
            <Text style={s.gruppe}>{t('home.quickSparten')}</Text>
            <View style={s.sparteList}>{sparten.map(entry => sparteRow(entry, keyOf(entry)))}</View>
          </>
        )}
      </View>
    );
  }

  return (
    <View style={s.wrap}>
      <View style={s.kopf}>
        <Text style={s.titel}>{t('home.quickStart')}</Text>
      </View>

      <View style={layout === 'list' ? s.listWrap : s.gridWrap}>
        {actions.map((entry) => {
          const id = actionIdOf(entry);
          const meta = HOME_QUICK_ACTIONS_META[id];
          if (!meta) return null; // unbekannte/veraltete ID → still überspringen (kein Crash)
          const label = t(QUICK_ACTION_LABEL_KEY[id]);
          const instanceId = typeof entry === 'string' ? entry : entry.instanceId;

          if (layout === 'list') {
            if (SPARTE_OF(id)) return sparteRow(entry, instanceId);
            return (
              <AnimatedPressable
                key={instanceId}
                style={s.listRow}
                scale={0.98}
                onPress={() => go(entry)}
                accessibilityRole="button"
                accessibilityLabel={label}
              >
                <View style={s.listIcon}>
                  <Ionicons name={meta.icon as IconName} size={22} color={C.accent} />
                </View>
                <Text style={s.listLabel} numberOfLines={1}>{label}</Text>
                <Ionicons name="chevron-forward" size={18} color={C.muted} />
              </AnimatedPressable>
            );
          }

          // grid | compact — Kacheln (kompakt = kleiner, 3 pro Reihe)
          const compact = layout === 'compact';
          return (
            <AnimatedPressable
              key={instanceId}
              style={[s.tile, compact ? s.tileCompact : s.tileGrid]}
              scale={0.96}
              onPress={() => go(entry)}
              accessibilityRole="button"
              accessibilityLabel={label}
            >
              <Ionicons name={meta.icon as IconName} size={compact ? 20 : 24} color={C.accent} />
              <Text
                style={[s.tileLabel, compact && s.tileLabelCompact]}
                numberOfLines={2}
              >
                {label}
              </Text>
            </AnimatedPressable>
          );
        })}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { paddingHorizontal: 20, marginBottom: 28 },
  kopf: { marginBottom: 14 },
  titel: { fontSize: 15, color: C.white, fontWeight: '800', letterSpacing: 0.3 },

  // Grid / Compact: flexibles Wrap-Raster
  gridWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  tile: {
    backgroundColor: C.card,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 18,
    padding: 14,
    gap: 10,
    justifyContent: 'center',
  },
  // 2 pro Reihe (Raster): (100% - gap) / 2 ≈ 47%
  tileGrid: { width: '47%', minHeight: 96 },
  // 3 pro Reihe (Kompakt): (100% - 2*gap) / 3 ≈ 30%
  tileCompact: { width: '30%', minHeight: 78, padding: 10, gap: 6 },
  tileLabel: { fontSize: 13, color: C.white, fontWeight: '700', letterSpacing: -0.2 },
  tileLabelCompact: { fontSize: 11 },

  // Liste: breite Zeilen
  listWrap: {
    backgroundColor: C.card,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 18,
    overflow: 'hidden',
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 16,
    paddingVertical: 14,
    minHeight: 56,
  },
  listIcon: {
    width: 40, height: 40, borderRadius: 12,
    backgroundColor: C.accentDim,
    alignItems: 'center', justifyContent: 'center',
  },
  listLabel: { flex: 1, fontSize: 15, color: C.white, fontWeight: '700' },

  // Gruppen (Raster/Kompakt): allgemeine Aktionen in einer Reihe, Sparten darunter
  rowScrollWrap: { marginHorizontal: -20 },
  rowScroll: { paddingHorizontal: 20, gap: 10 },
  // Breite wächst mit dem Namen (bis 136), damit lange Wörter wie «Dokumentieren»
  // nicht mitten im Wort umbrechen; zwei Zeilen bleiben für «Hund hinzufügen».
  smallTile: {
    minWidth: 98, maxWidth: 136, minHeight: 92,
    backgroundColor: C.card, borderWidth: 1, borderColor: C.border, borderRadius: 18,
    paddingVertical: 12, paddingHorizontal: 8, alignItems: 'center', gap: 8,
  },
  smallIcon: { width: 36, height: 36, borderRadius: 11, backgroundColor: C.accentDim, alignItems: 'center', justifyContent: 'center' },
  smallLabel: { fontSize: 12.5, color: C.white, fontWeight: '700', textAlign: 'center' },
  gruppe: { fontSize: 12, color: C.muted, fontWeight: '800', letterSpacing: 1.3, textTransform: 'uppercase', marginTop: 16, marginBottom: 8, marginLeft: 2 },
  sparteList: { gap: 6 },
  sparteRow: {
    minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: 12,
    paddingHorizontal: 14, backgroundColor: C.card, borderWidth: 1, borderColor: C.border,
    borderRadius: 16, overflow: 'hidden',
  },
  stripe: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 3 },
});
