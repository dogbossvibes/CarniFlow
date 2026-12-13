import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { QueryClientProvider, useQuery } from '@tanstack/react-query';
import { Redirect, Stack, usePathname, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { C } from '@/constants/colors';
import { queryClient } from '@/lib/queryClient';
import { supabase } from '@/lib/supabase';
import { SessionProvider } from '@/lib/session-context';
import { LiveShareProvider } from '@/features/tracking-exchange/live/LiveShareProvider';
import { useSession } from '@/hooks/useSession';
import { fetchWebAccess, webGate, type WebAccess, type WebGate } from './webAccess';
import { isWebAllowed, webFallback, type WebAreas } from './webRoutes';
import { useTrainerWebT } from '@/features/trainer-hub/i18nWeb';
import { useWebT } from './webI18n';
import { installWebDialogs, WebAlertHost } from './webAlert';
import { openLink } from '@/lib/openLink';
import { useTranslation } from 'react-i18next';
import { DATA_EXPORT_NS } from '@/features/data-export/i18n';

/**
 * Hält den Browser auf den freigegebenen Bereichen (Planer, Anmeldung). Andere Seiten werden gar
 * nicht erst gezeigt, damit keine App-Funktion (Aufnahme, GPS, Wachhalten) im Browser anläuft.
 */
function WebStack({ areas }: { areas: WebAreas }) {
  const pathname = usePathname();
  if (!isWebAllowed(pathname, areas)) return <Redirect href={webFallback(pathname, areas)} />;
  return <Stack screenOptions={{ headerShown: false }} />;
}

/** Zugang des angemeldeten Kontos (Verein, Trainer Hub); der Server entscheidet, Fehler sperren. */
function useWebGate(): { gate: WebGate; areas: WebAccess; retry: () => void } {
  const { session, loading } = useSession();
  const pathname = usePathname();
  const userId = session?.user.id ?? null;
  const q = useQuery({
    queryKey: ['clubWebAccess', userId], queryFn: () => fetchWebAccess(), enabled: !!userId,
    staleTime: 60_000, refetchOnWindowFocus: true, retry: 1,
  });
  const access = !userId ? 'loading' : q.isError ? 'error' : q.data ?? 'loading';
  return {
    gate: webGate({ signedIn: !!userId, sessionLoading: loading, pathname, access }),
    areas: q.data ?? { club: false, trainer: false },
    retry: () => { void q.refetch(); },
  };
}

const signOut = async () => {
  try { await supabase.auth.signOut(); } finally { queryClient.clear(); }
};

/** Hinweis statt Planer: kein Vereinszugang (oder Prüfung fehlgeschlagen). Lädt keine Daten. */
function ClubOnly({ failed, retry }: { failed: boolean; retry: () => void }) {
  const w = useWebT();
  const tw = useTrainerWebT();
  return (
    <View style={s.center}>
      <View style={s.card}>
        <Text accessibilityRole="header" style={s.title}>{failed ? w('accessFailedTitle') : tw('trainerOnlyTitle')}</Text>
        <Text style={s.body}>{failed ? w('accessFailedBody') : tw('trainerOnlyBody')}</Text>
        {failed ? (
          <Pressable accessibilityRole="button" style={s.primary} onPress={retry}><Text style={s.primaryText}>{w('retry')}</Text></Pressable>
        ) : null}
        <Pressable accessibilityRole="button" style={s.ghost} onPress={() => { void signOut(); }} testID="web-sign-out">
          <Text style={s.ghostText}>{w('signOut')}</Text>
        </Pressable>
      </View>
    </View>
  );
}

/** Kopfzeile im Browser: Marke und Umschalter zwischen Vereins-Planer und Trainer Hub. */
function WebTopBar({ open, signedIn, areas }: { open: boolean; signedIn: boolean; areas: WebAreas }) {
  const router = useRouter();
  const pathname = usePathname();
  const w = useWebT();
  const tw = useTrainerWebT();
  const inTrainer = pathname.startsWith('/trainer');
  const { t: dx } = useTranslation(DATA_EXPORT_NS);
  return (
    <View style={s.bar} accessibilityRole="header">
      <Text style={s.brand}>ANYVO</Text>
      <Text style={s.tag}>{open && (inTrainer || !areas.club) && areas.trainer ? tw('hubTag') : w('plannerTag')}</Text>
      <View style={s.flex} />
      {open && areas.trainer ? (
        <Pressable accessibilityRole="link" accessibilityState={{ selected: inTrainer }} style={[s.link, inTrainer && s.linkOn]}
          onPress={() => router.navigate('/trainer-web' as never)} testID="web-switch-trainer">
          <Text style={[s.linkText, inTrainer && s.linkTextOn]}>{tw('switchTrainer')}</Text>
        </Pressable>
      ) : null}
      {open && areas.club ? (
        <Pressable accessibilityRole="link" accessibilityState={{ selected: !inTrainer }} style={[s.link, !inTrainer && areas.trainer && s.linkOn]}
          onPress={() => router.navigate('/groups')} testID="web-switch-club">
          <Text style={[s.linkText, !inTrainer && areas.trainer && s.linkTextOn]}>{areas.trainer ? tw('switchClub') : w('myGroups')}</Text>
        </Pressable>
      ) : null}
      {signedIn ? (
        <Pressable accessibilityRole="link" accessibilityState={{ selected: pathname === '/meine-daten' }} style={[s.link, pathname === '/meine-daten' && s.linkOn]}
          onPress={() => router.navigate('/meine-daten' as never)} testID="web-my-data">
          <Text style={[s.linkText, pathname === '/meine-daten' && s.linkTextOn]}>{dx('webLink')}</Text>
        </Pressable>
      ) : null}
      {signedIn ? (
        <Pressable accessibilityRole="button" style={s.link} onPress={() => { void signOut(); }} testID="web-top-sign-out">
          <Text style={s.linkMuted}>{w('signOut')}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/**
 * Rechtliche Links im Browser, immer sichtbar (auch angemeldet): Impressum muss nach DDG § 5 bzw.
 * UWG Art. 3 Abs. 1 lit. s ständig erreichbar sein, die Datenschutzerklärung nach DSG/DSGVO ebenso.
 */
const IMPRINT_URL = 'https://anyvo.app/impressum';
function WebLegalFooter() {
  const router = useRouter();
  const w = useWebT();
  const link = (label: string, onPress: () => void, testID: string) => (
    <Pressable accessibilityRole="link" onPress={onPress} style={s.legalLink} testID={testID}>
      <Text style={s.legalText}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={s.legal}>
      {link(w('legalPrivacy'), () => router.push('/privacy'), 'web-legal-privacy')}
      {link(w('legalTerms'), () => router.push('/terms'), 'web-legal-terms')}
      {link(w('legalImprint'), () => { void openLink(IMPRINT_URL); }, 'web-legal-imprint')}
    </View>
  );
}

function WebShell() {
  const { gate, areas, retry } = useWebGate();
  const { session } = useSession();
  return (
    <View style={s.root}>
      <StatusBar style="light" />
      <WebTopBar open={gate === 'app' && !!session} signedIn={!!session} areas={areas} />
      {gate === 'app' ? (
        // Liefert den Gruppen-Client der Gruppenseiten; gestartet wird Live-Teilen nur in der App.
        <LiveShareProvider><WebStack areas={areas} /></LiveShareProvider>
      ) : gate === 'login' ? (
        <Redirect href="/(auth)/login" />
      ) : gate === 'checking' ? (
        <View style={s.center}><ActivityIndicator size="large" color={C.trackPrimary} /></View>
      ) : (
        <ClubOnly failed={gate === 'error'} retry={retry} />
      )}
      <WebLegalFooter />
    </View>
  );
}

/**
 * Wurzel der Browser-Ansicht: ohne App-Sperre, Hintergrund-Tracking, Sync des lokalen
 * Speichers und Widgets. Daten kommen ausschliesslich vom Server, und nur mit Vereinszugang.
 */
export function WebRoot() {
  // Rückfragen (Alert.alert) und Teilen funktionieren im Browser nur mit eigenem Dialog.
  installWebDialogs();
  return (
    <QueryClientProvider client={queryClient}>
      <SessionProvider>
        <WebShell />
        <WebAlertHost />
      </SessionProvider>
    </QueryClientProvider>
  );
}
const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg }, flex: { flex: 1 },
  bar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingVertical: 6, minHeight: 56, borderBottomWidth: 1, borderBottomColor: C.border },
  brand: { color: C.trackPrimary, fontSize: 20, fontWeight: '900', letterSpacing: 2 },
  tag: { color: C.muted, fontSize: 14 },
  link: { minHeight: 40, paddingHorizontal: 12, borderRadius: 10, justifyContent: 'center' },
  linkText: { color: C.white, fontWeight: '700' },
  linkOn: { backgroundColor: C.accentDim },
  linkTextOn: { color: C.accent },
  linkMuted: { color: C.muted, fontWeight: '600' },
  legal: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 4, paddingHorizontal: 12, paddingVertical: 2, borderTopWidth: 1, borderTopColor: C.border, backgroundColor: C.bg },
  legalLink: { minHeight: 32, paddingHorizontal: 8, justifyContent: 'center' },
  legalText: { color: C.muted, fontSize: 12 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  card: { width: '100%', maxWidth: 460, backgroundColor: C.card, borderRadius: 20, borderWidth: 1, borderColor: C.border, padding: 24, gap: 12 },
  title: { fontSize: 20, color: C.white, fontWeight: '800' },
  body: { fontSize: 15, color: C.muted, lineHeight: 22 },
  primary: { minHeight: 48, backgroundColor: C.accent, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginTop: 8 },
  primaryText: { fontSize: 15, color: C.accentText, fontWeight: '800' },
  ghost: { minHeight: 48, borderRadius: 14, borderWidth: 1, borderColor: C.border, alignItems: 'center', justifyContent: 'center' },
  ghostText: { fontSize: 15, color: C.white, fontWeight: '700' },
});
