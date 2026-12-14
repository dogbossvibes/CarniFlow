import { useEffect, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { C } from '@/constants/colors';
import { useT } from '@/i18n';
import type { TranslationKey } from '@/i18n/de-CH';
import { supabase } from '@/lib/supabase';
import { ContactScreenHeader } from '@/features/contacts/ContactScreenHeader';
import { eventTotal, eventsBy, isoWeek, parseUsageStats, subscriptionShare, type UsageStats } from '@/features/usage/usageStatsData';
import { STACK_SCREEN_EDGES } from '@/lib/safeAreaEdges';

// Seite «Zahlen» (Mockup nutzungsmessung/mockup.png, 12.12.2026): nur für das ANYVO-Team
// (Server: app_admins). Zeigt nur Summen und Prozente; Gruppen unter 5 Konten liefert der
// Server gar nicht erst. Läuft in der App und im Browser-Planer.

const ZEITRAUM = [4, 12, 52] as const;
type Zeitraum = typeof ZEITRAUM[number];
type Zustand = { art: 'laden' } | { art: 'fehler'; kein_zugang: boolean } | { art: 'ok'; daten: UsageStats };

const pct = (v: number | null | undefined) => (v == null ? '–' : `${Math.round(v)} %`);

async function ladeZahlen(w: Zeitraum): Promise<Zustand> {
  try {
    const { data, error } = await supabase.rpc('usage_stats', { p_weeks: w });
    if (error) return { art: 'fehler', kein_zugang: (error as { code?: string }).code === '42501' };
    return { art: 'ok', daten: parseUsageStats(data) };
  } catch {
    return { art: 'fehler', kein_zugang: false };
  }
}

export default function ZahlenScreen() {
  const { t } = useT();
  const [wochen, setWochen] = useState<Zeitraum>(12);
  const [zustand, setZustand] = useState<Zustand>({ art: 'laden' });
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    let active = true;
    void ladeZahlen(wochen).then(z => { if (active) setZustand(z); });
    return () => { active = false; };
  }, [wochen]);
  const waehle = (w: Zeitraum) => { if (w === wochen) return; setZustand({ art: 'laden' }); setWochen(w); };

  const neuLaden = async () => { setRefreshing(true); setZustand(await ladeZahlen(wochen)); setRefreshing(false); };

  return (
    <SafeAreaView style={s.safe} edges={STACK_SCREEN_EDGES}>
      <ContactScreenHeader title={t('zahlen.title')} subtitle={t('zahlen.subtitle')} />
      <ScrollView
        contentContainerStyle={s.inhalt}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={neuLaden} tintColor={C.accent} />}
      >
        <View style={s.tabs} accessibilityRole="tablist">
          {ZEITRAUM.map(w => (
            <TouchableOpacity
              key={w}
              style={[s.tab, wochen === w && s.tabAn]}
              onPress={() => waehle(w)}
              accessibilityRole="tab"
              accessibilityState={{ selected: wochen === w }}
            >
              <Text style={[s.tabTxt, wochen === w && s.tabTxtAn]}>{t(`zahlen.range${w}` as TranslationKey)}</Text>
            </TouchableOpacity>
          ))}
        </View>

        {zustand.art === 'laden' && <ActivityIndicator color={C.accent} style={{ marginTop: 40 }} />}
        {zustand.art === 'fehler' && (
          <View style={s.karte}><Text style={s.text}>{t(zustand.kein_zugang ? 'zahlen.noAccess' : 'zahlen.error')}</Text></View>
        )}
        {zustand.art === 'ok' && <Inhalt d={zustand.daten} />}
      </ScrollView>
    </SafeAreaView>
  );
}

