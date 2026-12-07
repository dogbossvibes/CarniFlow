import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Platform } from 'react-native';
import { usePreventRemove } from 'expo-router';
import { useT } from '@/i18n';

/**
 * Fragt nach, bevor ungespeicherte Eingaben verloren gehen: Zurück/Wegnavigieren in App und
 * Browser, im Browser zusätzlich Tab schliessen oder Neu laden. Bleiben ist die sichere Wahl.
 * `body` ersetzt bei Bedarf den allgemeinen Hinweistext. Nach erfolgreichem Speichern vor dem
 * Wegnavigieren `release()` aufrufen: dann geht die Navigation ohne Rückfrage durch.
 */
export function useLeaveGuard(dirty: boolean, body?: string): { release: () => void } {
  const { t } = useT();
  const [allowLeave, setAllowLeave] = useState(false);
  const released = useRef(false);
  usePreventRemove(dirty && !allowLeave, ({ repeat }) => {
    if (released.current) { repeat(); return; }
    Alert.alert(t('common.leaveTitle'), body ?? t('common.leaveBody'), [
      { text: t('common.leaveStay'), style: 'cancel' },
      { text: t('common.leaveDiscard'), style: 'destructive', onPress: () => { setAllowLeave(true); repeat(); } },
    ]);
  });
  useEffect(() => {
    if (Platform.OS !== 'web' || !dirty || typeof window === 'undefined') return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  const release = useCallback(() => { released.current = true; }, []);
  return { release };
}
