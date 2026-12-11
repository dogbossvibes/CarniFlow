import { useEffect, useState } from 'react';
import { StyleSheet, Switch, Text, View } from 'react-native';
import { C } from '@/constants/colors';
import { getTrainerSearchListing, setTrainerSearchListing } from '@/services/trainerService';
import { useTrainerStartT } from './i18nStart';

// Trainersuche nur mit Zustimmung (11.12.2026): eigener Schalter im Trainer-Profil,
// sofort gespeichert. Fehlt die Spalte noch (Migration nicht eingespielt), bleibt er weg.
export function TrainerSearchSwitch({ userId }: { userId: string }) {
  const t = useTrainerStartT();
  const [listed, setListed] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    getTrainerSearchListing(userId).then(v => { if (alive) setListed(v); }, () => undefined);
    return () => { alive = false; };
  }, [userId]);
  if (listed === null) return null;
  const change = async (value: boolean) => {
    if (busy) return;
    setBusy(true); setListed(value);
    const ok = await setTrainerSearchListing(userId, value);
    if (!ok) setListed(!value);
    setBusy(false);
  };
  return (
    <View style={s.row} testID="trainer-search-switch">
      <View style={s.flex}>
        <Text style={s.title}>{t('searchListed')}</Text>
        <Text style={s.sub}>{t('searchListedSub')}</Text>
      </View>
      <Switch value={listed} onValueChange={change} disabled={busy} accessibilityLabel={t('searchListed')}
        trackColor={{ false: C.cardAlt, true: C.accent }} thumbColor={C.white} />
    </View>
  );
}

const s = StyleSheet.create({
  row:   { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 20, borderRadius: 14, borderWidth: 1, borderColor: C.border, backgroundColor: C.input, padding: 14 },
  flex:  { flex: 1 },
  title: { fontSize: 15, color: C.white, fontWeight: '700' },
  sub:   { fontSize: 12.5, color: C.muted, marginTop: 3, lineHeight: 17 },
});
