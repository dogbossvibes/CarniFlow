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
  // quiet: Rückkehr-Nachfragen sind vorbei; eine späte Meldung des Stores wird weiterhin geprüft.
  const armed = useRef<{ uid: string; before: Store; checks: number; quiet: boolean } | null>(null);
  const busy = useRef(false);
  // Kommt während einer laufenden Nachfrage ein neuer Anlass, wird er danach nachgeholt (nicht verworfen).
  const queued = useRef<'return' | 'event' | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handlers = useRef({ onConfirmed, onPending });
  useEffect(() => { handlers.current = { onConfirmed, onPending }; });

  const disarm = useCallback(() => {
    armed.current = null;
    queued.current = null;
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
  }, []);

  // 'return' = App wieder vorne, 'last' = letzte Nachfrage danach, 'event' = Store meldet etwas.
  const check = useCallback(async function run(mode: 'return' | 'last' | 'event'): Promise<void> {
    const job = armed.current;
    if (!job) return;
    if (mode === 'return' && job.quiet) return;
    if (busy.current) {
      if (mode !== 'last' && queued.current !== 'return') queued.current = mode;
      return;
    }
    if (job.checks >= REDEEM_MAX_CHECKS) { disarm(); return; }
    job.checks += 1;
    busy.current = true;
    try {
      const now = await getCurrentStoreSubscription(job.uid);
      if (armed.current !== job || !isPurchaseAccountCurrent(job.uid)) return;
      // Nur ein anderer Plan zählt als eingelöst. Ein neues Ablaufdatum allein ist meist eine normale
      // Verlängerung (in TestFlight alle paar Minuten) und darf nach «Abbrechen» keine Erfolgsmeldung geben.
      const changed = now.ok && !!now.plan && now.plan !== job.before?.plan;
      if (!changed) {
        // Zurück in der App ohne neuen Stand: noch einmal kurz warten, danach nur noch auf den Store hören.
        if (mode === 'return') {
          if (timer.current) clearTimeout(timer.current);
          timer.current = setTimeout(() => { timer.current = null; void run('last'); }, REDEEM_RETRY_MS);
        } else if (mode === 'last') job.quiet = true;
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
    } finally {
      busy.current = false;
      const next = queued.current;
      queued.current = null;
      if (next && armed.current) void run(next);
    }
  }, [disarm]);

  useEffect(() => {
    const app = AppState.addEventListener('change', state => { if (state === 'active') void check('return'); });
    const off = onStoreSubscriptionUpdate(() => { void check('event'); });
    return () => { app.remove(); off(); disarm(); };
  }, [uid, check, disarm]);

  /** Direkt vor dem Öffnen des Einlöse-Fensters aufrufen; `before` = bisheriger Store-Stand. */
  const arm = useCallback((userId: string, before: Store) => {
    disarm();
    armed.current = { uid: userId, before, checks: 0, quiet: false };
  }, [disarm]);

  return { arm, disarm };
}
