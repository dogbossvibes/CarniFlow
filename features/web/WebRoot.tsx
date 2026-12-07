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
import { fetchWebAccess, webGate, type WebGate } from './webAccess';
import { isWebAllowed, webFallback } from './webRoutes';
import { useWebT } from './webI18n';
import { installWebDialogs, WebAlertHost } from './webAlert';

/**
 * Hält den Browser auf den freigegebenen Bereichen (Planer, Anmeldung). Andere Seiten werden gar
 * nicht erst gezeigt, damit keine App-Funktion (Aufnahme, GPS, Wachhalten) im Browser anläuft.
 */
function WebStack() {
  const pathname = usePathname();
  if (!isWebAllowed(pathname)) return <Redirect href={webFallback(pathname)} />;
  return <Stack screenOptions={{ headerShown: false }} />;
}

/** Vereinszugang des angemeldeten Kontos; der Server entscheidet, Fehler sperren. */
function useWebGate(): { gate: WebGate; retry: () => void } {
  const { session, loading } = useSession();
  const pathname = usePathname();
  const userId = session?.user.id ?? null;
  const q = useQuery({
    queryKey: ['clubWebAccess', userId], queryFn: () => fetchWebAccess(), enabled: !!userId,
    staleTime: 60_000, refetchOnWindowFocus: true, retry: 1,
  });
  const access = !userId ? 'loading' : q.isError ? 'error' : q.data ?? 'loading';
  return { gate: webGate({ signedIn: !!userId, sessionLoading: loading, pathname, access }), retry: () => { void q.refetch(); } };
}

const signOut = async () => {
  try { await supabase.auth.signOut(); } finally { queryClient.clear(); }
};

/** Hinweis statt Planer: kein Vereinszugang (oder Prüfung fehlgeschlagen). Lädt keine Daten. */
function ClubOnly({ failed, retry }: { failed: boolean; retry: () => void }) {
  const w = useWebT();
  return (
    <View style={s.center}>
      <View style={s.card}>
        <Text accessibilityRole="header" style={s.title}>{w(failed ? 'accessFailedTitle' : 'clubOnlyTitle')}</Text>
        <Text style={s.body}>{w(failed ? 'accessFailedBody' : 'clubOnlyBody')}</Text>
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

/** Kopfzeile im Browser: Marke und, mit Vereinszugang, Weg zu den Gruppen. */
function WebTopBar({ open }: { open: boolean }) {
  const router = useRouter();
  const w = useWebT();
  return (
    <View style={s.bar} accessibilityRole="header">
      <Text style={s.brand}>ANYVO</Text>
      <Text style={s.tag}>{w('plannerTag')}</Text>
      <View style={s.flex} />
      {open ? (
        <Pressable accessibilityRole="link" style={s.link} onPress={() => router.navigate('/groups')}>
          <Text style={s.linkText}>{w('myGroups')}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function WebShell() {
  const { gate, retry } = useWebGate();
  const { session } = useSession();
  return (
    <View style={s.root}>
      <StatusBar style="light" />
      <WebTopBar open={gate === 'app' && !!session} />
      {gate === 'app' ? (
        // Liefert den Gruppen-Client der Gruppenseiten; gestartet wird Live-Teilen nur in der App.
        <LiveShareProvider><WebStack /></LiveShareProvider>
      ) : gate === 'login' ? (
        <Redirect href="/(auth)/login" />
      ) : gate === 'checking' ? (
        <View style={s.center}><ActivityIndicator size="large" color={C.trackPrimary} /></View>
      ) : (
        <ClubOnly failed={gate === 'error'} retry={retry} />
      )}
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
  bar: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, minHeight: 56, borderBottomWidth: 1, borderBottomColor: C.border },
  brand: { color: C.trackPrimary, fontSize: 20, fontWeight: '900', letterSpacing: 2 },
  tag: { color: C.muted, fontSize: 14 },
  link: { minHeight: 40, paddingHorizontal: 12, borderRadius: 10, justifyContent: 'center' },
  linkText: { color: C.white, fontWeight: '700' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  card: { width: '100%', maxWidth: 460, backgroundColor: C.card, borderRadius: 20, borderWidth: 1, borderColor: C.border, padding: 24, gap: 12 },
  title: { fontSize: 20, color: C.white, fontWeight: '800' },
  body: { fontSize: 15, color: C.muted, lineHeight: 22 },
  primary: { minHeight: 48, backgroundColor: C.accent, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginTop: 8 },
  primaryText: { fontSize: 15, color: C.accentText, fontWeight: '800' },
  ghost: { minHeight: 48, borderRadius: 14, borderWidth: 1, borderColor: C.border, alignItems: 'center', justifyContent: 'center' },
  ghostText: { fontSize: 15, color: C.white, fontWeight: '700' },
});
