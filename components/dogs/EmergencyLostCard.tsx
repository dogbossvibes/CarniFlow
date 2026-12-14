import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Linking, Share, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { C } from '@/constants/colors';
import { AnyvoButton } from '@/components/ui/AnyvoButton';
import { AnyvoCard } from '@/components/ui/AnyvoCard';
import { Input } from '@/components/ui/Input';
import { formatDate, formatTime } from '@/i18n/format';
import { useT } from '@/i18n';
import { ANIMUNDO_LOST_URL } from '@/features/dogs/registry';
import { loadDogCareProfile } from '@/services/dogCareService';
import {
  endLostMode, isLostActive, LOST_DAYS, LOST_LIMITS, loadEmergencyLost, phoneFromContact, startLostMode, updateLostDetails,
  type EmergencyLost, type LostDetails,
} from '@/services/emergencyCardService';

// Vermisst-Modus der Notfallkarte (14.12.2026). Gleicher Link/QR wie die Karte;
// die Webseite zeigt dann oben «Ich werde vermisst» und das Telefon. Fehlen die
// Spalten noch in der Datenbank (Migration 20261230120000), bleibt die Karte weg.


const detailsOf = (lost: EmergencyLost | null): LostDetails => ({
  phone: lost?.lost_phone ?? '', area: lost?.lost_area ?? '', note: lost?.lost_note ?? '',
});
const sameDetails = (a: LostDetails, b: LostDetails) => a.phone.trim() === b.phone.trim() && a.area.trim() === b.area.trim() && a.note.trim() === b.note.trim();

export async function openExternal(url: string, onFail: () => void) {
  try { await Linking.openURL(url); } catch { onFail(); }
}

