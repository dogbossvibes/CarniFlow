import { useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { C } from '@/constants/colors';
import { AnyvoButton } from '@/components/ui/AnyvoButton';
import { ContactScreenHeader } from '@/features/contacts/ContactScreenHeader';
import { useCapabilities } from '@/hooks/useCapabilities';
import { ROLE_GUIDE_STEPS, resolveTarget, type RoleGuideAudience, type RoleGuideTopic } from './roleGuideModel';
import { useRoleGuideT, type RoleGuideKey } from './roleGuideI18n';

// Anleitung nach Rolle (Betreuung oder Training mit Trainer:in), Muster «Anleitung für Vereine».
// Nur lesen: zeigt Schritte und öffnet bestehende Bildschirme. Schreibt nichts.
export default function RoleGuideScreen({ topic }: { topic: RoleGuideTopic }) {
  const router = useRouter();
  const t = useRoleGuideT();
  const { isTrainerModule } = useCapabilities();
  const [tab, setTab] = useState<RoleGuideAudience>('a');
  // undefined = noch keine eigene Wahl (erster Schritt offen), null = alles zu.
  const [openId, setOpenId] = useState<string | null | undefined>(undefined);
  const steps = ROLE_GUIDE_STEPS[topic][tab];
  const expanded = openId === undefined ? steps[0]?.id ?? null : openId;
  const k = (s: string) => s as RoleGuideKey;

  return (
    <View style={s.root}>
      <SafeAreaView edges={['top']} style={s.flex}>
        <ContactScreenHeader title={t(k(`title_${topic}`))} />
        <ScrollView contentContainerStyle={s.scroll} testID="role-guide-scroll">
          <View style={s.seg} accessibilityRole="tablist">
            {(['a', 'b'] as const).map(a => (
              <TouchableOpacity key={a} style={[s.segItem, tab === a && s.segOn]} accessibilityRole="tab"
                accessibilityState={{ selected: tab === a }} testID={`role-guide-tab-${a}`}
                onPress={() => { setTab(a); setOpenId(undefined); }}>
                <Text style={[s.segText, tab === a && s.segTextOn]}>{t(k(`tab_${topic}_${a}`))}</Text>
              </TouchableOpacity>
            ))}
          </View>
          <Text style={s.hint}>{t('tapStep')}</Text>
          {steps.map((st, i) => {
            const isOpen = expanded === st.id;
            return (
              <View key={st.id} style={[s.step, isOpen && s.stepOpen]} testID={`role-guide-step-${st.id}`}>
                <TouchableOpacity style={s.stepHead} accessibilityRole="button" accessibilityState={{ expanded: isOpen }}
                  accessibilityLabel={`${i + 1}. ${t(k(`${st.id}_title`))}`}
                  testID={`role-guide-toggle-${st.id}`} onPress={() => setOpenId(isOpen ? null : st.id)}>
                  <View style={s.num}><Text style={s.numText}>{i + 1}</Text></View>
                  <View style={s.flex}>
                    <Text style={s.stepTitle}>{t(k(`${st.id}_title`))}</Text>
                    {!isOpen ? <Text style={s.stepSub}>{t(k(`${st.id}_sub`))}</Text> : null}
                  </View>
                  <Ionicons name={isOpen ? 'chevron-up' : 'chevron-down'} size={16} color={C.trackTextMut} accessible={false} />
                </TouchableOpacity>
                {isOpen ? (
                  <View style={s.stepBody}>
                    <Text style={s.body}>{t(k(`${st.id}_text`))}</Text>
                    {st.target ? (
                      <AnyvoButton style={{ marginTop: 12 }} label={t(k(`${st.id}_btn`))}
                        onPress={() => router.push(resolveTarget(st.target!, isTrainerModule) as never)} />
                    ) : null}
                  </View>
                ) : null}
              </View>
            );
          })}
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.trackBg },
  flex: { flex: 1 },
  scroll: { padding: 16, gap: 10, paddingBottom: 48 },
  seg: { flexDirection: 'row', borderRadius: 12, backgroundColor: C.trackCardAlt, padding: 3 },
  segItem: { flex: 1, minHeight: 40, borderRadius: 9, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  segOn: { backgroundColor: C.trackPrimary },
  segText: { color: C.trackTextSec, fontSize: 14, fontWeight: '800', textAlign: 'center' },
  segTextOn: { color: '#04110F' },
  hint: { color: C.trackTextSec, fontSize: 13, lineHeight: 19 },
  body: { color: C.trackTextSec, fontSize: 14, lineHeight: 21 },
  step: { borderRadius: 14, borderWidth: 1, borderColor: C.trackBorder, backgroundColor: C.trackCard },
  stepOpen: { borderColor: C.trackPrimary },
  stepHead: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, paddingHorizontal: 12, paddingVertical: 10 },
  num: { width: 28, height: 28, borderRadius: 14, backgroundColor: C.accentDim, alignItems: 'center', justifyContent: 'center' },
  numText: { color: C.trackPrimary, fontSize: 13, fontWeight: '800' },
  stepTitle: { color: C.trackText, fontSize: 15, fontWeight: '800' },
  stepSub: { color: C.trackTextSec, fontSize: 12, marginTop: 2, lineHeight: 17 },
  stepBody: { paddingHorizontal: 12, paddingBottom: 14, paddingLeft: 52 },
});
