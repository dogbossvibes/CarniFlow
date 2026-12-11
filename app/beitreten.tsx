import { useEffect } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useLinkingURL } from 'expo-linking';
import { useRouter } from 'expo-router';
import { C } from '@/constants/colors';
import { inviteRoute } from '@/lib/inviteRoute';

/**
 * Ziel für https://anyvo.app/beitreten#… , sobald ein nativer Build Universal Links (iOS)
 * bzw. App Links (Android) für anyvo.app/beitreten kennt (Anleitung docs/specs/universal-links-beitreten.md).
 * Heute öffnet dieser Link die Webseite; die Route ist nur vorbereitet und schadet nicht.
 * Der Code steht im Fragment, darum liest sie die volle URL statt der Router-Parameter.
 */
export default function InviteLinkScreen() {
  const router = useRouter();
  const url = useLinkingURL();
  useEffect(() => {
    router.replace(inviteRoute(url) as never);
  }, [url, router]);
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: C.bg }}>
      <ActivityIndicator color={C.accent} />
    </View>
  );
}
