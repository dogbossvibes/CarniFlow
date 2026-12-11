import { KeyboardAwareScrollView as ScrollView } from '@/components/ui/KeyboardAwareScrollView';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, Alert, KeyboardAvoidingView, Modal, Platform, StyleSheet,
  Text, TextInput, TouchableOpacity, TouchableWithoutFeedback, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { C } from '@/constants/colors';
import { AnimatedPressable } from '@/components/ui/AnimatedPressable';
import { useSession } from '@/hooks/useSession';
import { isTrainerConnectionForClient, listConnections, removeConnection } from '@/services/connectionService';
import { normalizeCode, redeemTrainerCode, redeemTrainerCodeMessage, searchTrainers } from '@/services/trainerService';
import { useTrainerStartT } from '@/features/trainer-hub/i18nStart';
import { queryClient } from '@/lib/queryClient';
import { tapHaptic, successHaptic, haptic } from '@/lib/haptics';
import type { ConnectionStatus, ConnectionView } from '@/types/connection';
import type { TrainerSearchResult } from '@/types/trainer';
import { useT, type TranslationKey } from '@/i18n';

const STATUS_META: Record<ConnectionStatus, { labelKey: TranslationKey; color: string }> = {
  pending:  { labelKey: 'trainer.statusPending',  color: C.warning },
  accepted: { labelKey: 'trainer.statusAccepted', color: C.accent },
  declined: { labelKey: 'trainer.statusDeclined', color: C.muted },
  blocked:  { labelKey: 'trainer.statusBlocked',  color: C.danger },
};

