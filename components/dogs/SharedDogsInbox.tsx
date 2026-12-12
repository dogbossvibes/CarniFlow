import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View, useWindowDimensions, type ScrollViewInstance } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSharedHealthDogs } from '@/hooks/useSharedHealthDogs';
import { useT } from '@/i18n';
import { C } from '@/constants/colors';
import { AnyvoCard } from '@/components/ui/AnyvoCard';
import { AnyvoButton } from '@/components/ui/AnyvoButton';
import { DOCUMENT_PERMISSIONS, RECORD_PERMISSIONS, SHARED_PERMISSION_LABELS, type SharedDog } from '@/features/dogs/sharing/model';
import { earliestExpiry, expiryBadge, isUrgent } from '@/features/dogs/sharing/expiry';
import { formatDate, formatTime } from '@/i18n/format';
import { reportScroll } from '@/stores/liveBarScroll';
import { useSession } from '@/lib/session-context';
import { listExamGrantsToMe, listOwnerNames, type ExamGrant } from '@/features/exam-book/service';
import { listMyShares } from '@/services/communityShareService';
import { useShareT } from '@/features/community/shareI18n';
import { MySharesSection } from './MySharesSection';
import { useTabContentBottomInset } from '@/hooks/useTabContentBottomInset';
import { Avatar, ListGroup, ListRow, Pill, SectionLabel, useBadgeLabel } from './sharedListUi';

export function SharedDogAccess({ dog }: { dog: SharedDog }) {
  const { t } = useT();
  return <View style={styles.copy}>
    <Text style={styles.muted}>{dog.ownerName ? t('sharing.receivedFrom', { name: dog.ownerName }) : t('sharing.received')}</Text>
    <Text style={styles.accent}>{t('sharing.readOnly')}</Text>
    {dog.grants.map(grant => <View key={grant.grant_id} style={styles.copy}><Text style={styles.muted}>{grant.expires_at ? t('health.uxShareUntil', { date: `${formatDate(new Date(grant.expires_at))} · ${formatTime(new Date(grant.expires_at))}` }) : t('health.uxShareUnlimited')}</Text>{dog.grants.length > 1 ? <Text style={styles.muted}>{grant.permissions.map(p => t(SHARED_PERMISSION_LABELS[p])).join(' · ')}</Text> : null}</View>)}
  </View>;
}

type SectionKey = 'ishare' | 'withme' | 'successes';

/** Mit mir geteilte Prüfungsbücher (vorher eigene Karte über der Liste). */
function useExamGrantsToMe() {
  const { user } = useSession();
  const uid = user?.id ?? '';
  const [state, setState] = useState<{ grants: ExamGrant[]; names: Map<string, string> }>({ grants: [], names: new Map() });
  const load = useCallback(async () => {
    if (!uid) { setState({ grants: [], names: new Map() }); return; }
    const res = await listExamGrantsToMe(uid);
    const grants = res.data ?? [];
    const owners = [...new Set(grants.map(g => g.owner_id))];
    setState({ grants, names: owners.length ? await listOwnerNames(owners) : new Map() });
  }, [uid]);
  useFocusEffect(useCallback(() => { void load().catch(() => setState({ grants: [], names: new Map() })); }, [load]));
  return { ...state, reload: load };
}

