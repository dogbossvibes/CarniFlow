import { useCallback, useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import {
  getCurrentStoreSubscription, isPurchaseAccountCurrent, onStoreSubscriptionUpdate, type EntitlementResult,
} from '@/lib/purchases';
import { activatePlan } from '@/services/subscriptionService';
import type { SubscriptionPlan } from '@/features/subscription/plans';

/** Höchstens so viele Nachfragen je geöffnetem Einlöse-Fenster. */
export const REDEEM_MAX_CHECKS = 6;
/** Der Store braucht nach dem Einlösen oft einen Moment: so spät wird nochmals gefragt. */
export const REDEEM_RETRY_MS = 3000;

type Store = Pick<EntitlementResult, 'plan' | 'expiration'> | null;

/**
 * iPhone: Apples Einlöse-Fenster meldet nicht, ob ein Code eingelöst wurde. Nach dem Öffnen
 * (`arm`) fragt die Abo-Seite darum beim Store nach, sobald er eine Änderung meldet oder die
 * App wieder vorne ist. Erst bei einem neuen Stand wird das Abo wie beim Wiederherstellen vom
 * Server bestätigt (activatePlan); hier wird nie etwas freigeschaltet. Abgebrochen oder nichts
 * Neues: kein Hinweis.
 */
export function useRedeemCodeSync({ uid, onConfirmed, onPending }: {
  uid: string | undefined;
  onConfirmed: (plan: SubscriptionPlan) => void;
  onPending: () => void;
}) {
  const armed = useRef<{ uid: string; before: Store; checks: number } | null>(null);
  const busy = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handlers = useRef({ onConfirmed, onPending });
  useEffect(() => { handlers.current = { onConfirmed, onPending }; });

  const disarm = useCallback(() => {
    armed.current = null;
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
  }, []);

  const check = useCallback(async function run(retry: boolean): Promise<void> {
    const job = armed.current;
    if (!job || busy.current) return;
    if (job.checks >= REDEEM_MAX_CHECKS) { disarm(); return; }
    job.checks += 1;
    busy.current = true;
    try {
      const now = await getCurrentStoreSubscription(job.uid);
      if (armed.current !== job || !isPurchaseAccountCurrent(job.uid)) return;
      const changed = now.ok && !!now.plan && (now.plan !== job.before?.plan || now.expiration !== job.before?.expiration);
      if (!changed) {
        if (retry) timer.current = setTimeout(() => { timer.current = null; void run(false); }, REDEEM_RETRY_MS);
        return;
      }
      const plan = now.plan as SubscriptionPlan;
      disarm();
      const res = await activatePlan({ userId: job.uid, plan, periodEndsAt: now.expiration });
      if (!isPurchaseAccountCurrent(job.uid)) return;
      if (!res.error) handlers.current.onConfirmed(res.plan ?? plan);
      else if (res.pending) handlers.current.onPending();
    } catch {
      // Ohne Netz o. ä.: still bleiben; beim nächsten Zurückkehren wird nochmals gefragt.
    } finally { busy.current = false; }
  }, [disarm]);

  useEffect(() => {
    const app = AppState.addEventListener('change', state => { if (state === 'active') void check(true); });
    const off = onStoreSubscriptionUpdate(() => { void check(false); });
    return () => { app.remove(); off(); disarm(); };
  }, [uid, check, disarm]);

  /** Direkt vor dem Öffnen des Einlöse-Fensters aufrufen; `before` = bisheriger Store-Stand. */
  const arm = useCallback((userId: string, before: Store) => {
    disarm();
    armed.current = { uid: userId, before, checks: 0 };
  }, [disarm]);

  return { arm, disarm };
}
