import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, Share, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { C } from '@/constants/colors';
import { AnyvoButton } from '@/components/ui/AnyvoButton';
import { AnyvoCard } from '@/components/ui/AnyvoCard';
import { DateField } from '@/components/ui/DateField';
import { useToast } from '@/components/ui/Toast';
import { ContactQrCode } from '@/features/contacts/ContactQrCode';
import { EmergencyLostCard } from '@/components/dogs/EmergencyLostCard';
import { formatDate, formatTime } from '@/i18n/format';
import { useT, type TranslationKey } from '@/i18n';
import { useSession } from '@/lib/session-context';
import { getDogById } from '@/services/dogs';
import {
  createEmergencyCard, DEFAULT_EMERGENCY_FIELDS, EMERGENCY_FIELDS, emergencyCardLink, getStoredEmergencyToken,
  endLostMode, isEmergencyCardActive, isLostActive, loadEmergencyCardGaps, loadEmergencyCards, loadEmergencyLost, revokeEmergencyCard, startLostMode,
  updateEmergencyCardFields,
  type EmergencyCard, type EmergencyField, type EmergencyFields, type EmergencyGap, type EmergencyGaps,
} from '@/services/emergencyCardService';

const FIELD_LABELS: Record<EmergencyField, TranslationKey> = {
  show_breed: 'emergency.fieldBreed', show_weight: 'emergency.fieldWeight', show_allergies: 'emergency.fieldAllergies', show_medications: 'emergency.fieldMedications',
  show_vet: 'emergency.fieldVet', show_contact: 'emergency.fieldContact', show_microchip: 'emergency.fieldMicrochip',
};
// Wo man ein leeres Feld ergänzt (Hinweis «Nichts hinterlegt»).
type GapTarget = 'health' | 'sheet' | 'profile';
const GAP_TARGET: Record<EmergencyField, GapTarget> = {
  show_breed: 'profile', show_weight: 'health', show_allergies: 'health', show_medications: 'health',
  show_vet: 'sheet', show_contact: 'sheet', show_microchip: 'profile',
};
const GAP_FIX: Record<GapTarget, TranslationKey> = { health: 'emergency.gapFixHealth', sheet: 'emergency.gapFixSheet', profile: 'emergency.gapFixProfile' };
const pickFields = (card: EmergencyCard): EmergencyFields => Object.fromEntries(EMERGENCY_FIELDS.map(f => [f, !!card[f]])) as EmergencyFields;
const inDays = (days: number) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(23, 59, 0, 0); return d; };

// staleCards: ältere Karten, die noch gültig sind (z. B. wenn beim Ersetzen das
// Sperren der alten Karte scheiterte). Sie werden angezeigt, nie gelöscht.
type State = { status: 'loading' | 'error' | 'notOwner' | 'ready'; dogName: string; card: EmergencyCard | null; token: string | null; staleCards: EmergencyCard[] };

/** Gibt true zurück, wenn die Karte gesperrt ist. Wirft nie. */
async function tryRevoke(cardId: string): Promise<boolean> {
  try { return !(await revokeEmergencyCard(cardId)).error; } catch { return false; }
}

/** Vermisst-Modus einer Karte beenden, ohne zu werfen (bestes Bemühen). */
/** Ob die aktuelle Karte selbst einen laufenden Vermisst-Modus hat. Im Zweifel (Fehler, keine Karte): nein. */
async function currentCardIsLost(cardId: string | undefined): Promise<boolean> {
  if (!cardId) return false;
  try { const lost = await loadEmergencyLost(cardId); return !!lost && isLostActive(lost); } catch { return false; }
}

async function tryEndLost(cardId: string): Promise<void> {
  try { await endLostMode(cardId); } catch { /* bleibt sichtbar als «ältere Karte noch gültig» */ }
}