function Inhalt({ d }: { d: UsageStats }) {
  const { t } = useT();
  const f = d.funnel;
  const bereiche = eventsBy(d, 'area_opened');
  const offen = eventTotal(d, 'app_opened');
  const schritte = eventsBy(d, 'onboarding_step').sort((a, b) => a.detail.localeCompare(b.detail));
  const fertig = eventTotal(d, 'onboarding_done');
  const abo = eventsBy(d, 'paywall_viewed');
  const abbruch = eventsBy(d, 'purchase_cancelled');
  const funktionen = eventsBy(d, 'feature_used');

  return (
    <>
      <View style={s.kpis}>
        <Kpi wert={String(d.newAccounts)} label={t('zahlen.newAccounts')} />
        <Kpi wert={String(d.activeLastWeek)} label={t('zahlen.activeLastWeek')} />
        <Kpi wert={pct(subscriptionShare(d))} label={t('zahlen.withSubscription')} />
        <Kpi
          wert={f?.median_days_to_training == null ? '–' : t('zahlen.days', { n: f.median_days_to_training.toLocaleString('de-CH') })}
          label={t('zahlen.medianDays')}
        />
      </View>

      <Text style={s.abschnitt}>{t('zahlen.funnelTitle')}</Text>
      {f ? (
        <View style={s.karte}>
          <Balken label={t('zahlen.funnelAccount', { n: f.base })} wert={100} />
          <Balken label={t('zahlen.funnelDog1d')} wert={f.dog_1d} />
          <Balken label={t('zahlen.funnelDog7d')} wert={f.dog_7d} />
          <Balken label={t('zahlen.funnelTraining7d')} wert={f.training_7d} />
          <Balken label={t('zahlen.funnelSubscription')} wert={f.subscription} />
        </View>
      ) : (
        <View style={s.karte}><Text style={s.text}>{t('zahlen.tooFew', { n: d.minGroup })}</Text></View>
      )}

      <Text style={s.abschnitt}>{t('zahlen.cohortsTitle')}</Text>
      <View style={s.karte}>
        <View style={s.tabZeile}>
          {(['cohortStart', 'cohortSize', 'cohortW1', 'cohortW4', 'cohortW12'] as const).map(k => (
            <Text key={k} style={[s.zelle, s.zelleKopf]}>{t(`zahlen.${k}` as TranslationKey)}</Text>
          ))}
        </View>
        {d.cohorts.length === 0 && <Text style={s.text}>{t('zahlen.noData')}</Text>}
        {d.cohorts.map(c => (
          <View key={c.week} style={s.tabZeile}>
            <Text style={s.zelle}>{t('zahlen.week', { n: isoWeek(c.week) })}</Text>
            <Text style={s.zelle}>{c.size}</Text>
            {[c.w1, c.w4, c.w12].map((v, i) => (
              <Text key={i} style={[s.zelle, v != null && { backgroundColor: `rgba(0,255,204,${0.15 + (v / 100) * 0.55})`, color: C.white }]}>{pct(v)}</Text>
            ))}
          </View>
        ))}
        <Text style={s.klein}>{t('zahlen.activeHint', { n: d.minGroup })}</Text>
      </View>

      <Text style={s.abschnitt}>{t('zahlen.appTitle')}</Text>
      <View style={s.karte}>
        {offen === 0 && bereiche.length === 0 ? (
          <Text style={s.text}>{t('zahlen.noEvents', { n: d.minGroup })}</Text>
        ) : (
          <>
            <Zeile label={t('zahlen.appOpened')} wert={offen} />
            {bereiche.map(b => <Zeile key={b.detail} label={t('zahlen.area', { name: b.detail })} wert={b.count} />)}
            {schritte.map(b => <Zeile key={b.detail} label={t('zahlen.onboardingStep', { n: b.detail })} wert={b.count} />)}
            {fertig > 0 && <Zeile label={t('zahlen.onboardingDone')} wert={fertig} />}
            {abo.map(b => <Zeile key={b.detail} label={t('zahlen.paywall', { name: b.detail })} wert={b.count} />)}
            {abbruch.map(b => <Zeile key={b.detail} label={t('zahlen.purchaseCancelled', { name: b.detail })} wert={b.count} />)}
            {funktionen.map(b => <Zeile key={b.detail} label={t('zahlen.feature', { name: b.detail })} wert={b.count} />)}
          </>
        )}
        <Text style={s.klein}>{t('zahlen.eventsHint', { n: d.minGroup })}</Text>
      </View>
    </>
  );
}

