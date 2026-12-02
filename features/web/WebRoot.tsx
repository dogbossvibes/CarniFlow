import { Pressable, StyleSheet, Text, View } from 'react-native';
import { QueryClientProvider } from '@tanstack/react-query';
import { Redirect, Stack, usePathname, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { C } from '@/constants/colors';
import { queryClient } from '@/lib/queryClient';
import { SessionProvider } from '@/lib/session-context';
import { LiveShareProvider } from '@/features/tracking-exchange/live/LiveShareProvider';
import { useSession } from '@/hooks/useSession';
import { isWebAllowed, webFallback } from './webRoutes';
import { useWebT } from './webI18n';

/**
 * Hält den Browser auf den freigegebenen Bereichen (Planer, Anmeldung). Andere Seiten werden gar
 * nicht erst gezeigt, damit keine App-Funktion (Aufnahme, GPS, Wachhalten) im Browser anläuft.
 */
function WebStack() {
  const pathname = usePathname();
  if (!isWebAllowed(pathname)) return <Redirect href={webFallback(pathname)} />;
  return <Stack screenOptions={{ headerShown: false }} />;
}

/** Kopfzeile im Browser: Marke und Weg zurück zu den Gruppen. */
function WebTopBar() {
  const { session } = useSession();
  const router = useRouter();
  const w = useWebT();
  return (
    <View style={s.bar} accessibilityRole="header">
      <Text style={s.brand}>ANYVO</Text>
      <Text style={s.tag}>{w('plannerTag')}</Text>
      <View style={s.flex} />
      {session ? (
        <Pressable accessibilityRole="link" style={s.link} onPress={() => router.navigate('/groups')}>
          <Text style={s.linkText}>{w('myGroups')}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/**
 * Wurzel der Browser-Ansicht: ohne App-Sperre, Hintergrund-Tracking, Sync des lokalen
 * Speichers und Widgets. Daten kommen ausschliesslich vom Server.
 */
export function WebRoot() {
  return (
    <QueryClientProvider client={queryClient}>
      <SessionProvider>
        <View style={s.root}>
          <StatusBar style="light" />
          <WebTopBar />
          {/* Liefert den Gruppen-Client der Gruppenseiten; gestartet wird Live-Teilen nur in der App. */}
          <LiveShareProvider><WebStack /></LiveShareProvider>
        </View>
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
});
