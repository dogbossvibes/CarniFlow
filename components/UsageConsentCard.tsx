import { Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useRouter } from 'expo-router';
import { C } from '@/constants/colors';
import { useT } from '@/i18n';
import { AnyvoButton } from '@/components/ui/AnyvoButton';
import { useUsageStats } from '@/hooks/useUsageStats';
import type { UsageConsent } from '@/lib/usageStats';

// Einmalige Frage «Nutzungsstatistik teilen?» (Mockup nutzungsmessung/mockup.png, 12.12.2026).
//  - onboarding: Schritt 3 der Einführung; nach der Antwort bleibt eine kurze Bestätigung stehen.
//  - home: für bisherige Nutzer:innen oben auf «Start», bis sie einmal geantwortet haben.
// Ändern lässt sich die Antwort jederzeit im Profil.
export function UsageConsentCard({ variant }: { variant: 'onboarding' | 'home' }) {
  const { consent, loaded, answer } = useUsageStats();
  if (Platform.OS === 'web' || !loaded) return null;
  if (variant === 'home' && consent !== null) return null;
  return <UsageConsentCardView variant={variant} consent={consent} onAnswer={yes => { void answer(yes); }} />;
}

/** Nur die Darstellung (ohne Speicher), damit sie sich auch einzeln prüfen lässt. */
export function UsageConsentCardView({ variant, consent, onAnswer }: {
  variant: 'onboarding' | 'home';
  consent: UsageConsent;
  onAnswer: (yes: boolean) => void;
}) {
  const { t } = useT();
  const router = useRouter();
  const home = variant === 'home';
  return (
    <View style={[s.karte, home && s.karteHome]} testID={`usage-consent-${variant}`}>
      <Text style={s.titel} accessibilityRole="header">{t('usageStats.askTitle')}</Text>
      {consent === null ? (
        <>
          <Text style={s.text}>{t('usageStats.askBody')}</Text>
          <View style={s.zeile}>
            <AnyvoButton label={t('usageStats.yes')} onPress={() => onAnswer(true)} style={s.flex} />
            <AnyvoButton label={t('usageStats.no')} onPress={() => onAnswer(false)} variant="secondary" style={s.flex} />
          </View>
          {home ? (
            <Text style={s.klein}>{t('usageStats.onceHint')}</Text>
          ) : (
            <TouchableOpacity accessibilityRole="link" onPress={() => router.push('/privacy' as never)} hitSlop={8}>
              <Text style={s.link}>{t('usageStats.privacyLink')}</Text>
            </TouchableOpacity>
          )}
        </>
      ) : (
        <Text style={s.text}>{t(consent === 'yes' ? 'usageStats.thanks' : 'usageStats.declined')}</Text>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  karte:     { backgroundColor: C.trackCard, borderRadius: 20, borderWidth: 1, borderColor: C.trackBorder, padding: 16, gap: 10 },
  karteHome: { marginHorizontal: 18, marginBottom: 12 },
  titel:     { fontSize: 16, color: C.white, fontWeight: '700' },
  text:      { fontSize: 14, color: C.trackTextSec, lineHeight: 20 },
  klein:     { fontSize: 13, color: C.trackTextSec },
  link:      { fontSize: 13, color: C.trackPrimary, fontWeight: '600' },
  zeile:     { flexDirection: 'row', alignItems: 'center', gap: 10 },
  flex:      { flex: 1 },
});
