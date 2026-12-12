import { useCallback, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { C } from '@/constants/colors';
import { useT } from '@/i18n';
import { formatDate } from '@/i18n/format';
import { useSession } from '@/hooks/useSession';
import { useDogs } from '@/hooks/useDogs';
import { useAgilityT } from '@/features/agility/i18n';
import { loadAgilitySession, type AgilitySession } from '@/features/agility/repository';
import { RunsCard, RunVideo, agilityStyles } from '@/features/agility/ui';
import type { AgilityRun } from '@/features/agility/model';

// Ein abgeschlossenes Agility-Training: alle Läufe mit Zeit, Fehlern, Notiz und Video.
export default function AgilityDetailScreen() {
  const t = useAgilityT();
  const { t: tc, locale } = useT();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { session } = useSession();
  const uid = session?.user?.id ?? null;
  const { dogs } = useDogs();
  const [item, setItem] = useState<AgilitySession | null | undefined>(undefined);
  const [open, setOpen] = useState<AgilityRun | null>(null);

  useFocusEffect(useCallback(() => {
    if (!uid || !id) return;
    let alive = true;
    void loadAgilitySession(uid, id).then(x => { if (alive) setItem(x); });
    return () => { alive = false; };
  }, [uid, id]));

  const dogName = item ? dogs.find(d => d.id === item.data.dogId)?.name ?? '' : '';
  const runIndex = open && item ? item.data.runs.findIndex(r => r.id === open.id) : -1;

  return (
    <SafeAreaView style={s.safe} edges={['top', 'bottom']}>
      <View style={s.header}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel={tc('common.back')} onPress={() => router.back()} style={s.iconBtn}>
          <Ionicons name="chevron-back" size={22} color={C.white} />
        </TouchableOpacity>
        <Text style={s.title}>{t('detailTitle')}</Text>
        <View style={s.iconBtn} />
      </View>
      <ScrollView contentContainerStyle={s.content}>
        {item === undefined ? <ActivityIndicator color={C.accent} /> : item === null ? (
          <Text style={agilityStyles.muted}>{t('notFound')}</Text>
        ) : (
          <>
            <Text style={s.eyebrow}>{`${dogName} · ${formatDate(new Date(item.data.startedAt), undefined, locale)}`}</Text>
            <Text style={s.h1}>{t('runsSaved', { count: item.data.runs.length })}</Text>
            <RunsCard runs={item.data.runs} locale={locale ?? 'de'} onPressRun={r => setOpen(cur => (cur?.id === r.id ? null : r))} onPlayVideo={r => setOpen(r)} />
            {open && (
              <View style={agilityStyles.card}>
                <Text style={agilityStyles.cardTitle}>{t('resultTitle', { n: runIndex + 1 })}</Text>
                {open.marks.some(m => m.spot) && (
                  <Text style={[agilityStyles.muted, { marginTop: 4 }]}>
                    {open.marks.filter(m => m.spot).map(m => `${t(`kind.${m.kind}`)}: ${t(`spot.${m.spot}`)}`).join(' · ')}
                  </Text>
                )}
                {open.note && <Text style={s.note}>{open.note}</Text>}
                {open.videoUrl && <View style={{ marginTop: 10 }}><RunVideo url={open.videoUrl} /></View>}
              </View>
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 4 },
  title: { color: C.white, fontSize: 18, fontWeight: '800' },
  iconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  content: { paddingHorizontal: 20, paddingBottom: 40 },
  eyebrow: { color: C.accent, fontSize: 12, fontWeight: '800', letterSpacing: 1.2, textTransform: 'uppercase' },
  h1: { color: C.white, fontSize: 24, fontWeight: '800', marginTop: 4, marginBottom: 14 },
  note: { color: C.white, fontSize: 15, marginTop: 8, lineHeight: 21 },
});
