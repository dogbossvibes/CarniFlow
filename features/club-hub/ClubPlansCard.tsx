import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { C } from '@/constants/colors';
import { useClubHubT } from './i18n';
import { useClubPackages } from './clubStore';
import { clubOfferSummary } from './clubOffer';
import type { HubEntry } from './clubHubModel';
import { useClubHub, type HubStatus } from './useClubHub';

/** Laufendes Vereins-Abo des Kontos für die Pläne-Seite: Stufe und (nur Leitung) Plätze. */
export interface OwnClub { plus: boolean; seats?: number }

/**
 * Aus dem Vereinshub-Stand (gleiche RPCs, offline der zuletzt gespeicherte Stand) das eigene
 * Vereins-Abo lesen. Ladefehler oder kein Verein: null, dann bleibt die Kaufkarte sichtbar.
 * Die Einträge sind schon sortiert (freigeschaltet zuerst, Leitung vor Mitglied).
 */
export function ownClub(status: HubStatus, entries: readonly HubEntry[]): OwnClub | null {
  if (status === 'error') return null;
  const club = entries.find(e => e.club)?.club;
  if (!club) return null;
  return { plus: club.tier === 'club_plus', seats: club.seatLimit };
}

/**
 * Karte «Für Vereine» auf der Pläne-Seite (Mockup vereins-ablauf/ablauf-leitung.png, B).
 * Wer nach Abos sucht, soll das Vereinsangebot hier finden. Kauft nichts selbst:
 * Mit Store-Produkten öffnet sie den bestehenden Vereinskauf, sonst den Vereinshub
 * (dort bleibt die Anmeldung per Mail).
 * Mit laufendem Vereins-Abo (Leitung oder Mitglied) steht dort stattdessen die Zeile «Dein Verein»,
 * die in den Vereinshub führt (Mockup 2026-12-11). Ohne klaren Stand bleibt die Kaufkarte.
 */
export function ClubPlansCard() {
  const hub = useClubHub();
  const own = ownClub(hub.status, hub.entries);
  return own ? <OwnClubRow club={own} /> : <ClubOfferCard />;
}

/** Ruhige Zeile «Dein Verein» statt der Kaufkarte, wenn das Konto schon ein Vereins-Abo hat. */
function OwnClubRow({ club }: { club: OwnClub }) {
  const t = useClubHubT();
  const router = useRouter();
  const tier = t(club.plus ? 'tierPlainPlus' : 'tierPlain');
  const sub = club.seats !== undefined ? t('plansMineSeats', { tier, n: club.seats }) : t('plansMineMember', { tier });
  return (
    <TouchableOpacity style={s.row} onPress={() => router.push('/club-hub' as never)} activeOpacity={0.85}
      accessibilityRole="button" accessibilityLabel={`${t('plansMine')}, ${sub}`} accessibilityHint={t('plansMineHint')} testID="premium-club-mine">
      <View style={s.rowIcon}>
        <Ionicons name="people" size={20} color={C.accent} accessible={false} />
      </View>
      <View style={s.rowBody}>
        <Text style={s.rowTitle}>{t('plansMine')}</Text>
        <Text style={s.rowSub} numberOfLines={2}>{sub}</Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color={C.muted} accessible={false} />
    </TouchableOpacity>
  );
}

function ClubOfferCard() {
  const t = useClubHubT();
  const router = useRouter();
  const { packages } = useClubPackages();
  const offer = clubOfferSummary(packages);
  const open = () => router.push((packages.length > 0 ? '/club-purchase' : '/club-hub') as never);
  return (
    <View style={s.card} testID="premium-club-card">
      <Text style={s.title} accessibilityRole="header">{t('plansTitle')}</Text>
      <Text style={s.text}>{t('plansText')}</Text>
      <View style={s.tiers}>
        {offer.seats.map(n => (
          <View key={n} style={s.tier} accessible accessibilityLabel={`${n} ${t('plansSeats')}`}>
            <Text style={s.tierNum}>{n}</Text>
            <Text style={s.tierLabel}>{t('plansSeats')}</Text>
          </View>
        ))}
      </View>
      <Text style={s.extras}>
        {t('plansExtras')}{offer.fromPrice ? ` ${t('plansFrom', { price: offer.fromPrice })}` : ''}
      </Text>
      <TouchableOpacity style={s.cta} onPress={open} activeOpacity={0.85} accessibilityRole="button" testID="premium-club-open">
        <Text style={s.ctaTxt}>{t('plansButton')}</Text>
      </TouchableOpacity>
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: C.card, borderRadius: 16, borderWidth: 1, borderColor: C.border, paddingHorizontal: 14, paddingVertical: 12, marginBottom: 12, marginTop: 6 },
  rowIcon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,255,204,0.12)' },
  rowBody: { flex: 1 },
  rowTitle: { fontSize: 15.5, fontWeight: '800', color: C.white },
  rowSub: { fontSize: 13, color: C.muted, marginTop: 2 },
  card: { backgroundColor: C.card, borderRadius: 20, borderWidth: 1, borderColor: C.accent, padding: 16, marginBottom: 12, marginTop: 6 },
  title: { fontSize: 18, color: C.white, fontWeight: '900', letterSpacing: -0.3 },
  text: { fontSize: 13.5, color: 'rgba(255,255,255,0.82)', lineHeight: 20, marginTop: 4 },
  tiers: { flexDirection: 'row', gap: 6, marginTop: 12 },
  tier: { flex: 1, alignItems: 'center', borderWidth: 1, borderColor: C.border, borderRadius: 10, paddingVertical: 7 },
  tierNum: { fontSize: 16, fontWeight: '900', color: C.accent },
  tierLabel: { fontSize: 11.5, color: C.muted },
  extras: { fontSize: 12, color: C.muted, lineHeight: 17, marginTop: 10 },
  cta: { height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginTop: 12, backgroundColor: C.accent },
  ctaTxt: { fontSize: 14.5, fontWeight: '800', color: C.accentText },
});