export default function MyTrainersScreen() {
  const router = useRouter();
  const { t } = useT();
  const { session } = useSession();
  const meId = session?.user.id;

  const [trainers, setTrainers] = useState<ConnectionView[]>([]);
  const [loading, setLoading]   = useState(true);
  // "Trainer verbinden" öffnet zuerst eine Auswahl (Code eingeben / suchen) —
  // CONNECT WITH A TRAINER bleibt für jeden Plan erreichbar (Customer Release
  // Phase 8/9): dieser Screen prüft keine Subscription-Capability.
  const [chooser, setChooser]   = useState(false);
  const [sheet, setSheet]       = useState(false);
  const [code, setCode]         = useState('');
  const [redeeming, setRedeeming] = useState(false);
  const [searchSheet, setSearchSheet] = useState(false);
  const [query, setQuery]       = useState('');
  const [results, setResults]   = useState<TrainerSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [connectingId, setConnectingId] = useState<string | null>(null);

  // Einladungslink (11.12.2026): anyvo://trainer?code=CANIS-1234 öffnet die Code-Eingabe
  // schon ausgefüllt. Verbunden wird erst mit dem Tipp auf «Verbinden» (kein Automatismus).
  const tStart = useTrainerStartT();
  const { code: linkCode } = useLocalSearchParams<{ code?: string }>();
  const [fromLink, setFromLink] = useState(false);
  const handledLink = useRef<string | null>(null);
  useEffect(() => {
    const clean = typeof linkCode === 'string' ? normalizeCode(linkCode) : '';
    if (!clean || handledLink.current === clean) return;
    handledLink.current = clean;
    setCode(clean); setFromLink(true); setSheet(true);
  }, [linkCode]);

  const load = useCallback(() => {
    if (!meId) return;
    setLoading(true);
    listConnections(meId).then(cs => { setTrainers(cs.filter(isTrainerConnectionForClient)); setLoading(false); });
  }, [meId]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const submitCode = async () => {
    if (!code.trim()) return;
    setRedeeming(true);
    const res = await redeemTrainerCode(code);
    setRedeeming(false);
    if (res.status !== 'success' && res.status !== 'already_connected') {
      haptic.error();
      Alert.alert(t('trainer.connectHintTitle'), redeemTrainerCodeMessage(res.status));
      return;
    }
    successHaptic();
    setSheet(false); setCode('');
    queryClient.invalidateQueries({ queryKey: ['connections'] });
    queryClient.invalidateQueries({ queryKey: ['hubBadge'] });
    queryClient.invalidateQueries({ queryKey: ['clientActivity'] });
    load();
  };

  // Trainer suchen: debounced, nutzt die bestehende (bereits ungegatete)
  // searchTrainers() — durchsucht ausschliesslich trainer_profiles (Code/Ort/
  // Bio), Namen kommen über die least-privilege RPC get_profile_display_names.
  useEffect(() => {
    if (!searchSheet) return;
    const q = query.trim();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- vorbestehend seit Production 2f7a1e7f; Logik bewusst unverändert
    if (!q) { setResults([]); setSearching(false); return; }
    setSearching(true);
    const timer = setTimeout(() => {
      searchTrainers(q).then(r => { setResults(r); setSearching(false); }).catch(() => setSearching(false));
    }, 300);
    return () => clearTimeout(timer);
  }, [query, searchSheet]);

  // Verbinden über einen Suchtreffer läuft über denselben atomaren,
  // bereits getesteten RPC-Pfad wie Code-Eingabe (redeemTrainerCode mit dem
  // Code des Treffers) — keine parallele Direct-Insert-Logik.
  const connectFromSearch = async (result: TrainerSearchResult) => {
    setConnectingId(result.trainerId);
    const res = await redeemTrainerCode(result.code);
    setConnectingId(null);
    if (res.status !== 'success' && res.status !== 'already_connected') {
      haptic.error();
      Alert.alert(t('trainer.connectHintTitle'), redeemTrainerCodeMessage(res.status));
      return;
    }
    successHaptic();
    setSearchSheet(false); setQuery(''); setResults([]);
    queryClient.invalidateQueries({ queryKey: ['connections'] });
    queryClient.invalidateQueries({ queryKey: ['hubBadge'] });
    queryClient.invalidateQueries({ queryKey: ['clientActivity'] });
    load();
  };

  const disconnect = (id: string) => {
    tapHaptic();
    Alert.alert(t('trainer.disconnectTitle'), t('trainer.disconnectBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('trainer.disconnect'), style: 'destructive', onPress: async () => { await removeConnection(id); load(); } },
    ]);
  };

  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      <View style={s.header}>
        <TouchableOpacity style={s.backBtn} onPress={() => router.back()} activeOpacity={0.7}>
          <Ionicons name="chevron-back" size={22} color={C.white} />
        </TouchableOpacity>
        <View>
          <Text style={s.eyebrow}>{t('trainer.care')}</Text>
          <Text style={s.title}>{t('trainer.myTrainers')}</Text>
        </View>
      </View>

      <ScrollView style={s.scroll} contentContainerStyle={s.content} showsVerticalScrollIndicator={false}>
        <AnimatedPressable style={s.connectBtn} scale={0.97} onPress={() => { tapHaptic(); setChooser(true); }}>
          <LinearGradient colors={['#00FFCC', '#00FFCC']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
          <Ionicons name="add" size={20} color={C.accentText} />
          <Text style={s.connectTxt}>{t('trainer.connect')}</Text>
        </AnimatedPressable>

        {loading ? (
          <ActivityIndicator color={C.accent} style={{ marginTop: 30 }} />
        ) : trainers.length === 0 ? (
          <View style={s.empty}>
            <Ionicons name="person-outline" size={30} color={C.subtle} />
            <Text style={s.emptyTitle}>{t('trainer.noTrainer')}</Text>
            <Text style={s.emptyTxt}>{t('trainer.noTrainerSub')}</Text>
          </View>
        ) : (
          trainers.map(trainer => {
            const meta = STATUS_META[trainer.status];
            return (
              <TouchableOpacity key={trainer.id} style={s.card} activeOpacity={0.85}
                onPress={() => router.push({ pathname: '/my-trainer/[id]', params: { id: trainer.id, trainerId: trainer.counterpartId, name: trainer.counterpartName ?? '', status: trainer.status } } as never)}>
                <View style={s.avatar}><Text style={s.avatarTxt}>{(trainer.counterpartName?.[0] ?? '?').toUpperCase()}</Text></View>
                <View style={s.flex}>
                  <Text style={s.name}>{trainer.counterpartName ?? t('trainer.eyebrow')}</Text>
                  {trainer.counterpartUsername ? <Text style={s.usernameTxt}>@{trainer.counterpartUsername}</Text> : null}
                  <View style={[s.statusChip, { borderColor: `${meta.color}55` }]}>
                    <View style={[s.statusDot, { backgroundColor: meta.color }]} />
                    <Text style={[s.statusTxt, { color: meta.color }]}>{t(meta.labelKey)}</Text>
                  </View>
                  <Text style={s.permHint}>{tStart('openTrainer')}</Text>
                </View>
                <AnimatedPressable style={s.unlinkBtn} scale={0.9} onPress={() => disconnect(trainer.id)}>
                  <Ionicons name="trash-outline" size={16} color={C.danger} />
                </AnimatedPressable>
              </TouchableOpacity>
            );
          })
        )}
        <View style={{ height: 40 }} />
      </ScrollView>

      {/* Bottom Sheet: Auswahl — Code eingeben ODER Trainer suchen */}
      <Modal visible={chooser} transparent animationType="slide" onRequestClose={() => setChooser(false)}>
        <KeyboardAvoidingView style={s.modalRoot} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <TouchableWithoutFeedback onPress={() => setChooser(false)}>
            <View style={s.backdrop} />
          </TouchableWithoutFeedback>
          <View style={s.sheet}>
            <SafeAreaView edges={['bottom']}>
              <View style={s.griff} />
              <Text style={s.sheetTitle}>{t('trainer.connect')}</Text>
              <Text style={s.sheetSub}>{t('trainer.chooseConnectMethod')}</Text>
              <TouchableOpacity style={s.chooserOption} activeOpacity={0.85}
                onPress={() => { tapHaptic(); setChooser(false); setSheet(true); }}>
                <View style={s.chooserIcon}><Ionicons name="key-outline" size={18} color={C.accent} /></View>
                <View style={s.flex}>
                  <Text style={s.chooserTitle}>{t('trainer.codeTitle')}</Text>
                  <Text style={s.chooserSub}>{t('trainer.codeSub')}</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={C.subtle} />
              </TouchableOpacity>
              <TouchableOpacity style={s.chooserOption} activeOpacity={0.85}
                onPress={() => { tapHaptic(); setChooser(false); setSearchSheet(true); }}>
                <View style={s.chooserIcon}><Ionicons name="search-outline" size={18} color={C.accent} /></View>
                <View style={s.flex}>
                  <Text style={s.chooserTitle}>{t('trainer.searchTitle')}</Text>
                  <Text style={s.chooserSub}>{t('trainer.searchSub')}</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={C.subtle} />
              </TouchableOpacity>
            </SafeAreaView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Bottom Sheet: Code eingeben */}
      <Modal visible={sheet} transparent animationType="slide" onRequestClose={() => setSheet(false)}>
        <KeyboardAvoidingView
          style={s.modalRoot}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <TouchableWithoutFeedback onPress={() => setSheet(false)}>
            <View style={s.backdrop} />
          </TouchableWithoutFeedback>
          <View style={s.sheet}>
            <SafeAreaView edges={['bottom']}>
              <View style={s.griff} />
              <Text style={s.sheetTitle}>{t('trainer.codeTitle')}</Text>
              <Text style={s.sheetSub}>{fromLink ? tStart('codeFromLink') : t('trainer.codeSub')}</Text>
              <View style={s.searchRow}>
                <TextInput
                  style={[s.input, s.flex]}
                  placeholder={t('trainer.codePlaceholder')}
                  placeholderTextColor={C.placeholder}
                  value={code}
                  onChangeText={setCode}
                  autoCapitalize="characters"
                  autoCorrect={false}
                  autoFocus
                  onSubmitEditing={submitCode}
                  returnKeyType="go"
                />
                <TouchableOpacity style={s.searchBtn} onPress={submitCode} disabled={redeeming} activeOpacity={0.8}>
                  {redeeming ? <ActivityIndicator size="small" color={C.accentText} /> : <Ionicons name="arrow-forward" size={20} color={C.accentText} />}
                </TouchableOpacity>
              </View>
            </SafeAreaView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Bottom Sheet: Trainer suchen */}
      <Modal visible={searchSheet} transparent animationType="slide" onRequestClose={() => setSearchSheet(false)}>
        <KeyboardAvoidingView style={s.modalRoot} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <TouchableWithoutFeedback onPress={() => setSearchSheet(false)}>
            <View style={s.backdrop} />
          </TouchableWithoutFeedback>
          <View style={s.sheet}>
            <SafeAreaView edges={['bottom']}>
              <View style={s.griff} />
              <Text style={s.sheetTitle}>{t('trainer.searchTitle')}</Text>
              <Text style={s.sheetSub}>{t('trainer.searchSub')}</Text>
              <View style={s.searchRow}>
                <TextInput
                  style={[s.input, s.searchInput, s.flex]}
                  placeholder={t('trainer.searchPlaceholder')}
                  placeholderTextColor={C.placeholder}
                  value={query}
                  onChangeText={setQuery}
                  autoCorrect={false}
                  autoFocus
                />
                {searching ? <ActivityIndicator size="small" color={C.accent} style={s.searchSpinner} /> : null}
              </View>
              <ScrollView style={s.searchResults} keyboardShouldPersistTaps="handled">
                {results.length === 0 && query.trim().length >= 2 && !searching ? (
                  <Text style={s.searchEmpty}>{t('trainer.searchNoResults')}</Text>
                ) : null}
                {results.map(r => (
                  <TouchableOpacity key={r.trainerId} style={s.resultRow} activeOpacity={0.85}
                    onPress={() => connectFromSearch(r)} disabled={connectingId === r.trainerId}>
                    <View style={s.avatar}><Text style={s.avatarTxt}>{(r.name?.[0] ?? '?').toUpperCase()}</Text></View>
                    <View style={s.flex}>
                      <Text style={s.name}>{r.name ?? t('trainer.eyebrow')}</Text>
                      {r.location ? <Text style={s.resultSub}>{r.location}</Text> : null}
                    </View>
                    {connectingId === r.trainerId
                      ? <ActivityIndicator size="small" color={C.accent} />
                      : <Ionicons name="add-circle-outline" size={22} color={C.accent} />}
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </SafeAreaView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe:   { flex: 1, backgroundColor: C.bg },
  flex:   { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 16 },
  backBtn:{ width: 38, height: 38, borderRadius: 12, backgroundColor: C.cardAlt, borderWidth: 1, borderColor: C.border, alignItems: 'center', justifyContent: 'center' },
  eyebrow:{ fontSize: 9, color: C.muted, fontWeight: '700', letterSpacing: 2, marginBottom: 2 },
  title:  { fontSize: 22, color: C.white, fontWeight: '900', letterSpacing: -0.4 },

  scroll:  { flex: 1 },
  content: { paddingHorizontal: 20, paddingTop: 4 },

  connectBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 52, borderRadius: 18, overflow: 'hidden', marginBottom: 18 },
  connectTxt: { fontSize: 15, color: C.accentText, fontWeight: '900' },

  card:   { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: C.card, borderRadius: 20, borderWidth: 1, borderColor: C.border, padding: 14, marginBottom: 10 },
  avatar: { width: 46, height: 46, borderRadius: 23, backgroundColor: C.cardAlt, alignItems: 'center', justifyContent: 'center' },
  avatarTxt: { fontSize: 18, color: C.white, fontWeight: '800' },
  name:   { fontSize: 15, color: C.white, fontWeight: '700' },
  usernameTxt: { fontSize: 11, color: C.accent, fontWeight: '600', marginTop: 2 },
  statusChip: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', borderWidth: 1, borderRadius: 12, paddingHorizontal: 9, paddingVertical: 4, marginTop: 6 },
  statusDot: { width: 6, height: 6, borderRadius: 3 },
  statusTxt: { fontSize: 11, fontWeight: '700' },
  permHint:  { fontSize: 11, color: C.subtle, marginTop: 6 },
  unlinkBtn: { width: 38, height: 38, borderRadius: 12, backgroundColor: C.dangerDim, borderWidth: 1, borderColor: `${C.danger}30`, alignItems: 'center', justifyContent: 'center' },

  empty:      { alignItems: 'center', gap: 8, marginTop: 50, paddingHorizontal: 30 },
  emptyTitle: { fontSize: 16, color: C.white, fontWeight: '700', marginTop: 6 },
  emptyTxt:   { fontSize: 13, color: C.subtle, textAlign: 'center' },

  modalRoot: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.6)' },
  sheet: { backgroundColor: C.card, borderTopLeftRadius: 28, borderTopRightRadius: 28, borderWidth: 1, borderColor: C.border, paddingHorizontal: 20, paddingBottom: 8, paddingTop: 12 },
  griff: { width: 40, height: 4, borderRadius: 2, backgroundColor: C.border, alignSelf: 'center', marginBottom: 12 },
  sheetTitle: { fontSize: 18, color: C.white, fontWeight: '800', marginBottom: 4 },
  sheetSub: { fontSize: 13, color: C.muted, marginBottom: 14 },
  searchRow: { flexDirection: 'row', gap: 10 },
  input: { backgroundColor: C.input, borderRadius: 14, borderWidth: 1, borderColor: C.border, color: C.white, fontSize: 16, fontWeight: '700', letterSpacing: 2, paddingHorizontal: 14, paddingVertical: 13 },
  searchBtn: { width: 50, height: 50, borderRadius: 14, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center' },

  chooserOption: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: C.cardAlt, borderRadius: 16, borderWidth: 1, borderColor: C.border, padding: 14, marginTop: 10 },
  chooserIcon: { width: 40, height: 40, borderRadius: 13, backgroundColor: `${C.accent}1A`, alignItems: 'center', justifyContent: 'center' },
  chooserTitle: { fontSize: 15, color: C.white, fontWeight: '800' },
  chooserSub: { fontSize: 12, color: C.muted, marginTop: 2 },

  searchInput: { fontWeight: '500', letterSpacing: 0 },
  searchSpinner: { position: 'absolute', right: 14, top: 15 },
  searchResults: { maxHeight: 340, marginTop: 4 },
  searchEmpty: { fontSize: 13, color: C.subtle, textAlign: 'center', paddingVertical: 20 },
  resultRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: C.border },
  resultSub: { fontSize: 12, color: C.muted, marginTop: 2 },
});
