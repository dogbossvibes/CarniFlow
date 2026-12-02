import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { C } from '@/constants/colors';
import { useT } from '@/i18n';
import { useDogs } from '@/hooks/useDogs';
import { useDogTrainingSummary } from '@/hooks/useDogTrainingSummary';
import { useSession } from '@/hooks/useSession';
import { isCollapsed, useDogListCollapsed } from '@/stores/dogListCollapsed';
import { lastTrainingText } from '@/features/training/continue/labels';

// Trainingsdoku neu (T-184): „Weitermachen“ im Training-Tab.
// Etappe 3b „Ein Ort pro Hund“: nur noch eine Liste der Hunde mit dem letzten
// Training; ein Tipp öffnet die Seite „Training von <Hund>“ (/unit/progress),
// wo Erfassen, letztes Training, Matrix und alle Trainings zusammen stehen.
// Einklappbar (Mockup «Deine Hunde einklappbar»): ab zwei Hunden standardmässig
// eingeklappt als Chips; die Wahl merkt sich die App pro Konto auf dem Gerät.
export function ContinueTrainingSection() {
  const { t } = useT();
  const { dogs } = useDogs();
  const { user } = useSession();
  const { choice, setChoice } = useDogListCollapsed(user?.id);
  if (!dogs.length) return null;
  const canToggle = dogs.length > 1;
  const collapsed = isCollapsed(choice, dogs.length);
  return (
    <View style={s.card}>
      <View style={s.head}>
        <Text style={[s.title, s.flex]} accessibilityRole="header">{t('dogTraining.listTitle')}</Text>
        {canToggle ? (
          <TouchableOpacity style={s.toggle} accessibilityRole="button"
            accessibilityLabel={t(collapsed ? 'dogTraining.showAllA11y' : 'dogTraining.collapseA11y')}
            accessibilityState={{ expanded: !collapsed }}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            onPress={() => setChoice(collapsed ? 'expanded' : 'collapsed')}>
            <Text style={s.toggleTxt}>{t(collapsed ? 'dogTraining.showAll' : 'dogTraining.collapse')}</Text>
            <Ionicons name={collapsed ? 'chevron-down' : 'chevron-up'} size={14} color={C.accent} />
          </TouchableOpacity>
        ) : null}
      </View>
      {collapsed ? (
        <View style={s.chips}>
          {dogs.map(d => <DogChip key={d.id} dogId={d.id} name={d.name} />)}
        </View>
      ) : (
        <>
          <Text style={s.muted}>{t('dogTraining.listHint')}</Text>
          {dogs.map(d => <DogRow key={d.id} dogId={d.id} name={d.name} />)}
        </>
      )}
    </View>
  );
}

// Eingeklappt: Chip mit Anfangsbuchstabe und Name; mint Punkt = offener Hinweis.
function DogChip({ dogId, name }: { dogId: string; name: string }) {
  const router = useRouter();
  const { t } = useT();
  const { data } = useDogTrainingSummary(dogId);
  const hint = data?.openHint ? t('continueTraining.openHint', { text: data.openHint.text }) : null;
  const initial = Array.from(name.trim())[0]?.toUpperCase() ?? '?';
  return (
    <TouchableOpacity style={s.chip} accessibilityRole="button"
      accessibilityLabel={[t('dogTraining.open', { name }), hint].filter(Boolean).join('. ')}
      onPress={() => router.push({ pathname: '/unit/progress', params: { dogId } })}>
      <View style={s.avatar}><Text style={s.avatarTxt}>{initial}</Text></View>
      <Text style={s.chipName} numberOfLines={1}>{name}</Text>
      {hint ? <View style={s.dot} testID="dog-chip-hint-dot" /> : null}
    </TouchableOpacity>
  );
}

function DogRow({ dogId, name }: { dogId: string; name: string }) {
  const router = useRouter();
  const { t } = useT();
  const { data, isError, refetch } = useDogTrainingSummary(dogId);
  const line = data ? (data.last ? lastTrainingText(t, data.last.daysAgo, data.last.disciplines) : t('continueTraining.none'))
    : isError ? t('continueTraining.loadError') : ' ';
  const failed = isError && !data;
  const hint = data?.openHint ? t('continueTraining.openHint', { text: data.openHint.text }) : null;
  const label = [t('dogTraining.open', { name }), data || failed ? line : t('common.loading'), hint].filter(Boolean).join('. ');
  return (
    <TouchableOpacity style={s.row} accessibilityRole="button" accessibilityLabel={label}
      // Ladefehler: Tipp lädt neu (Text sagt „Erneut versuchen“), sonst zur Hundeseite.
      onPress={() => failed ? void refetch() : router.push({ pathname: '/unit/progress', params: { dogId } })}>
      <View style={s.flex}>
        <Text style={s.name} numberOfLines={1}>{name}</Text>
        <Text style={s.muted} numberOfLines={1}>{line}</Text>
        {hint ? <Text style={s.hint} numberOfLines={2}>{hint}</Text> : null}
      </View>
      <Ionicons name="chevron-forward" size={18} color={C.accent} />
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: C.card, borderWidth: 1, borderColor: C.border, borderRadius: 24, padding: 18, marginBottom: 12, gap: 8 },
  title: { fontSize: 19, color: C.white, fontWeight: '800' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 32 },
  toggleTxt: { fontSize: 14, color: C.accent, fontWeight: '800' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 7, minHeight: 40, maxWidth: '100%', paddingVertical: 6, paddingLeft: 6, paddingRight: 12, borderRadius: 999, borderWidth: 1, borderColor: C.border, backgroundColor: C.cardAlt },
  avatar: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: C.accentDim },
  avatarTxt: { fontSize: 13, color: C.accent, fontWeight: '800' },
  chipName: { flexShrink: 1, fontSize: 14, color: C.white, fontWeight: '800' },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: C.accent },
  flex: { flex: 1, gap: 2 },
  row: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 16, backgroundColor: C.cardAlt },
  name: { fontSize: 16, color: C.white, fontWeight: '700' },
  hint: { fontSize: 13, color: C.accent, fontWeight: '600' },
  muted: { fontSize: 14, color: C.textMuted },
});
