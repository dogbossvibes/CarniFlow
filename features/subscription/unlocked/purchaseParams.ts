import { activePeriodOfProduct, type SubscriptionPlan } from '@/features/subscription/plans';
import type { PurchasePackage } from '@/lib/purchases';

/** Rein, testbar: Routen-Parameter der Seite «Was du jetzt tun kannst» nach einem Active-/Trainer-Kauf. */
export function unlockedParamsForPurchase(
  plan: SubscriptionPlan,
  bought: { productId: string | null; expiration?: string | null },
  packages: Pick<PurchasePackage, 'productId' | 'priceString'>[],
): Record<string, string> {
  const params: Record<string, string> = { kind: plan === 'trainer' ? 'trainer' : 'active' };
  if (plan === 'trainer') params.period = 'monthly';
  else if (bought.productId) params.period = activePeriodOfProduct(bought.productId) ?? 'monthly';
  const price = bought.productId ? packages.find(p => p.productId === bought.productId)?.priceString : null;
  if (price) params.price = price;
  const until = bought.expiration ? Date.parse(bought.expiration) : NaN;
  if (Number.isFinite(until) && until > Date.now()) params.until = String(until);
  return params;
}