export function EmergencyLostCard({
  cardId, dogId, dogName, link, isSwiss, showToast,
}: {
  cardId: string; dogId: string; dogName: string; link: string | null; isSwiss: boolean;
  showToast: (message: string) => void;
}) {
  const { t } = useT();
  // undefined = lädt, null = nicht verfügbar (Spalten fehlen / Lesefehler)
  const [lost, setLost] = useState<EmergencyLost | null | undefined>(undefined);
  const [form, setForm] = useState<LostDetails | null>(null);   // Formular vor dem Einschalten
  const [edit, setEdit] = useState<LostDetails>({ phone: '', area: '', note: '' });
  const [busy, setBusy] = useState(false);
  const run = useRef(0);

  const load = useCallback(async () => {
    const current = ++run.current;
    const next = await loadEmergencyLost(cardId);
    if (current !== run.current) return;
    setLost(next);
    setEdit(detailsOf(next));
  }, [cardId]);

  // Neue Karte = neue Instanz (key={card.id} im Bildschirm), darum hier nur laden.
  useEffect(() => { void load(); return () => { run.current += 1; }; }, [load]);

  if (!lost) return null;
  const active = isLostActive(lost);

  const openForm = async () => {
    const saved = detailsOf(lost);
    if (!saved.phone) {
      try { const care = await loadDogCareProfile(dogId); saved.phone = phoneFromContact(care.data?.emergency_contact); } catch { /* ohne Vorschlag */ }
    }
    setForm(saved);
  };

  const start = async () => {
    if (!form || busy) return;
    setBusy(true);
    try {
      const result = await startLostMode(cardId, form);
      if (result.error || !result.data) { showToast(t('emergency.saveFailed')); return; }
      setLost(result.data); setEdit(detailsOf(result.data)); setForm(null);
      showToast(t('emergency.lostStarted'));
    } catch { showToast(t('emergency.saveFailed')); } finally { setBusy(false); }
  };

  const save = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const result = await updateLostDetails(cardId, edit);
      if (result.error) { showToast(t('emergency.saveFailed')); return; }
      await load();
      showToast(t('emergency.saved'));
    } catch { showToast(t('emergency.saveFailed')); } finally { setBusy(false); }
  };

  const end = () => {
    Alert.alert(t('emergency.lostFoundTitle'), t('emergency.lostFoundBody'), [
      { text: t('health.shareCancel'), style: 'cancel' },
      { text: t('emergency.lostFound', { name: dogName }), onPress: () => void (async () => {
        if (busy) return;
        setBusy(true);
        try {
          const result = await endLostMode(cardId, lost.lost_since);
          if (result.error) { showToast(t('emergency.saveFailed')); return; }
          await load();
          showToast(t('emergency.lostEnded', { name: dogName }));
        } catch { showToast(t('emergency.saveFailed')); } finally { setBusy(false); }
      })() },
    ]);
  };

  const share = async () => {
    if (!link) return;
    try { await Share.share({ message: `${t('emergency.lostShareMessage', { name: dogName })}\n${link}` }); } catch { showToast(t('emergency.shareFailed')); }
  };

  const official = <View style={s.info}>
    <Ionicons name="information-circle-outline" size={18} color={C.trackBlue} />
    <View style={s.flex}>
      <Text style={s.infoText}>{t(isSwiss ? 'emergency.lostOfficialCH' : 'emergency.lostOfficialOther', { name: dogName })}</Text>
      {isSwiss ? <TouchableOpacity onPress={() => void openExternal(ANIMUNDO_LOST_URL, () => showToast(t('officialRegistration.errors.linkUnavailable')))}
        accessibilityRole="link" hitSlop={{ top: 8, bottom: 8 }} style={s.infoLinkWrap}>
        <Text style={s.infoLink}>{t('emergency.lostOpenAnimundo')} ›</Text>
      </TouchableOpacity> : null}
    </View>
  </View>;

  const fields = (value: LostDetails, onChange: (next: LostDetails) => void) => <View style={s.fields}>
    <Input label={t('emergency.lostPhone')} value={value.phone} onChangeText={phone => onChange({ ...value, phone })}
      keyboardType="phone-pad" maxLength={LOST_LIMITS.phone} textContentType="telephoneNumber" autoComplete="tel" />
    {!value.phone.trim() ? <Text style={s.warn}>{t('emergency.lostNoPhone')}</Text> : null}
    <Input label={t('emergency.lostArea')} value={value.area} onChangeText={area => onChange({ ...value, area })}
      placeholder={t('emergency.lostAreaPlaceholder')} maxLength={LOST_LIMITS.area} autoCapitalize="sentences" />
    <Input label={t('emergency.lostNote')} value={value.note} onChangeText={note => onChange({ ...value, note })}
      placeholder={t('emergency.lostNotePlaceholder')} maxLength={LOST_LIMITS.note} autoCapitalize="sentences" multiline />
  </View>;

  if (!active) {
    return <AnyvoCard>
      <View style={s.head}>
        <Text style={s.title}>{t('emergency.lostTitle')}</Text>
        <Text style={s.off}>{t('emergency.lostOff')}</Text>
      </View>
      <Text style={s.hint}>{t('emergency.lostIntro', { name: dogName })}</Text>
      {form ? <>
        {fields(form, setForm)}
        <AnyvoButton label={t('emergency.lostConfirm')} icon="alert-circle-outline" variant="danger" onPress={() => void start()} loading={busy} style={s.gapTop} />
        <AnyvoButton label={t('health.shareCancel')} variant="ghost" onPress={() => setForm(null)} />
      </> : <AnyvoButton label={t('emergency.lostStart', { name: dogName })} icon="alert-circle-outline" variant="danger" onPress={() => void openForm()} style={s.gapTop} />}
    </AnyvoCard>;
  }

  const since = new Date(lost.lost_since as string);
  const until = new Date(lost.lost_until as string);
  return <View style={s.gap}>
    <View style={s.alarm} accessibilityRole="summary">
      <Text style={s.alarmTitle}>● {t('emergency.lostStart', { name: dogName })}</Text>
      <Text style={s.hint}>{t('emergency.lostActiveSince', { date: formatDate(since), time: formatTime(since), end: formatDate(until), days: LOST_DAYS })}</Text>
      {fields(edit, setEdit)}
      {!sameDetails(edit, detailsOf(lost)) ? <AnyvoButton label={t('emergency.lostSave')} icon="checkmark" variant="secondary" onPress={() => void save()} loading={busy} style={s.gapTop} /> : null}
      {link ? <AnyvoButton label={t('emergency.lostPreview')} icon="eye-outline" variant="secondary" onPress={() => void openExternal(link, () => showToast(t('officialRegistration.errors.linkUnavailable')))} style={s.gapTop} /> : null}
      <AnyvoButton label={t('emergency.lostFound', { name: dogName })} icon="checkmark-circle-outline" onPress={end} loading={busy} style={s.gapTop} />
      {link ? <AnyvoButton label={t('emergency.lostShare')} icon="share-outline" variant="secondary" onPress={() => void share()} style={s.gapTop} /> : null}
    </View>
    {official}
    <Text style={[s.hint, s.center]}>{t('emergency.lostNever')}</Text>
  </View>;
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  gap: { gap: 12 },
  gapTop: { marginTop: 10 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  title: { color: C.trackText, fontSize: 15, fontWeight: '900' },
  off: { color: C.trackTextSec, fontSize: 12, fontWeight: '800', backgroundColor: C.trackCardAlt, paddingHorizontal: 10, paddingVertical: 3, borderRadius: 10, overflow: 'hidden' },
  hint: { color: C.trackTextSec, fontSize: 12, lineHeight: 18, marginTop: 6 },
  center: { textAlign: 'center' },
  warn: { color: C.trackWarning, fontSize: 12, lineHeight: 17, marginTop: -6 },
  fields: { gap: 14, marginTop: 12 },
  alarm: { backgroundColor: 'rgba(255,93,108,0.10)', borderWidth: 1, borderColor: 'rgba(255,93,108,0.45)', borderRadius: 18, padding: 14 },
  alarmTitle: { color: C.trackDanger, fontSize: 16, fontWeight: '900' },
  info: { flexDirection: 'row', gap: 10, alignItems: 'flex-start', backgroundColor: 'rgba(77,163,255,0.09)', borderWidth: 1, borderColor: 'rgba(77,163,255,0.35)', borderRadius: 14, padding: 12 },
  infoText: { color: C.trackText, fontSize: 13, lineHeight: 19 },
  infoLinkWrap: { minHeight: 32, justifyContent: 'center', alignSelf: 'flex-start' },
  infoLink: { color: C.trackBlue, fontSize: 13, fontWeight: '800' },
});
