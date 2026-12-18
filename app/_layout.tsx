// Polyfills must be the very first imports so they patch globals before
// any Supabase / crypto code runs.
import 'react-native-get-random-values';       // patches crypto.getRandomValues
import 'react-native-url-polyfill/auto';        // patches URL constructor
import '@/lib/crypto-polyfill';                 // patches crypto.subtle.digest via expo-crypto
import '@/features/tracking/native/backgroundLocationTask';  // registriert den Fährten-Hintergrund-Task
import '@/features/zughund/recorder';  // registriert den eigenen Hintergrund-Task für Zughund-Läufe
import '@/features/gassi/recorder';    // registriert den eigenen Hintergrund-Task für Spaziergänge (Gassi)
import '@/features/tracking/native/searchKeepalive';         // T-209: Android-Absuche-Wachhalter (iOS: nichts)
import '../global.css';                         // NativeWind (Tailwind) — Theme/Tokens

import { useEffect } from 'react';
import { Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { QueryClientProvider } from '@tanstack/react-query';
import { SessionProvider } from '@/lib/session-context';
import { queryClient } from '@/lib/queryClient';
import { Stack, type ErrorBoundaryProps } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { C } from '@/constants/colors';
import { initMonitoring, captureError } from '@/lib/monitoring';
import { startUsageStats } from '@/lib/usageStats';
import { SyncProvider } from '@/features/sync/components/SyncProvider';
import { AppLockGate } from '@/components/AppLockGate';
import { useActiveFaehrten } from '@/features/tracking/store/activeFaehrten';
import { noteFirstLaunch } from '@/lib/reviewPrompt';
import { ActiveFaehrtenSelfHeal } from '@/features/tracking/components/ActiveFaehrtenSelfHeal';
import { AppIntentRouteHandler } from '@/features/appIntents/AppIntentRouteHandler';
import { RestingLiveActivitySync } from '@/features/tracking/components/RestingLiveActivitySync';
import { LiveShareProvider } from '@/features/tracking-exchange/live/LiveShareProvider';
import { DiagnosticsAccessSync } from '@/components/DiagnosticsAccessSync';
import { DailyWidgetSync } from '@/features/widgets/DailyWidgetSync';
import { OtaStartGate } from '@/components/OtaStartGate';
import { UndoToastHost } from '@/components/ui/UndoToast';
import { registerCareCommandsSync } from '@/features/dogs/careCommandsSync';
import { compactBackgroundLayDiagnostics } from '@/features/tracking/utils/backgroundLayDiagnostics';
import { useT } from '@/i18n';
import { WebRoot } from '@/features/web/WebRoot';

// Browser-Ansicht (Planer): ohne lokalen Speicher und Hintergrunddienste der App.
const IS_WEB = Platform.OS === 'web';

// Crash-/Error-Reporting initialisieren (no-op ohne DSN oder bei Opt-out).
void initMonitoring();

// Aktive-Fährten-Registry aus dem lokalen Speicher laden (offene Fährten pro Hund
// überleben App-Neustart). Einmalig, unabhängig vom Login — rein lokal, kein Netz.
// Die Selbstheilung aus Pending-Puffern läuft NICHT hier, sondern erst mit bekannter
// Session + Hunden (ActiveFaehrtenSelfHeal im SessionProvider).
if (!IS_WEB) void useActiveFaehrten.getState().hydrate();

// Nutzungsstatistik: «App geöffnet» höchstens 1× pro Tag, Senden beim Wechsel in den
// Hintergrund. Ohne Einwilligung passiert nichts (lib/usageStats.ts).
if (!IS_WEB) startUsageStats();

// Ersten App-Start merken (Bewertungsabfrage frühestens 7 Tage danach). Rein lokal.
if (!IS_WEB) void noteFirstLaunch();

// Kommando-Kopie im Betreuungs-Steckbrief nach lokalen Änderungen nachführen.
if (!IS_WEB) registerCareCommandsSync();

// Akku/Speicher: ältere Fährten-Diagnosen (früher ein Eintrag je GPS-Ereignis) einmal je
// App-Start zusammenfassen, verzögert, damit der Start nicht leidet. Rein lokal; die
// laufende Aufnahme wird nie angefasst, Fährtendaten auch nicht.
if (!IS_WEB) setTimeout(() => { void compactBackgroundLayDiagnostics().catch(() => {}); }, 30_000);

// Globaler Fehler-Fallback: fängt Render-Fehler im gesamten Baum ab,
// meldet sie und bietet einen Neustart-Button (statt Blank-Crash).
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  const { t } = useT();
  useEffect(() => { captureError(error); }, [error]);
  return (
    <View style={eb.wrap}>
      <View style={eb.icon}><Ionicons name="alert-circle-outline" size={40} color={C.accent} /></View>
      <Text style={eb.title}>{t('common.appErrorTitle')}</Text>
      <Text style={eb.text}>{t('common.appErrorBody')}</Text>
      <TouchableOpacity style={eb.btn} onPress={retry} activeOpacity={0.85}>
        <Text style={eb.btnText}>{t('connect.retry')}</Text>
      </TouchableOpacity>
    </View>
  );
}

