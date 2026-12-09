import { Platform, Linking } from 'react-native';
import { useEffect, useState } from 'react';
import { getClubPackages, getManagementURL, type ClubPackage } from '@/lib/purchases';

// Vereins-Abo (Spec 6, B3): Hilfen rund um den Store, ohne Freischaltung (die macht der Server).

/** «Abo verwalten»: Store-Seite für Stufe ändern und Kündigen. false = liess sich nicht öffnen. */
export async function openStoreSubscriptions(): Promise<boolean> {
  const rcUrl = await getManagementURL();
  const fallback = Platform.OS === 'ios'
    ? 'itms-apps://apps.apple.com/account/subscriptions'
    : 'https://play.google.com/store/account/subscriptions';
  try { await Linking.openURL(rcUrl ?? fallback); return true; } catch { return false; }
}

// Einmal pro App-Start laden: Gibt es die Vereinsprodukte im Store? Solange nicht (Produkte noch nicht
// angelegt, Expo Go, offline), bleibt der bisherige Weg «Verein per Mail anmelden».
let cached: Promise<ClubPackage[]> | null = null;
export function loadClubPackages(force = false): Promise<ClubPackage[]> {
  if (!cached || force) cached = getClubPackages().then(p => { if (!p.length) cached = null; return p; });
  return cached;
}
export function resetClubPackagesForTests() { cached = null; }

export function useClubPackages(): { packages: ClubPackage[]; loading: boolean } {
  const [state, setState] = useState<{ packages: ClubPackage[]; loading: boolean }>({ packages: [], loading: true });
  useEffect(() => {
    let alive = true;
    void loadClubPackages().then(packages => { if (alive) setState({ packages, loading: false }); });
    return () => { alive = false; };
  }, []);
  return state;
}
