import { KeyboardAwareScrollView as ScrollView } from '@/components/ui/KeyboardAwareScrollView';
import { useEffect, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, StyleSheet, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSession } from '@/hooks/useSession';
import { getMyClientConnections } from '@/services/connectionService';
import { createUmfrageV2 } from '@/services/umfrageService';
import { listTrainerHubGroups } from '@/services/trainerHubService';
import type { HubGroup } from '@/features/trainer-hub/model';
import { useUmfrageT } from '@/features/umfrage/i18n';
import { deadlineIso, isoFromCh, type CreateError } from '@/features/umfrage/model';
import {
  createHint, deadlineDay, knownPlaces, nextWeek, parseCh, SEAT_STEPS, slotExists, sortSlots, type DeadlineChoice,
} from '@/features/umfrage/createModel';
import { SlotSheet } from '@/features/umfrage/SlotSheet';
import { formatDate } from '@/i18n/format';
import type { NeuerTermin } from '@/types/umfrage';
import { DateField } from '@/components/ui/DateField';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { C } from '@/constants/colors';
import { useT } from '@/i18n';

// Trainingsarten sind feste Fachbegriffe (Eigennamen) — bewusst nicht lokalisiert.
const TRAINING_ARTEN = ['IGP', 'Unterordnung', 'Schutzdienst', 'Fährte', 'Obedience', 'Agility', 'Begleithund'];

