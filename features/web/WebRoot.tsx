import { StyleSheet, View } from 'react-native';
import { QueryClientProvider } from '@tanstack/react-query';
import { Redirect, Stack, usePathname } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { C } from '@/constants/colors';
import { queryClient } from '@/lib/queryClient';
import { SessionProvider } from '@/lib/session-context';
import { LiveShareProvider } from '@/features/tracking-exchange/live/LiveShareProvider';
import { isWebAllowed, webFallback } from './webRoutes';

/**
 * Hält den Browser auf den freigegebenen Bereichen (Planer, Anmeldung). Andere Seiten werden gar
 * nicht erst gezeigt, damit keine App-Funktion (Aufnahme, GPS, Wachhalten) im Browser anläuft.
 */
function WebStack() {
  const pathname = usePathname();
  if (!isWebAllowed(pathname)) return <Redirect href={webFallback(pathname)} />;
  return <Stack screenOptions={{ headerShown: false }} />;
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
          {/* Liefert den Gruppen-Client der Gruppenseiten; gestartet wird Live-Teilen nur in der App. */}
          <LiveShareProvider><WebStack /></LiveShareProvider>
        </View>
      </SessionProvider>
    </QueryClientProvider>
  );
}
const s = StyleSheet.create({ root: { flex: 1, backgroundColor: C.bg } });
