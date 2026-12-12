import { useCallback, useEffect, useState } from 'react';
import { getUsageConsent, onUsageConsentChange, setUsageConsent, type UsageConsent } from '@/lib/usageStats';

// Einwilligung «Nutzungsstatistik teilen»: null = noch nicht gefragt, sonst Ja/Nein.
export function useUsageStats() {
  const [consent, setConsent] = useState<UsageConsent>(null);
  const [loaded, setLoaded]   = useState(false);

  useEffect(() => {
    let active = true;
    getUsageConsent().then(v => { if (active) { setConsent(v); setLoaded(true); } });
    const off = onUsageConsentChange(v => { if (active) setConsent(v); });
    return () => { active = false; off(); };
  }, []);

  const answer = useCallback(async (yes: boolean) => {
    setConsent(yes ? 'yes' : 'no');   // optimistisch
    await setUsageConsent(yes);
  }, []);

  return { consent, enabled: consent === 'yes', loaded, answer };
}
