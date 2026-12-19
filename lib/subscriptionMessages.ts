import type { TranslationKey } from '@/i18n';
import type { EntitlementResult } from '@/lib/purchases';

/** Meldung, wenn das Abo im Store vorhanden ist, die Freischaltung aber nicht bestätigt wurde. */
export function activationErrorKey(activation: { error: string | null; pending?: boolean }): TranslationKey {
  if (activation.pending) return 'premium.syncPending';
  if (activation.error === 'SUBSCRIPTION_ACCOUNT_CHANGED') return 'premium.accountChanged';
  return 'premium.activationUnconfirmed';
}

/** Titel und Text, wenn «Käufe wiederherstellen» schon beim Store scheitert. */
export function restoreErrorKeys(res: Pick<EntitlementResult, 'error' | 'reason'>): [title: TranslationKey, body: TranslationKey] {
  if (res.error?.startsWith('IAP_ACCOUNT_')) return ['common.notice', 'premium.accountChanged'];
  if (res.reason === 'offline') return ['premium.offlineTitle', 'premium.storeOfflineBody'];
  return ['premium.restoreFailedTitle', 'premium.restoreFailedBody'];
}