function Kpi({ wert, label }: { wert: string; label: string }) {
  return (
    <View style={s.kpi} accessible accessibilityLabel={`${label}: ${wert}`}>
      <Text style={s.kpiWert}>{wert}</Text>
      <Text style={s.kpiLabel}>{label}</Text>
    </View>
  );
}

function Balken({ label, wert }: { label: string; wert: number | null }) {
  return (
    <View style={s.balkenZeile} accessible accessibilityLabel={`${label}: ${pct(wert)}`}>
      <Text style={s.balkenLabel} numberOfLines={2}>{label}</Text>
      <View style={s.balkenSpur}>
        <View style={[s.balken, { width: `${Math.max(0, Math.min(100, wert ?? 0))}%` }]} />
      </View>
      <Text style={s.balkenWert}>{pct(wert)}</Text>
    </View>
  );
}

function Zeile({ label, wert }: { label: string; wert: number }) {
  return (
    <View style={s.zeile}>
      <Text style={s.zeileLabel}>{label}</Text>
      <Text style={s.zeileWert}>{wert.toLocaleString('de-CH')}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  safe:        { flex: 1, backgroundColor: C.trackBg },
  inhalt:      { padding: 18, gap: 12, paddingBottom: 48, width: '100%', maxWidth: 760, alignSelf: 'center' },
  tabs:        { flexDirection: 'row', gap: 8 },
  tab:         { minHeight: 40, paddingHorizontal: 14, borderRadius: 20, backgroundColor: C.trackCard, borderWidth: 1, borderColor: C.trackBorder, justifyContent: 'center' },
  tabAn:       { backgroundColor: C.trackPrimary, borderColor: C.trackPrimary },
  tabTxt:      { color: C.white, fontSize: 14, fontWeight: '600' },
  tabTxtAn:    { color: '#04201b', fontWeight: '800' },
  kpis:        { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  kpi:         { flexGrow: 1, flexBasis: '45%', backgroundColor: C.trackCard, borderRadius: 16, borderWidth: 1, borderColor: C.trackBorder, padding: 12 },
  kpiWert:     { color: C.white, fontSize: 24, fontWeight: '900' },
  kpiLabel:    { color: C.trackTextSec, fontSize: 12, marginTop: 2 },
  abschnitt:   { color: C.trackTextSec, fontSize: 12, fontWeight: '700', letterSpacing: 1.2, textTransform: 'uppercase', marginTop: 8 },
  karte:       { backgroundColor: C.trackCard, borderRadius: 18, borderWidth: 1, borderColor: C.trackBorder, padding: 14, gap: 8 },
  text:        { color: C.trackTextSec, fontSize: 14, lineHeight: 20 },
  klein:       { color: C.trackTextMut, fontSize: 12, lineHeight: 17, marginTop: 4 },
  balkenZeile: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  balkenLabel: { width: 130, color: 'rgba(255,255,255,0.8)', fontSize: 13 },
  balkenSpur:  { flex: 1, height: 14, borderRadius: 5, backgroundColor: C.trackCardAlt, overflow: 'hidden' },
  balken:      { height: 14, borderRadius: 5, backgroundColor: C.trackPrimary },
  balkenWert:  { width: 46, textAlign: 'right', color: C.white, fontSize: 13, fontWeight: '700' },
  tabZeile:    { flexDirection: 'row', gap: 4 },
  zelle:       { flex: 1, textAlign: 'center', color: 'rgba(255,255,255,0.85)', fontSize: 12, paddingVertical: 5, borderRadius: 4, overflow: 'hidden' },
  zelleKopf:   { color: C.trackTextSec, fontWeight: '600' },
  zeile:       { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  zeileLabel:  { flex: 1, color: 'rgba(255,255,255,0.85)', fontSize: 14 },
  zeileWert:   { color: C.white, fontSize: 14, fontWeight: '700' },
});
