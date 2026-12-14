import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AnyvoButton } from '@/components/ui/AnyvoButton';
import { AnyvoCard } from '@/components/ui/AnyvoCard';
import { useT, type TranslationKey } from '@/i18n';
import { C } from '@/constants/colors';
import { ContactScreenHeader } from '@/features/contacts/ContactScreenHeader';
import { contactStyles as cs } from '@/features/contacts/contactStyles';
import { useGroupServices } from './groupHub';
import { submitHandover, type HandoverResult } from './groupTrackLocal';
import { useTranslation } from 'react-i18next';
import { localTrackNeedsHomeZoneWarning } from '@/features/home-zone/confirm';
import { HOME_ZONE_NS } from '@/features/home-zone/i18n';
import { STACK_SCREEN_EDGES } from '@/lib/safeAreaEdges';

type Phase = 'sending' | HandoverResult | 'failed' | 'zone';
const TEXT: Record<Exclude<Phase, 'zone'>, TranslationKey> = {
  sending: 'groups.handoverSending', sent: 'groups.handoverSent', queued: 'groups.handoverQueued',
  dropped: 'groups.handoverDropped', failed: 'groups.handoverFailed',
};
// Eigene Fährte (Issue #150): keine Übergabe, nur die Fläche wird im Gruppentraining eingetragen.
const TEXT_OWN: Record<Exclude<Phase, 'zone'>, TranslationKey> = {
  sending: 'groups.ownSending', sent: 'groups.ownSent', queued: 'groups.ownQueued',
  dropped: 'groups.ownDropped', failed: 'groups.ownFailed',
};

/** Nach dem Stoppen im Recorder: gelegte Fährte an die Hundeführerin übergeben; eigene Fährte nur eintragen. */
export default function GroupHandoverScreen() {
  const params = useLocalSearchParams<{ trackId: string; localId: string; groupId: string; sessionId: string; own?: string }>();
  const own = params.own === '1';
  const router = useRouter();
  const { t } = useT();
  const { t: z } = useTranslation(HOME_ZONE_NS);
  const services = useGroupServices();
  const [phase, setPhase] = useState<Phase>('sending');
  const alive = useRef(true);
  const confirmed = useRef(false);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const valid = [params.trackId, params.localId, params.groupId, params.sessionId].every(v => typeof v === 'string' && v.length > 0);

  const toTraining = useCallback(() => {
    router.replace({ pathname: '/groups/session/[id]', params: { id: params.sessionId, groupId: params.groupId } } as never);
  }, [params.groupId, params.sessionId, router]);

  const send = useCallback(async (zoneConfirmed = false) => {
    const tracks = services.tracks, userId = services.userId;
    if (!tracks || !userId || !valid) { setPhase('failed'); return; }
    setPhase('sending');
    try {
      // Heimzone (Issue #115): die Übergabe enthält die ganze Fährte, deshalb vorher fragen.
      if (zoneConfirmed) confirmed.current = true;
      if (!confirmed.current && await localTrackNeedsHomeZoneWarning(params.localId)) { if (alive.current) setPhase('zone'); return; }
      if (!alive.current) return;
      const result = await submitHandover(tracks, userId, {
        trackId: params.trackId, localId: params.localId, groupId: params.groupId, sessionId: params.sessionId, createdAtMs: Date.now(), ...(own ? { own: true } : {}),
      });
      if (!alive.current) return;
      setPhase(result);
      if (result === 'sent') toTraining();
    } catch {
      if (alive.current) setPhase('failed');
    }
  }, [own, params.groupId, params.localId, params.sessionId, params.trackId, services, toTraining, valid]);

  // Eigene Fährte nicht eintragen: die Anmeldung im Gruppentraining zurückziehen (sonst bliebe sie auf
  // «wird gelegt»). Die lokal gelegte Fährte bleibt unverändert die eigene, normale Fährte.
  const skip = useCallback(() => {
    if (own) void services.tracks?.cancel(params.trackId).catch(() => null);
    toTraining();
  }, [own, params.trackId, services.tracks, toTraining]);

  const started = useRef(false);
  useEffect(() => {
    if (started.current || !services.tracks) return;
    started.current = true;
    void send();
  }, [send, services.tracks]);

  return (
    <View style={cs.root}>
      <SafeAreaView edges={STACK_SCREEN_EDGES} style={cs.flex}>
        <ContactScreenHeader title={t(own ? 'groups.ownTrackTitle' : 'groups.layForTitle')} />
        <View style={cs.scroll}>
          <AnyvoCard>
            {phase === 'sending' ? <ActivityIndicator color={C.trackPrimary} style={{ marginBottom: 10 }} /> : null}
            <Text style={[cs.body, phase === 'sent' && { color: C.trackPrimary }]} accessibilityRole="alert" accessibilityLiveRegion="polite">{phase === 'zone' ? `${z('fullTitle')}. ${z(own ? 'ownGroupBody' : 'handoverBody')}` : t((own ? TEXT_OWN : TEXT)[phase])}</Text>
            {phase === 'zone' ? (
              <View style={cs.actions}>
                <AnyvoButton style={cs.flex} label={z(own ? 'ownGroupSkip' : 'handoverSkip')} onPress={skip} />
                <AnyvoButton style={cs.flex} label={z(own ? 'ownGroupConfirm' : 'handoverConfirm')} variant="secondary" onPress={() => { void send(true); }} />
              </View>
            ) : phase !== 'sending' && phase !== 'sent' ? (
              <View style={cs.actions}>
                {phase === 'queued' || phase === 'failed'
                  ? <AnyvoButton style={cs.flex} label={t('groups.retry')} variant="secondary" onPress={() => { void send(); }} /> : null}
                <AnyvoButton style={cs.flex} label={t('groups.toTraining')} onPress={toTraining} />
              </View>
            ) : null}
          </AnyvoCard>
        </View>
      </SafeAreaView>
    </View>
  );
}