/** Anzahl geteilter Erfolge; null = Server-Funktion fehlt, dann bleibt alles dazu weg. */
function useSuccessCount(refreshKey: number) {
  const [count, setCount] = useState<number | null | undefined>(undefined);
  const run = useRef(0);
  const load = useCallback(() => {
    const id = ++run.current;
    void listMyShares().catch(() => null).then(list => { if (id === run.current) setCount(list ? list.length : null); });
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  // Herunterziehen zum Aktualisieren lädt die Zahl neu.
  useEffect(() => { if (refreshKey) load(); }, [refreshKey, load]);
  return count;
}

/** Bereiche einer Freigabe gruppiert statt einzelner Chips (Variante A, 12.12.2026). */
export function groupPermissions(permissions: SharedDog['permissions']) {
  const record = RECORD_PERMISSIONS.filter(p => permissions.includes(p));
  const documents = DOCUMENT_PERMISSIONS.filter(p => permissions.includes(p));
  const general = permissions.filter(p => !record.includes(p) && !documents.includes(p));
  return { record, documents, general };
}

function AreasSheet({ dog, exam, onClose }: { dog: SharedDog | null; exam: ExamGrant | undefined; onClose: () => void }) {
  const { t } = useT();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  if (!dog) return null;
  const groups = groupPermissions(dog.permissions);
  const group = (title: string, list: SharedDog['permissions']) => list.length ? <View style={styles.copy}>
    <Text style={styles.sectionLabel}>{title} · {list.length}</Text>
    <View style={styles.badges}>{list.map(p => <Text key={p} style={styles.badge}>{t(SHARED_PERMISSION_LABELS[p])}</Text>)}</View>
  </View> : null;
  const go = (path: never) => { onClose(); router.push(path); };
  return <Modal visible transparent animationType="slide" onRequestClose={onClose}>
    <Pressable style={styles.backdrop} onPress={onClose} accessibilityRole="button" accessibilityLabel={t('common.close')} />
    <View style={[styles.sheet, { paddingBottom: 20 + insets.bottom }]}>
      <View style={styles.grab} />
      <ScrollView contentContainerStyle={{ gap: 14 }}>
        <View style={styles.row}><Avatar label={dog.name} tone="received" /><Text style={[styles.title, styles.flex]} accessibilityRole="header">{dog.name}</Text>
          <TouchableOpacity onPress={onClose} accessibilityRole="button" accessibilityLabel={t('common.close')} style={{ padding: 10 }}><Ionicons name="close" size={22} color={C.muted} /></TouchableOpacity></View>
        <SharedDogAccess dog={dog} />
        {group(t('sharing.groupRecord'), groups.record)}
        {group(t('sharing.groupDocuments'), groups.documents)}
        {group(t('sharing.groupGeneral'), groups.general)}
        <AnyvoButton label={t('sharing.openDog', { name: dog.name })} onPress={() => go(`/shared-dog/${dog.id}` as never)} />
        {exam ? <AnyvoButton label={t('sharing.openExamBook')} variant="secondary" onPress={() => go({ pathname: '/dog-exams/[id]', params: { id: exam.dog_id, name: exam.dog_name, shared: '1' } } as never)} /> : null}
      </ScrollView>
    </View>
  </Modal>;
}

function Tiles({ items, onPress }: { items: { key: SectionKey; count: number | null; label: string }[]; onPress: (key: SectionKey) => void }) {
  const { t } = useT();
  // Bei sehr grosser Schrift untereinander statt nebeneinander, damit keine Wörter brechen.
  const stacked = useWindowDimensions().fontScale >= 1.3;
  return <View style={[styles.tiles, stacked && styles.tilesStacked]}>
    {items.map(item => <TouchableOpacity key={item.key} style={[styles.tile, stacked && styles.tileStacked]} onPress={() => onPress(item.key)} accessibilityRole="button" testID={`shared-tile-${item.key}`}
      accessibilityLabel={t('sharing.tileA11y', { count: item.count ?? '–', label: item.label })}>
      <Text style={styles.tileCount}>{item.count ?? '–'}</Text>
      <Text style={[styles.tileLabel, stacked && styles.flex]}>{item.label}</Text>
    </TouchableOpacity>)}
  </View>;
}

export function SharedDogsInbox() {
  const bottomInset = useTabContentBottomInset(140);
  const { dogs, loading, error, reload } = useSharedHealthDogs();
  const { t } = useT();
  const shareT = useShareT();
  const badgeLabel = useBadgeLabel();
  const router = useRouter();
  const [refreshKey, setRefreshKey] = useState(0);
  const [ishareCount, setIshareCount] = useState<number | null>(null);
  const [sheetDog, setSheetDog] = useState<SharedDog | null>(null);
  const exams = useExamGrantsToMe();
  const successCount = useSuccessCount(refreshKey);
  const scrollRef = useRef<ScrollViewInstance>(null);
  const offsets = useRef<Partial<Record<SectionKey, number>>>({});
  const refresh = () => { setRefreshKey(value => value + 1); void reload(); void exams.reload().catch(() => undefined); };
  const examByDog = new Map(exams.grants.map(g => [g.dog_id, g]));
  const examOnly = exams.grants.filter(g => !dogs.some(d => d.id === g.dog_id));
  const withMeCount = loading || error ? null : dogs.length + examOnly.length;
  const jump = (key: SectionKey) => scrollRef.current?.scrollTo({ y: Math.max(0, (offsets.current[key] ?? 0) - 8), animated: true });
  const remember = useCallback((key: SectionKey, y: number) => { offsets.current[key] = y; }, []);
  const tiles: { key: SectionKey; count: number | null; label: string }[] = [
    { key: 'ishare', count: ishareCount, label: t('sharing.iShare') },
    { key: 'withme', count: withMeCount, label: t('sharing.withMe') },
    ...(successCount === null ? [] : [{ key: 'successes' as const, count: successCount ?? null, label: t('sharing.tileSuccesses') }]),
  ];

  // «Geteilt» (Variante A + Zahlen-Kacheln, Nutzerin 12.12.2026): oben Überblick,
  // dann was ich teile, was mit mir geteilt ist und die geteilten Erfolge als eine Zeile.
  return <>
    <ScrollView ref={scrollRef} onScroll={event => reportScroll(event.nativeEvent.contentOffset.y)} scrollEventThrottle={16} contentContainerStyle={[styles.content, { paddingBottom: bottomInset }]} refreshControl={<RefreshControl refreshing={loading} onRefresh={refresh} tintColor={C.accent} />}>
      <Tiles items={tiles} onPress={jump} />
      <View onLayout={e => remember('ishare', e.nativeEvent.layout.y)}><MySharesSection refreshKey={refreshKey} onCount={setIshareCount} /></View>
      <View onLayout={e => remember('withme', e.nativeEvent.layout.y)} style={styles.copy}>
        <SectionLabel>{t('sharing.withMe')}{withMeCount !== null ? ` · ${withMeCount}` : ''}</SectionLabel>
        {loading ? <ActivityIndicator color={C.accent} /> : error ? <AnyvoCard><Text style={styles.text}>{t('sharing.loadFailed')}</Text><AnyvoButton label={t('connect.retry')} onPress={reload} /></AnyvoCard>
          : !dogs.length && !examOnly.length ? <AnyvoCard><Text style={[styles.text, { fontWeight: '800' }]}>{t('sharing.emptyTitle')}</Text><Text style={styles.muted}>{t('sharing.emptyBody')}</Text></AnyvoCard>
          : <ListGroup>
            {dogs.map((dog, index) => {
              const exam = examByDog.get(dog.id);
              const areas = t(dog.permissions.length === 1 ? 'sharing.areasOne' : 'sharing.areasMany', { count: dog.permissions.length });
              const from = dog.ownerName ? t('sharing.fromShort', { name: dog.ownerName }) : t('sharing.received');
              const badge = expiryBadge(earliestExpiry(dog.grants.map(g => g.expires_at)));
              const pillLabel = badge ? badgeLabel(badge) : null;
              return <ListRow key={dog.id} first={index === 0} avatar={<Avatar label={dog.name} tone="received" />} title={dog.name}
                lines={[`${from} · ${t('sharing.readOnly')}`]} pill={pillLabel ? <Pill label={pillLabel} urgent={isUrgent(badge)} /> : null}
                accessibilityLabel={[dog.name, from, t('sharing.readOnly'), areas, exam ? t('sharing.examBook') : null, pillLabel].filter(Boolean).join(', ')}
                accessibilityActions={[{ name: 'areas', label: t('sharing.areasShow') }]}
                onAccessibilityAction={event => { if (event.nativeEvent.actionName === 'areas') setSheetDog(dog); }}
                onPress={() => router.push(`/shared-dog/${dog.id}` as never)}>
                <TouchableOpacity style={styles.areasButton} onPress={() => setSheetDog(dog)} hitSlop={8} accessibilityRole="button" accessibilityLabel={t('sharing.areasShow')} testID={`shared-areas-${dog.id}`}>
                  <Text style={styles.areasText}>{areas}{exam ? ` · ${t('sharing.examBook')}` : ''}</Text>
                  <Ionicons name="chevron-down" size={14} color={C.accent} />
                </TouchableOpacity>
              </ListRow>;
            })}
            {examOnly.map((g, index) => {
              const owner = exams.names.get(g.owner_id);
              const from = owner ? t('sharing.fromShort', { name: owner }) : t('sharing.received');
              return <ListRow key={g.id} first={!dogs.length && index === 0} avatar={<Avatar tone="received" icon="ribbon-outline" />} title={g.dog_name}
                lines={[`${from} · ${t('sharing.readOnly')}`, t('sharing.examBook')]} accessibilityLabel={`${g.dog_name}, ${t('sharing.examBook')}, ${from}`}
                onPress={() => router.push({ pathname: '/dog-exams/[id]', params: { id: g.dog_id, name: g.dog_name, shared: '1' } } as never)} />;
            })}
          </ListGroup>}
      </View>
      {successCount === null ? null : <View onLayout={e => remember('successes', e.nativeEvent.layout.y)} style={styles.copy}>
        <SectionLabel>{shareT('mySharesTitle')}</SectionLabel>
        <ListGroup>
          <ListRow first avatar={<Avatar tone="success" icon="trophy-outline" />} title={shareT('mySharesTitle')} testID="shared-successes-row"
            lines={[successCount === undefined ? null : successCount ? t('sharing.successesCount', { count: successCount }) : t('sharing.successesNone')]}
            pill={successCount === undefined ? null : <Pill label={String(successCount)} />}
            accessibilityLabel={shareT('mySharesTitle')} onPress={() => router.push('/shared-successes' as never)} />
        </ListGroup>
      </View>}
    </ScrollView>
    <AreasSheet dog={sheetDog} exam={sheetDog ? examByDog.get(sheetDog.id) : undefined} onClose={() => setSheetDog(null)} />
  </>;
}

export const styles = StyleSheet.create({
  content: { padding: 20, paddingTop: 4, paddingBottom: 140, gap: 16 }, card: { padding: 18, borderRadius: 20, borderWidth: 1, borderColor: C.border, backgroundColor: C.card, gap: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 }, flex: { flex: 1 }, copy: { gap: 6 },
  title: { color: C.white, fontSize: 21, fontWeight: '800' }, text: { color: C.white, fontSize: 16, lineHeight: 24 }, muted: { color: C.muted, fontSize: 14, lineHeight: 21 },
  accent: { color: C.accent, fontSize: 14, fontWeight: '700' }, badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 }, badge: { color: C.white, backgroundColor: C.accentDim, padding: 8, borderRadius: 10, fontSize: 13 },
  sectionLabel: { color: C.muted, fontSize: 12, fontWeight: '900', letterSpacing: 1.1, textTransform: 'uppercase', marginTop: 4 },
  tiles: { flexDirection: 'row', gap: 8 },
  tilesStacked: { flexDirection: 'column' },
  tile: { flex: 1, backgroundColor: C.card, borderRadius: 18, padding: 12, minHeight: 72, justifyContent: 'flex-start' },
  tileStacked: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56 },
  tileCount: { color: C.white, fontSize: 28, fontWeight: '900' },
  tileLabel: { color: C.muted, fontSize: 12.5, fontWeight: '700' },
  areasButton: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', minHeight: 32 },
  areasText: { color: C.accent, fontSize: 13, fontWeight: '700' },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)' },
  sheet: { maxHeight: '80%', backgroundColor: '#17191C', borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 18, paddingTop: 10 },
  grab: { width: 40, height: 5, borderRadius: 3, backgroundColor: '#444', alignSelf: 'center', marginBottom: 12 },
});