export default function UmfrageErstellenScreen() {
  const router = useRouter();
  const { t } = useT();
  const u = useUmfrageT();
  // Vorwahl aus dem Hub (groupId) bzw. aus «Training fällt aus» (groupIds, titel für den Nachholtermin).
  const { groupId: preGroup, groupIds: preGroups, titel: preTitel } = useLocalSearchParams<{ groupId?: string; groupIds?: string; titel?: string }>();
  const preselected = [...(preGroup ? [String(preGroup)] : []), ...(preGroups ? String(preGroups).split(',').filter(Boolean) : [])];

  // Zurück: mit History → router.back(); ohne History (Deep-Link/Dev-Reload)
  // sicher in den Trainer-Hub wechseln — kein unbehandeltes GO_BACK, kein Crash.
  const handleBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/trainer-hub');
  };
  const { session } = useSession();
  const [clients, setClients] = useState<{ id: string; name: string | null }[]>([]);
  useEffect(() => {
    if (!session?.user.id) return;
    getMyClientConnections(session.user.id).then(cs =>
      setClients(cs.filter(c => c.status === 'accepted').map(c => ({ id: c.counterpartId, name: c.counterpartName }))),
    );
  }, [session]);

  // Gruppen, in denen ich Leitung oder Trainer:in bin (gleiche Regel wie Mitteilungen).
  const [groups, setGroups] = useState<HubGroup[]>([]);
  const [gruppen, setGruppen] = useState<string[]>(preselected);
  useEffect(() => {
    let alive = true;
    void listTrainerHubGroups().then(({ groups: gs }) => {
      if (!alive) return;
      const usable = gs.filter(g => g.open && g.canAnnounce);
      setGroups(usable);
      setGruppen(p => p.filter(id => usable.some(g => g.groupId === id)));
    });
    return () => { alive = false; };
  }, []);

  const [titel, setTitel] = useState(typeof preTitel === 'string' ? preTitel.slice(0, 80) : '');
  const [now] = useState(() => Date.now());
  const [fristArt, setFristArt] = useState<DeadlineChoice>('none');
  const [fristDatum, setFristDatum] = useState<Date | null>(null);
  const [plaetze, setPlaetze] = useState<number | null>(null);
  // Blatt für einen Vorschlag: null = zu, 'new' = neuer, Zahl = bestehender wird bearbeitet.
  const [sheet, setSheet] = useState<'new' | number | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [erinnerung, setErinnerung] = useState(true);
  const [namenSichtbar, setNamenSichtbar] = useState(false);
  const [trainerName, setTrainerName] = useState('');
  const [arten, setArten] = useState<string[]>([]);
  const [notiz, setNotiz] = useState('');
  const [termine, setTermine] = useState<NeuerTermin[]>([]);
  const [kunden, setKunden] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const n = session?.user.user_metadata?.full_name;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- vorbestehend seit Production 2f7a1e7f; Logik bewusst unverändert
    if (n) setTrainerName(n);
  }, [session]);

  const toggle = <T,>(a: T[], v: T) => a.includes(v) ? a.filter(x => x !== v) : [...a, v];
  // Personen zählen: Gruppenmitglieder + Einzelne, doppelte nur einmal.
  const recipientCount = new Set([...groups.filter(g => gruppen.includes(g.groupId)).flatMap(g => g.memberIds), ...kunden]).size;

  const frist = deadlineDay(fristArt, termine, fristDatum, now);

  const saveSlot = (slot: NeuerTermin, another: boolean) => {
    const index = typeof sheet === 'number' ? sheet : null;
    setHint(null);
    // Gleicher Tag und gleicher Beginn: der bestehende Vorschlag wird ersetzt statt verdoppelt.
    setTermine(p => sortSlots([...p.filter((x, i) => i !== index && !slotExists([x], slot)), slot]));
    setSheet(another ? 'new' : null);
  };
  const addNextWeek = () => {
    const last = termine[termine.length - 1];
    const next = last ? nextWeek(last) : null;
    if (next && !slotExists(termine, next)) setTermine(p => sortSlots([...p, next]));
  };

  const handleSend = async () => {
    const missing = createHint({ titel, arten, slots: termine, recipients: gruppen.length + kunden.length, trainerName });
    // Ruhiger Hinweis direkt über dem Knopf statt roter Pflichtfelder.
    if (missing) { setHint(missing === 'needDates' ? u('needDates') : missing === 'needName' ? t('poll.errName') : u(missing)); return; }
    setHint(null);
    if (!session?.user.id) return;

    setLoading(true);
    const res = await createUmfrageV2({
      titel, arten, notiz, trainerName,
      termine: termine.map(tm => ({ datum: isoFromCh(tm.datum) as string, von: tm.von, bis: tm.bis || tm.von, ort: tm.ort.trim() })),
      groupIds: gruppen, userIds: kunden,
      antwortBis: frist ? deadlineIso(frist) : null,
      plaetze,
      namenSichtbar, erinnerung: erinnerung && !!frist,
    });
    setLoading(false);
    if (res.error || !res.umfrageId) { alert2(t('common.error'), u(ERR_KEY[res.error ?? 'failed'])); return; }
    const id = res.umfrageId;
    alert2(t('poll.sentTitle'), u('sent', { count: res.invited }), () => router.replace(`/umfrage/${id}` as never));
  };

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.topBar}>
        <TouchableOpacity onPress={handleBack} style={s.back} hitSlop={8}>
          <Ionicons name="chevron-back" size={22} color={C.white} />
        </TouchableOpacity>
      </View>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? undefined : 'height'}>
        <ScrollView
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          automaticallyAdjustKeyboardInsets
          contentContainerStyle={s.content}
        >
          <View style={s.header}>
            <Text style={s.title}>{t('poll.title')}</Text>
            <Text style={s.sub}>{t('poll.subtitle')}</Text>
          </View>

          <Input
            label={u('titleLabel')}
            placeholder={u('titlePlaceholder')}
            value={titel}
            onChangeText={v => { setHint(null); setTitel(v.slice(0, 80)); }}
            autoCapitalize="sentences"
          />

          <View style={s.chipRow}>
            {TRAINING_ARTEN.map(art => {
              const on = arten.includes(art);
              return (
                <TouchableOpacity key={art} style={[s.chip, on && s.chipOn]} onPress={() => { setHint(null); setArten(p => toggle(p, art)); }}
                  accessibilityRole="checkbox" accessibilityState={{ checked: on }}>
                  <Text style={[s.chipTxt, on && s.chipTxtOn]}>{art}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <Text style={s.lbl}>{u('forLabel')}</Text>
          {groups.length === 0 && clients.length === 0 ? <Text style={s.empty}>{`${u('noGroups')} ${t('poll.noClients')}`}</Text> : null}
          <View style={s.chipRow}>
            {groups.map(g => {
              const on = gruppen.includes(g.groupId);
              return (
                <TouchableOpacity key={g.groupId} style={[s.chip, on && s.chipOn]} onPress={() => { setHint(null); setGruppen(p => toggle(p, g.groupId)); }}
                  accessibilityRole="checkbox" accessibilityState={{ checked: on }} testID={`poll-group-${g.groupId}`}>
                  <Text style={[s.chipTxt, on && s.chipTxtOn]}>{`${on ? '✓ ' : ''}${g.title} · ${g.memberCount}`}</Text>
                </TouchableOpacity>
              );
            })}
            {clients.map(k => {
              const on = kunden.includes(k.id);
              return (
                <TouchableOpacity key={k.id} style={[s.chip, on && s.chipOn]} onPress={() => { setHint(null); setKunden(p => toggle(p, k.id)); }}
                  accessibilityRole="checkbox" accessibilityState={{ checked: on }}>
                  <Text style={[s.chipTxt, on && s.chipTxtOn]}>{k.name ?? t('poll.unknownClient')}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <Text style={s.lbl}>{u('slotsLabel', { count: termine.length })}</Text>
          {termine.length === 0 ? <Text style={s.empty}>{u('noSlots')}</Text> : null}
          {termine.map((tm, i) => {
            const d = parseCh(tm.datum);
            return (
              <View key={`${tm.datum}-${tm.von}`} style={s.slot}>
                <TouchableOpacity style={s.slotBody} onPress={() => setSheet(i)} accessibilityRole="button" testID={`poll-slot-${i}`}
                  accessibilityLabel={`${d ? formatDate(d, { weekday: 'long', day: 'numeric', month: 'long' }) : tm.datum}, ${tm.von}`}>
                  <View style={s.dayBox}>
                    <Text style={s.dayWd}>{d ? formatDate(d, { weekday: 'short' }).replace('.', '').toUpperCase() : ''}</Text>
                    <Text style={s.dayNr}>{d ? d.getDate() : '?'}</Text>
                  </View>
                  <View style={s.flex}>
                    <Text style={s.slotTime}>{`${tm.von}${tm.bis && tm.bis !== tm.von ? ` – ${tm.bis}` : ''}`}</Text>
                    <Text style={s.slotSub} numberOfLines={1}>{[d ? formatDate(d, { day: '2-digit', month: '2-digit', year: 'numeric' }) : null, tm.ort || null].filter(Boolean).join(' · ')}</Text>
                  </View>
                </TouchableOpacity>
                <TouchableOpacity style={s.slotX} onPress={() => setTermine(p => p.filter((_, idx) => idx !== i))} hitSlop={6}
                  accessibilityRole="button" accessibilityLabel={u('slotRemove')} testID={`poll-slot-remove-${i}`}>
                  <Ionicons name="close" size={18} color={C.textMuted} />
                </TouchableOpacity>
              </View>
            );
          })}
          <View style={s.chipRow}>
            <TouchableOpacity style={[s.chip, s.chipAdd]} onPress={() => setSheet('new')} accessibilityRole="button" testID="poll-add-slot">
              <Text style={[s.chipTxt, s.chipTxtOn]}>{u('slotAdd')}</Text>
            </TouchableOpacity>
            {termine.length > 0 ? (
              <TouchableOpacity style={[s.chip, s.chipAdd]} onPress={addNextWeek} accessibilityRole="button" testID="poll-next-week">
                <Text style={s.chipTxt}>{u('slotNextWeek')}</Text>
              </TouchableOpacity>
            ) : null}
          </View>

          <Text style={s.lbl}>{u('settings')}</Text>
          <View style={s.optCard}>
            <Text style={s.optLbl}>{frist ? `${u('deadline')}: ${formatDate(frist, { weekday: 'short', day: '2-digit', month: '2-digit' })}` : u('deadline')}</Text>
            <View style={s.chipRow}>
              {DEADLINES.map(d => {
                const on = fristArt === d.v;
                return (
                  <TouchableOpacity key={String(d.v)} style={[s.chipSm, on && s.chipOn]} onPress={() => setFristArt(d.v)}
                    accessibilityRole="radio" accessibilityState={{ selected: on }} testID={`poll-deadline-${d.v}`}>
                    <Text style={[s.chipTxt, on && s.chipTxtOn]}>{u(d.key)}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            {/* Eigenes Datum: Feld über die ganze Breite, nichts liegt neben oder über dem Drehrad. */}
            {fristArt === 'custom' ? <DateField value={fristDatum} onChange={setFristDatum} minimumDate={new Date(now)} /> : null}
            {fristArt !== 'none' && fristArt !== 'custom' && !frist ? <Text style={s.switchHint}>{u('deadlineNeedsSlot')}</Text> : null}

            <Text style={[s.optLbl, s.optGap]}>{u('seats')}</Text>
            <View style={s.chipRow}>
              {SEAT_STEPS.map(n => {
                const on = plaetze === n;
                return (
                  <TouchableOpacity key={n ?? 'open'} style={[s.chipSm, on && s.chipOn]} onPress={() => setPlaetze(n)}
                    accessibilityRole="radio" accessibilityState={{ selected: on }}>
                    <Text style={[s.chipTxt, on && s.chipTxtOn]}>{n === null ? u('seatsPlaceholder') : String(n)}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {frist ? (
              <View style={s.switchRow}>
                <Text style={s.switchTxt}>{u('reminder')}</Text>
                <Switch value={erinnerung} onValueChange={setErinnerung} trackColor={{ true: C.accent }} accessibilityLabel={u('reminder')} />
              </View>
            ) : null}
            <View style={s.switchRow}>
              <View style={{ flex: 1 }}>
                <Text style={s.switchTxt}>{u('showNames')}</Text>
                <Text style={s.switchHint}>{u('showNamesHint')}</Text>
              </View>
              <Switch value={namenSichtbar} onValueChange={setNamenSichtbar} trackColor={{ true: C.accent }} accessibilityLabel={u('showNames')} />
            </View>
          </View>

          <Text style={s.lbl}>{t('poll.note')}</Text>
          <TextInput
            style={s.textarea}
            value={notiz}
            onChangeText={setNotiz}
            placeholder={t('poll.notePlaceholder')}
            placeholderTextColor={C.textPlaceholder}
            selectionColor={C.accent}
            multiline
          />
          <Input
            label={t('poll.trainerName')}
            placeholder={t('poll.trainerNamePlaceholder')}
            value={trainerName}
            onChangeText={v => { setHint(null); setTrainerName(v); }}
            autoCapitalize="words"
            style={{ marginTop: 12 }}
          />

          <Text style={s.count} testID="poll-recipient-count">{u('recipientCount', { people: recipientCount })}</Text>
          {hint ? <Text style={s.hint} accessibilityRole="alert" accessibilityLiveRegion="polite" testID="poll-hint">{hint}</Text> : null}
          <Button label={t('poll.send')} onPress={handleSend} loading={loading} style={s.sendBtn} />
        </ScrollView>
      </KeyboardAvoidingView>
      <SlotSheet
        visible={sheet !== null}
        initial={typeof sheet === 'number' ? termine[sheet] ?? null : null}
        nr={typeof sheet === 'number' ? sheet + 1 : termine.length + 1}
        taken={termine.map(tm => tm.datum)}
        places={knownPlaces(termine)}
        now={now}
        onClose={() => setSheet(null)}
        onSave={saveSlot}
      />
    </SafeAreaView>
  );
}

const DEADLINES: { v: DeadlineChoice; key: 'deadlineNone' | 'deadline1' | 'deadline3' | 'deadlineCustom' }[] = [
  { v: 'none', key: 'deadlineNone' }, { v: 1, key: 'deadline1' }, { v: 3, key: 'deadline3' }, { v: 'custom', key: 'deadlineCustom' },
];

const ERR_KEY: Record<CreateError, 'errInvalid' | 'errNoRecipients' | 'errRate' | 'errClubPlan' | 'errFailed'> = {
  invalid: 'errInvalid', no_recipients: 'errNoRecipients', rate_limited: 'errRate', club_plan: 'errClubPlan', failed: 'errFailed',
};

// Kleine Alert-Hülle (Titel + Text + optionaler OK-Callback) — hält handleSend schlank.
function alert2(title: string, message: string, onOk?: () => void) {
  Alert.alert(title, message, onOk ? [{ text: 'OK', onPress: onOk }] : undefined);
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.bg },
  topBar:  { paddingHorizontal: 12, paddingTop: 4 },
  back:    { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  content: { paddingHorizontal: 16, paddingBottom: 48, gap: 4 },
  header:  { paddingVertical: 8, paddingBottom: 4 },
  title:   { color: C.white, fontSize: 26, fontWeight: '800' },
  sub:     { color: C.muted, fontSize: 13, marginTop: 4 },
  lbl:     { color: C.muted, fontSize: 12, fontWeight: '600', letterSpacing: 0.5, textTransform: 'uppercase', marginTop: 18, marginBottom: 8 },
  textarea:{ minHeight: 90, backgroundColor: C.input, borderRadius: 12, borderWidth: 1, borderColor: C.border, padding: 14, color: C.white, fontSize: 15, textAlignVertical: 'top' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip:    { minHeight: 40, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 20, borderWidth: 1, borderColor: C.border, backgroundColor: C.card },
  chipOn:  { borderColor: C.accent, backgroundColor: 'rgba(0,255,204,0.10)' },
  chipTxt: { color: C.textMuted, fontSize: 13, fontWeight: '600' },
  chipTxtOn:{ color: C.accent },
  empty:   { color: C.textMuted, fontSize: 13, marginBottom: 8 },
  flex:    { flex: 1 },
  chipSm:  { minHeight: 36, paddingHorizontal: 12, borderRadius: 18, borderWidth: 1, borderColor: C.border, backgroundColor: C.cardAlt, justifyContent: 'center' },
  chipAdd: { borderStyle: 'dashed', borderColor: C.borderLight },
  slot:    { flexDirection: 'row', alignItems: 'center', backgroundColor: C.card, borderRadius: 14, borderWidth: 1, borderColor: C.border, marginBottom: 8 },
  slotBody:{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10 },
  dayBox:  { width: 44, height: 44, borderRadius: 12, backgroundColor: C.accentDim, alignItems: 'center', justifyContent: 'center' },
  dayWd:   { fontSize: 10, color: C.accent, fontWeight: '800', opacity: 0.8 },
  dayNr:   { fontSize: 17, color: C.accent, fontWeight: '800' },
  slotTime:{ color: C.white, fontSize: 15, fontWeight: '800' },
  slotSub: { color: C.textMuted, fontSize: 12, marginTop: 2 },
  slotX:   { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  hint:    { color: C.white, fontSize: 13, lineHeight: 18, backgroundColor: C.cardAlt, borderRadius: 12, borderWidth: 1, borderColor: C.borderLight, padding: 12, marginTop: 10 },
  optGap:  { marginTop: 6 },
  count:   { color: C.accent, fontSize: 12, fontWeight: '700', marginTop: 10 },
  optCard: { backgroundColor: C.card, borderRadius: 14, borderWidth: 1, borderColor: C.border, padding: 14, gap: 10 },
  optLbl:  { color: C.textMuted, fontSize: 12, fontWeight: '600' },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 },
  switchTxt: { color: C.white, fontSize: 14, fontWeight: '600', flex: 1 },
  switchHint: { color: C.textMuted, fontSize: 12, marginTop: 2 },
  sendBtn: { marginTop: 24 },
});