// Notfallkarte (Teil 4): Link/QR für Personen ohne Konto. Nur der Besitzer.
export default function DogEmergencyCardRoute() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const dogId = typeof id === 'string' ? id : '';
  const { user } = useSession();
  const { t } = useT();
  const { showToast, toast } = useToast();
  const [state, setState] = useState<State>({ status: 'loading', dogName: '', card: null, token: null, staleCards: [] });
  const [fields, setFields] = useState<EmergencyFields>(DEFAULT_EMERGENCY_FIELDS);
  const [permanent, setPermanent] = useState(false);
  const [until, setUntil] = useState<Date>(() => inDays(7));
  const [busy, setBusy] = useState(false);
  // Land der offiziellen Registrierung: Hinweis auf animundo nur bei Hunden in der Schweiz.
  const [isSwiss, setIsSwiss] = useState(false);
  const generation = useRef(0);
  // Hinweise zu leeren Feldern. null = nicht geladen/fehlgeschlagen → kein Hinweis, kein Fehler.
  const [gaps, setGaps] = useState<EmergencyGaps | null>(null);
  const gapGeneration = useRef(0);

  // Liest den Hund frisch (Chipnummer/Tierarzt können eben geändert worden sein).
  const loadGaps = useCallback(async () => {
    if (!dogId || !user) return;
    const run = ++gapGeneration.current;
    let next: EmergencyGaps | null = null;
    try {
      const dog = await getDogById(dogId);
      if (!dog.error && dog.data && dog.data.owner_id === user.id) next = await loadEmergencyCardGaps(dogId, user.id, dog.data);
    } catch { next = null; }
    if (run === gapGeneration.current) setGaps(next);
  }, [dogId, user]);

  const load = useCallback(async () => {
    if (!dogId || !user) return;
    const run = ++generation.current;
    try {
      const [dog, cards] = await Promise.all([getDogById(dogId), loadEmergencyCards(dogId)]);
      if (run !== generation.current) return;
      if (dog.error || !dog.data) throw new Error('load');
      setIsSwiss(dog.data.registry_country_code === 'CH' || dog.data.registry_type === 'amicus');
      if (dog.data.owner_id !== user.id) { setState({ status: 'notOwner', dogName: dog.data.name, card: null, token: null, staleCards: [] }); return; }
      if (cards.error) throw new Error('load');
      // Neueste gültige Karte zuerst (Sortierung created_at absteigend).
      const [card = null, ...staleCards] = cards.data.filter(c => isEmergencyCardActive(c));
      const token = card ? await getStoredEmergencyToken(card.id) : null;
      if (run !== generation.current) return;
      if (card) setFields(pickFields(card));
      setState({ status: 'ready', dogName: dog.data.name, card, token, staleCards });
    } catch { if (run === generation.current) setState(current => ({ ...current, status: 'error' })); }
  }, [dogId, user]);

  useFocusEffect(useCallback(() => { if (state.status === 'loading') void load(); }, [load, state.status]));
  // Hinweise beim Öffnen und nach dem Zurückkommen vom Ergänzen neu prüfen.
  const ready = state.status === 'ready';
  useFocusEffect(useCallback(() => { if (ready) void loadGaps(); }, [loadGaps, ready]));
  useEffect(() => () => { generation.current += 1; gapGeneration.current += 1; }, []);

  const create = async (replace?: EmergencyCard) => {
    if (busy) return;
    if (!permanent && until.getTime() <= Date.now()) { showToast(t('emergency.endInPast')); return; }
    setBusy(true);
    try {
      // Zuerst die neue Karte anlegen (Schlüssel wird dabei lokal gespeichert).
      // Scheitert das, bleibt eine alte Karte gültig und unverändert.
      const result = await createEmergencyCard(dogId, fields, permanent ? null : until.toISOString());
      const newCard = result.card;
      if (result.error || !newCard) { showToast(t('emergency.saveFailed')); return; }
      // Läuft auf der alten Karte der Vermisst-Modus, gilt er auch für die neue
      // (gleicher Beginn/Ende, gleiche Angaben). Scheitert das, bleibt die alte Karte gültig.
      if (replace) {
        const lost = await loadEmergencyLost(replace.id);
        if (lost && isLostActive(lost)) {
          const copied = await startLostMode(newCard.id, { phone: lost.lost_phone ?? '', area: lost.lost_area ?? '', note: lost.lost_note ?? '' }, lost);
          if (copied.error) {
            setState(s => ({ ...s, card: newCard, token: result.token, staleCards: [replace, ...s.staleCards.filter(c => c.id !== replace.id)] }));
            showToast(t('emergency.replaceRevokeFailed'));
            return;
          }
          // Auf der alten Karte gleich beenden: Scheitert danach das Sperren, zeigt
          // die alte Karte sonst bis zu 14 Tage weiter öffentlich «vermisst».
          await tryEndLost(replace.id);
        }
      }
      setState(s => ({ ...s, card: newCard, token: result.token, staleCards: replace ? [replace, ...s.staleCards.filter(c => c.id !== replace.id)] : s.staleCards }));
      if (!replace) { showToast(t('emergency.created')); return; }
      // Erst danach die alte Karte sperren. Scheitert das, bleibt sie als
      // «ältere Karte noch gültig» sichtbar und kann erneut gesperrt werden.
      if (await tryRevoke(replace.id)) {
        setState(s => ({ ...s, staleCards: s.staleCards.filter(c => c.id !== replace.id) }));
        showToast(t('emergency.created'));
      } else {
        showToast(t('emergency.replaceRevokeFailed'));
      }
    } catch {
      showToast(t('emergency.saveFailed'));
    } finally {
      setBusy(false);
    }
  };

  const revokeStale = async () => {
    if (busy || !state.staleCards.length) return;
    setBusy(true);
    try {
      const failed: EmergencyCard[] = [];
      // Vermisst-Modus auf einer alten Karte nur beenden, wenn die aktuelle Karte ihn selbst hat.
      // Sonst wäre der Hund nach einem gescheiterten Sperren nirgends mehr öffentlich «vermisst».
      let lostOnCurrent: boolean | null = null;
      for (const old of state.staleCards) {
        if (await tryRevoke(old.id)) continue;
        failed.push(old);
        if (lostOnCurrent === null) lostOnCurrent = await currentCardIsLost(state.card?.id);
        if (lostOnCurrent) await tryEndLost(old.id);   // nicht gesperrt: wenigstens nicht doppelt öffentlich «vermisst»
      }
      setState(s => ({ ...s, staleCards: s.staleCards.filter(c => failed.some(f => f.id === c.id)) }));
      showToast(t(failed.length ? 'emergency.saveFailed' : 'emergency.oldRevoked'));
    } finally {
      setBusy(false);
    }
  };

  const saveFields = async () => {
    if (!state.card || busy) return;
    const cardId = state.card.id;
    setBusy(true);
    try {
      const result = await updateEmergencyCardFields(cardId, fields);
      if (result.error) { showToast(t('emergency.saveFailed')); return; }
      setState(s => (s.card?.id === cardId ? { ...s, card: { ...s.card, ...fields } } : s));
      showToast(t('emergency.saved'));
    } catch {
      showToast(t('emergency.saveFailed'));
    } finally {
      setBusy(false);
    }
  };

  const shareLink = async (value: string) => {
    try { await Share.share({ message: `${t('emergency.shareMessage', { name: state.dogName })}\n${value}` }); } catch { showToast(t('emergency.shareFailed')); }
  };

  const copyLink = async (value: string) => {
    try { await Clipboard.setStringAsync(value); showToast(t('emergency.copied')); } catch { showToast(t('emergency.copyFailed')); }
  };

  const revoke = () => {
    const card = state.card;
    if (!card) return;
    Alert.alert(t('emergency.revokeTitle'), t('emergency.revokeBody'), [
      { text: t('health.shareCancel'), style: 'cancel' },
      { text: t('emergency.revoke'), style: 'destructive', onPress: () => void (async () => {
        if (busy) return;
        setBusy(true);
        try {
          if (!(await tryRevoke(card.id))) { showToast(t('emergency.saveFailed')); return; }
          // Gibt es noch ältere gültige Karten, neu laden, damit sie sichtbar bleiben.
          if (state.staleCards.length) setState(s => ({ ...s, status: 'loading' }));
          else { setState(s => ({ ...s, card: null, token: null })); setFields(DEFAULT_EMERGENCY_FIELDS); }
          showToast(t('emergency.revoked'));
        } finally {
          setBusy(false);
        }
      })() },
    ]);
  };

  const replace = () => {
    const card = state.card;
    if (!card) return;
    Alert.alert(t('emergency.replaceTitle'), t('emergency.replaceBody'), [
      { text: t('health.shareCancel'), style: 'cancel' },
      { text: t('emergency.replace'), onPress: () => void create(card) },
    ]);
  };

  const link = state.token ? emergencyCardLink(state.token) : null;
  const card = state.card;
  const openFix = (target: GapTarget) => {
    if (target === 'health') router.push(`/dog-health-record/${dogId}` as never);
    else if (target === 'sheet') router.push(`/dog-care/${dogId}` as never);
    else router.push({ pathname: '/edit-dog', params: { id: dogId } } as never);
  };
  const gapText = (gap: EmergencyGap, field: EmergencyField) => gap.kind === 'missingDose'
    ? t(gap.count === 1 ? 'emergency.gapMissingDoseOne' : 'emergency.gapMissingDoseMany', { count: gap.count })
    : t(field === 'show_medications' ? 'emergency.gapNoMedications' : 'emergency.gapNothing');
  const gapHint = (field: EmergencyField) => {
    const gap = fields[field] ? gaps?.[field] : undefined;
    if (!gap) return null;
    const target = GAP_TARGET[field];
    const fix = t(gap.kind === 'missingDose' ? 'emergency.gapFix' : GAP_FIX[target]);
    const message = gapText(gap, field);
    return <TouchableOpacity style={s.gap} onPress={() => openFix(target)} accessibilityRole="link" accessibilityLabel={`${message}. ${fix}`} hitSlop={{ top: 6, bottom: 6 }}>
      <Ionicons name="alert-circle-outline" size={14} color={C.trackWarning} />
      <Text style={s.gapText}>{message} · <Text style={s.gapLink}>{fix} ›</Text></Text>
    </TouchableOpacity>;
  };
  const fieldsChanged = !!card && EMERGENCY_FIELDS.some(f => !!card[f] !== fields[f]);

  const toggles = <AnyvoCard><Text style={s.label}>{t('emergency.onCard')}</Text>
    <View style={s.fixedRow}><Text style={s.rowText}>{t('emergency.fieldName')}</Text><Ionicons name="lock-closed-outline" size={16} color={C.trackTextMut} /></View>
    {EMERGENCY_FIELDS.map(field => <View key={field} style={s.row}><View style={s.rowLabel}><Text style={s.rowText}>{t(FIELD_LABELS[field])}</Text>{gapHint(field)}</View>
      <Switch accessibilityLabel={t(FIELD_LABELS[field])} value={fields[field]} onValueChange={value => setFields(current => ({ ...current, [field]: value }))} trackColor={{ false: C.trackCardAlt, true: C.trackPrimary }} thumbColor="#fff" /></View>)}
    <Text style={s.hint}>{t('emergency.neverOnCard')}</Text>
    <Text style={s.hint}>{t('emergency.contactFromSheet')}</Text>
  </AnyvoCard>;

  return <View style={s.root}><SafeAreaView edges={['top', 'bottom']} style={s.flex}>
    <View style={s.header}>
      <TouchableOpacity style={s.iconButton} onPress={() => router.back()} accessibilityRole="button" accessibilityLabel={t('common.back')}><Ionicons name="chevron-back" size={20} color={C.trackText} /></TouchableOpacity>
      <View style={s.headerText}><Text style={s.headerTitle}>{t('emergency.title')}</Text>{state.dogName ? <Text style={s.headerDog}>{state.dogName}</Text> : null}</View>
      <View style={s.headerSpacer} accessible={false} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden pointerEvents="none" />
    </View>
    {state.status === 'loading' ? <View style={s.center}><ActivityIndicator size="large" color={C.trackPrimary} /></View>
      : state.status === 'error' ? <View style={s.center}><Text style={s.hint}>{t('emergency.loadFailed')}</Text><AnyvoButton label={t('health.uxRetry')} onPress={() => setState(x => ({ ...x, status: 'loading' }))} /></View>
      : state.status === 'notOwner' ? <View style={s.center}><Text style={s.hint}>{t('health.shareOwnerOnly')}</Text></View>
      : <ScrollView contentContainerStyle={s.scroll}>
        {card ? <>
          <AnyvoCard><View style={s.qrBox}>
            <Text style={s.pill}>{card.expires_at ? t('emergency.activeUntil', { date: formatDate(new Date(card.expires_at)) }) : t('emergency.activePermanent')}</Text>
            {link ? <>
              <ContactQrCode value={link} size={200} accessibilityLabel={t('emergency.qrLabel')} />
              <Text style={s.hint} selectable numberOfLines={1}>{link.slice(0, 40)}…</Text>
              <View style={s.buttons}>
                <View style={s.flex}><AnyvoButton label={t('emergency.share')} icon="share-outline" onPress={() => void shareLink(link)} /></View>
                <View style={s.flex}><AnyvoButton label={t('emergency.copy')} icon="copy-outline" variant="secondary" onPress={() => void copyLink(link)} /></View>
              </View>
            </> : <><Text style={s.hint}>{t('emergency.tokenMissing')}</Text><AnyvoButton label={t('emergency.replace')} variant="secondary" onPress={replace} loading={busy} /></>}
          </View></AnyvoCard>
          <EmergencyLostCard key={card.id} cardId={card.id} dogId={dogId} dogName={state.dogName} link={link} isSwiss={isSwiss} showToast={showToast} />
          {state.staleCards.length ? <AnyvoCard><Text style={s.rowText}>{t('emergency.oldStillActive')}</Text>
            <AnyvoButton label={t('emergency.revokeOld')} icon="close-circle-outline" variant="secondary" onPress={() => void revokeStale()} loading={busy} />
          </AnyvoCard> : null}
          <AnyvoCard><View style={s.kv}><Text style={s.hint}>{t('emergency.lastOpened')}</Text><Text style={s.rowText}>{card.last_opened_at ? `${formatDate(new Date(card.last_opened_at))} · ${formatTime(new Date(card.last_opened_at))}` : t('emergency.neverOpened')}</Text></View></AnyvoCard>
          {toggles}
          {fieldsChanged ? <AnyvoButton label={t('emergency.saveContent')} icon="checkmark" onPress={() => void saveFields()} loading={busy} /> : null}
          <AnyvoButton label={t('emergency.revoke')} icon="close-circle-outline" variant="secondary" onPress={revoke} />
          <Text style={[s.hint, { textAlign: 'center' }]}>{t('emergency.newLinkHint')}</Text>
        </> : <>
          <AnyvoCard><Text style={s.rowText}>{t('emergency.intro')}</Text></AnyvoCard>
          {toggles}
          <AnyvoCard><Text style={s.label}>{t('emergency.validity')}</Text>
            <View style={s.buttons}>
              {([false, true] as const).map(value => <TouchableOpacity key={String(value)} style={[s.choice, permanent === value && s.choiceActive]} onPress={() => setPermanent(value)} accessibilityRole="radio" accessibilityState={{ checked: permanent === value }}>
                <Text style={s.rowText}>{t(value ? 'emergency.permanent' : 'emergency.untilDate')}</Text>
                <Text style={s.hint}>{value ? t('emergency.permanentHint') : formatDate(until)}</Text>
              </TouchableOpacity>)}
            </View>
            {!permanent ? <DateField label={t('health.shareEnd')} value={until} onChange={date => setUntil(date)} minimumDate={new Date()} /> : null}
          </AnyvoCard>
          <AnyvoButton label={t('emergency.create')} icon="qr-code-outline" onPress={() => void create()} loading={busy} />
        </>}
      </ScrollView>}
  </SafeAreaView>{toast}</View>;
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.trackBg }, flex: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 14 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 8, gap: 12 },
  iconButton: { width: 48, height: 48, borderRadius: 12, borderWidth: 1, borderColor: C.trackBorder, backgroundColor: C.trackCard, alignItems: 'center', justifyContent: 'center' },
  // Unsichtbarer Platzhalter, damit der Titel mittig bleibt (gleiche Grösse wie der Zurück-Knopf).
  headerSpacer: { width: 48, height: 48 },
  headerText: { flex: 1, alignItems: 'center' }, headerTitle: { color: C.trackText, fontWeight: '900', fontSize: 16 }, headerDog: { color: C.trackTextSec, fontSize: 12, marginTop: 2 },
  scroll: { padding: 16, gap: 14, paddingBottom: 40 },
  label: { color: C.trackTextMut, fontSize: 12, fontWeight: '800', marginBottom: 6 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48, borderBottomWidth: 1, borderBottomColor: C.trackBorder },
  fixedRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44, borderBottomWidth: 1, borderBottomColor: C.trackBorder },
  rowText: { color: C.trackText, fontSize: 14, flexShrink: 1 },
  rowLabel: { flex: 1, paddingVertical: 6, paddingRight: 10 },
  gap: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 3, minHeight: 32 },
  gapText: { color: C.trackWarning, fontSize: 12, lineHeight: 17, flexShrink: 1 },
  gapLink: { color: C.trackPrimary, fontWeight: '800' },
  hint: { color: C.trackTextSec, fontSize: 12, lineHeight: 18, marginTop: 8 },
  qrBox: { alignItems: 'center', gap: 10 },
  pill: { color: C.trackPrimary, backgroundColor: C.accentDim, fontWeight: '800', fontSize: 12, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10, overflow: 'hidden' },
  buttons: { flexDirection: 'row', gap: 8, alignSelf: 'stretch', marginTop: 4 },
  kv: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  choice: { flex: 1, padding: 12, borderRadius: 14, borderWidth: 1, borderColor: C.trackBorder, backgroundColor: C.trackCard },
  choiceActive: { borderColor: C.trackPrimary, backgroundColor: C.accentDim },
});