const eb = StyleSheet.create({
  wrap:    { flex: 1, backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 8 },
  icon:    { width: 80, height: 80, borderRadius: 24, backgroundColor: C.accentDim, alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  title:   { fontSize: 20, color: C.white, fontWeight: '800' },
  text:    { fontSize: 14, color: C.muted, textAlign: 'center', lineHeight: 20, marginBottom: 16 },
  btn:     { backgroundColor: C.accent, borderRadius: 14, paddingHorizontal: 24, paddingVertical: 13 },
  btnText: { fontSize: 15, color: C.accentText, fontWeight: '800' },
});

export default function RootLayout() {
  return IS_WEB ? <WebRoot /> : <NativeRoot />;
}

function NativeRoot() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
    {/* Kaltstart: neue OTA sofort statt erst beim nächsten Start (nie während einer Aufnahme). */}
    <OtaStartGate>
    <QueryClientProvider client={queryClient}>
    <SessionProvider>
      <DiagnosticsAccessSync />
      <DailyWidgetSync />
      <StatusBar style="light" />
      <SyncProvider />
      <ActiveFaehrtenSelfHeal />
      <AppIntentRouteHandler />
      <RestingLiveActivitySync />
      <LiveShareProvider>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="index" />
        <Stack.Screen name="(auth)" />
        <Stack.Screen name="(tabs)" />
        {/* Einführung beim ersten Start — Einstieg nur über das Gate im Tab-Layout. */}
        <Stack.Screen name="onboarding" options={{ gestureEnabled: false }} />
        <Stack.Screen name="auth/callback" />
        <Stack.Screen name="auth/recovery" />
        <Stack.Screen name="dog/[id]" />
        {/* Trainer-Hub: Fullscreen-Modal über dem aktuellen Screen (kein Tab).
            Zugang nur mit Trainer-Capability (Gate + Redirect im Screen selbst). */}
        <Stack.Screen name="trainer-hub" options={{ presentation: 'fullScreenModal', headerShown: false }} />
        <Stack.Screen name="anyvo-connect" options={{ headerShown: false }} />
        <Stack.Screen name="club-hub" options={{ headerShown: false }} />
        <Stack.Screen name="club-guide" options={{ headerShown: false }} />
        <Stack.Screen name="care-guide" options={{ headerShown: false }} />
        <Stack.Screen name="trainer-guide" options={{ headerShown: false }} />
        <Stack.Screen name="beitreten" options={{ headerShown: false }} />
        <Stack.Screen name="membership" options={{ headerShown: false }} />
        <Stack.Screen name="modal"    options={{ presentation: 'modal' }} />
        <Stack.Screen name="add-dog"  options={{ presentation: 'modal' }} />
        <Stack.Screen name="edit-dog"      options={{ presentation: 'modal' }} />
        <Stack.Screen name="training/[id]" />
        <Stack.Screen name="track/index" />
        <Stack.Screen name="track/historie" />
        <Stack.Screen name="analyse/smart-search" />
        <Stack.Screen name="analyse/insights" />
        <Stack.Screen name="analyse/coach" />
        <Stack.Screen name="wissen/index" />
        <Stack.Screen name="wissen/[id]" />
        <Stack.Screen name="wissen/quiz" />
        <Stack.Screen name="track/[id]" />
        <Stack.Screen name="track/legen"  options={{ presentation: 'fullScreenModal', gestureEnabled: false }} />
        {/* Mantrailing (Spec 02): wie die Fährte ohne Wischgeste, damit eine laufende Aufnahme nicht versehentlich verlassen wird. */}
        <Stack.Screen name="mantrail/legen" options={{ presentation: 'fullScreenModal', gestureEnabled: false }} />
        <Stack.Screen name="mantrail/run"   options={{ presentation: 'fullScreenModal', gestureEnabled: false }} />
        <Stack.Screen name="mantrail/index" />
        <Stack.Screen name="mantrail/[id]" />
        {/* Zughundesport: Lauf ohne Wischgeste, damit eine laufende Aufnahme nicht versehentlich verlassen wird. */}
        <Stack.Screen name="zughund/run"   options={{ presentation: 'fullScreenModal', gestureEnabled: false }} />
        <Stack.Screen name="zughund/index" />
        <Stack.Screen name="zughund/[id]" />
        <Stack.Screen name="zughund/share/[id]" />
        <Stack.Screen name="gassi/run"     options={{ presentation: 'fullScreenModal', gestureEnabled: false }} />
        <Stack.Screen name="gassi/index" />
        <Stack.Screen name="gassi/goal/[dogId]" />
        <Stack.Screen name="gassi/add" />
        <Stack.Screen name="agility/index" />
        <Stack.Screen name="agility/run" options={{ gestureEnabled: false }} />
        <Stack.Screen name="agility/progress" />
        <Stack.Screen name="agility/[id]" />
        <Stack.Screen name="ring/index" />
        <Stack.Screen name="ring/score" />
        <Stack.Screen name="ring/progress" />
        <Stack.Screen name="sync" />
        <Stack.Screen name="erfolge" />
        {/* ANYVO CONNECT — Stack-Routen. Die Route-Dateien laden ihren Screen nur
            bei aktivem Feature-Flag (sonst Redirect); reine Registrierung ist
            boot-neutral und verursacht keine CONNECT-Abfrage. */}
        <Stack.Screen name="connect/onboarding" />
        <Stack.Screen name="connect/profil" />
        <Stack.Screen name="connect/profil-bearbeiten" options={{ presentation: 'modal' }} />
        <Stack.Screen name="connect/datenschutz" />
        <Stack.Screen name="connect/hunde" />
        <Stack.Screen name="connect/vorschau" />
        <Stack.Screen name="dev/offline-debug" />
      </Stack>
      </LiveShareProvider>
      {/* Gemeinsamer «Erledigt · Rückgängig»-Hinweis (unter der App-Sperre). */}
      <UndoToastHost />
      <AppLockGate />
    </SessionProvider>
    </QueryClientProvider>
    </OtaStartGate>
    </GestureHandlerRootView>
  );
}
