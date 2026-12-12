import { useCallback, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import { C } from '@/constants/colors';
import { useT } from '@/i18n';
import { formatIsoDay } from '@/i18n/format';
import { listServerTrainingFocuses, type ServerFocus } from '@/services/trainingDocumentService';
import type { Dog } from '@/types';

// Sparten-neutrale Bausteine für eine eigene Sparten-Seite (zuerst Agility; gedacht
// auch für Obedience, Mondioring usw.): Kopfbild, Hund wählen, «Fürs nächste Mal».
// Texte kommen vom Aufrufer, damit jede Sparte ihre eigenen Worte behält.

export function SparteHero({ title, subtitle, color = '#1b2533' }: { title: string; subtitle: string; color?: string }) {
  return (
    <View style={[s.hero, { backgroundColor: color }]}>
      <Text style={s.heroTitle} accessibilityRole="header">{title}</Text>
      <Text style={s.heroSub}>{subtitle}</Text>
    </View>
  );
}

export function DogSwitchCard({ dogs, dogId, onChange, changeLabel }: {
  dogs: readonly Pick<Dog, 'id' | 'name'>[]; dogId: string | null; onChange: (id: string) => void; changeLabel: string;
}) {
  const [open, setOpen] = useState(false);
  const dog = dogs.find(d => d.id === dogId);
  return (
    <>
      <TouchableOpacity accessibilityRole="button" disabled={dogs.length < 2} accessibilityState={{ expanded: open }}
        accessibilityLabel={`${dog?.name ?? ''}${dogs.length > 1 ? `, ${changeLabel}` : ''}`}
        style={[s.card, s.dogRow]} onPress={() => setOpen(v => !v)}>
        <View style={s.dogAvatar}><Ionicons name="paw" size={16} color={C.accentText} /></View>
        <Text style={s.dogName}>{dog?.name ?? '—'}</Text>
        {dogs.length > 1 && <Text style={s.muted}>{changeLabel} ›</Text>}
      </TouchableOpacity>
      {open && (
        <View style={s.chips}>
          {dogs.map(d => (
            <TouchableOpacity key={d.id} accessibilityRole="radio" accessibilityState={{ checked: d.id === dogId }}
              style={[s.chip, d.id === dogId && s.chipOn]} onPress={() => { onChange(d.id); setOpen(false); }}>
              <Text style={[s.chipTxt, d.id === dogId && s.chipTxtOn]}>{d.name}</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}
    </>
  );
}

/** Neuester offener «Fürs nächste Mal»-Hinweis eines Hundes für eine Sparte (Server, wie im Hundeprofil). */
export function useNextFocus(owner: string | null, dogId: string | null, disciplineKey: string): ServerFocus | null {
  const [focus, setFocus] = useState<ServerFocus | null>(null);
  useFocusEffect(useCallback(() => {
    if (!owner || !dogId) { setFocus(null); return; }
    let alive = true;
    void listServerTrainingFocuses(owner, dogId, disciplineKey, undefined, () => alive).then(res => {
      if (!alive) return;
      const open = (res.data ?? []).filter(f => f.status !== 'done')
        .sort((a, b) => b.source_date_snapshot.localeCompare(a.source_date_snapshot));
      setFocus(open[0] ?? null);
    }).catch(() => {});
    return () => { alive = false; };
  }, [owner, dogId, disciplineKey]));
  return focus;
}

export function NextFocusCard({ focus, title }: { focus: ServerFocus | null; title: (date: string) => string }) {
  const { locale } = useT();
  if (!focus) return null;
  return (
    <View style={[s.card, { borderColor: '#3a4a3f' }]} testID="sparte-next-focus">
      <Text style={s.eyebrow}>{title(formatIsoDay(focus.source_date_snapshot, locale))}</Text>
      <Text style={s.body}>{focus.exercise_name_snapshot ? `${focus.exercise_name_snapshot}: ` : ''}{focus.text}</Text>
    </View>
  );
}

/** Ziel für «Training abschliessen»: die normale Trainingsdoku, vorbefüllt mit Hund, Sparte, Dauer und Notiz. */
export function prefilledDocumentRoute(input: { dogId: string; discipline: string; durationSec?: number; note?: string }) {
  return {
    pathname: '/unit/document',
    params: {
      dogId: input.dogId, discipline: input.discipline,
      ...(input.durationSec && input.durationSec > 0 ? { duration: String(Math.round(input.durationSec)) } : {}),
      ...(input.note ? { note: input.note } : {}),
    },
  } as const;
}

const s = StyleSheet.create({
  hero: { height: 140, borderRadius: 22, padding: 16, justifyContent: 'flex-end', marginBottom: 14, borderWidth: 1, borderColor: '#243042' },
  heroTitle: { color: C.white, fontSize: 30, fontWeight: '900', letterSpacing: -0.6 },
  heroSub: { color: '#CFCFCF', fontSize: 13, marginTop: 2 },
  card: { backgroundColor: C.card, borderRadius: 18, borderWidth: 1, borderColor: C.border, padding: 14, marginBottom: 12 },
  dogRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  dogAvatar: { width: 34, height: 34, borderRadius: 17, backgroundColor: '#7E97B8', alignItems: 'center', justifyContent: 'center' },
  dogName: { flex: 1, color: C.white, fontSize: 16, fontWeight: '800' },
  muted: { color: C.textMuted, fontSize: 13 },
  eyebrow: { color: C.accent, fontSize: 11, fontWeight: '800', letterSpacing: 1.2, textTransform: 'uppercase' },
  body: { color: C.white, fontSize: 15, lineHeight: 21, marginTop: 6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  chip: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 999, borderWidth: 1, borderColor: C.borderLight, backgroundColor: C.cardAlt },
  chipOn: { backgroundColor: C.accentDim, borderColor: C.accent },
  chipTxt: { color: '#d6d9de', fontSize: 14 },
  chipTxtOn: { color: C.accent, fontWeight: '700' },
});
