import { Text, View } from 'react-native';
import { AnyvoButton } from '@/components/ui/AnyvoButton';
import { AnyvoCard } from '@/components/ui/AnyvoCard';
import { useT } from '@/i18n';
import { formatDate } from '@/i18n/format';
import { C } from '@/constants/colors';
import { contactStyles as cs } from '@/features/contacts/contactStyles';
import type { GroupClub } from '@/features/subscription/clubPlan';
import type { ClubSeatOverview } from '@/features/subscription/clubSeats';
import { useClubHubT } from '@/features/club-hub/i18n';

// Vereins-Abo in der Gruppe (Spec 6, Mockup 06-vereins-anzeige-mockup.png).
// Besitzer:in/Organisator:innen sehen Stufe, Plätze und Ablauf; Mitglieder nur
// ihren eigenen Stand. Keine Preise und kein Kauf in der Gruppe.
// Teil B4: Wer als Kandidat:in keinen Platz hat, wird genannt; «Plätze verwalten»
// öffnet die Platzliste (nur wenn die Leitung die Platzdaten bekommt).
// Teil B3: Bei einem Store-Abo sieht nur die Besitzer:in «Abo verwalten» (Store-Seite: kündigen) und
// «Stufe ändern» (Kaufblatt im Wechselmodus). Gekündigt: Hinweis mit Enddatum, keine Daten gehen verloren.
export function GroupClubCard({ club, seats, onManage, onManageSubscription, onChangeTier }: {
  club: GroupClub; seats?: ClubSeatOverview | null; onManage?: () => void;
  onManageSubscription?: () => void; onChangeTier?: () => void;
}) {
  const { t } = useT();
  const ct = useClubHubT();
  const plus = club.tier === 'club_plus';
  const showNumbers = club.seatLimit !== undefined && club.seatsUsed !== undefined;
  const limit = club.seatLimit ?? 0;
  const used = Math.min(club.seatsUsed ?? 0, limit);
  const tierLabel = showNumbers
    ? t(plus ? 'groups.clubTierPlus' : 'groups.clubTier', { n: limit })
    : t('groups.clubBadge');

  let title: string | null = null;
  let hint: string | null = null;
  if (showNumbers) {
    hint = t(plus ? 'groups.clubOwnerHintPlus' : 'groups.clubOwnerHint');
  } else if (plus && club.mySeat) {
    title = t('groups.clubPlusMemberTitle'); hint = t('groups.clubPlusMemberHint');
  } else if (club.mySeat) {
    title = t('groups.clubSeatTitle'); hint = t('groups.clubSeatHint');
  }

  return (
    <AnyvoCard>
      <View style={{ alignSelf: 'flex-start', borderWidth: 1, borderColor: C.trackPrimary, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3, marginBottom: 10 }}
        accessibilityRole="text">
        <Text style={{ color: C.trackPrimary, fontSize: 12, fontWeight: '700', letterSpacing: 0.5 }}>{tierLabel.toUpperCase()}</Text>
      </View>
      {showNumbers ? (
        <View>
          <View style={[cs.row, { minHeight: 36 }]}>
            <Text style={[cs.body, { flex: 1 }]}>{t(plus ? 'groups.clubMembersUsed' : 'groups.clubSeatsUsed')}</Text>
            <Text style={cs.rowTitle}>{t('groups.clubCount', { used, limit })}</Text>
          </View>
          <View style={{ height: 8, borderRadius: 4, backgroundColor: C.trackCardAlt, overflow: 'hidden' }}
            accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: limit, now: used }}>
            <View style={{ height: 8, borderRadius: 4, backgroundColor: C.trackPrimary, width: `${limit > 0 ? Math.round((used / limit) * 100) : 0}%` }} />
          </View>
          {club.activeUntilMs !== undefined ? (
            <View style={[cs.row, { minHeight: 36 }]}>
              <Text style={[cs.body, { flex: 1 }]}>{t('groups.clubUntil')}</Text>
              <Text style={cs.body}>{formatDate(new Date(club.activeUntilMs), { day: 'numeric', month: 'long', year: 'numeric' })}</Text>
            </View>
          ) : null}
          {limit > 0 && used >= limit && !seats?.withoutSeat.length ? <Text style={[cs.hint, { color: C.trackPrimary }]}>{t(plus ? 'groups.clubFullPlus' : 'groups.clubFull')}</Text> : null}
          {seats && seats.withoutSeat.length > 0 ? (
            <Text style={[cs.hint, { color: C.trackWarning, marginTop: 8 }]} accessibilityRole="alert">
              {t(plus ? 'groups.clubWithoutSeatPlus' : 'groups.clubWithoutSeat', { count: seats.withoutSeat.length, names: seats.withoutSeat.map(m => m.displayName).join(', ') })}
            </Text>
          ) : null}
          {seats && onManage ? <AnyvoButton label={t('groups.clubManageSeats')} variant="secondary" onPress={onManage} style={{ marginTop: 12 }} /> : null}
        </View>
      ) : null}
      {club.cancelAtPeriodEnd && club.activeUntilMs !== undefined ? (
        <Text style={[cs.hint, { color: C.trackWarning, marginTop: 8 }]}>
          {ct('cancelledUntil', { date: formatDate(new Date(club.activeUntilMs), { day: 'numeric', month: 'long', year: 'numeric' }) })}
        </Text>
      ) : null}
      {club.source === 'store' && (onManageSubscription || onChangeTier) ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 12 }}>
          {onChangeTier ? <AnyvoButton label={ct('changeTier')} variant="secondary" onPress={onChangeTier} style={{ flexGrow: 1 }} /> : null}
          {onManageSubscription ? <AnyvoButton label={ct('manage')} variant="secondary" onPress={onManageSubscription} style={{ flexGrow: 1 }} /> : null}
        </View>
      ) : null}
      {title ? <Text style={[cs.rowTitle, { color: C.trackPrimary, marginBottom: 4 }]}>{title}</Text> : null}
      {hint ? <Text style={cs.hint}>{hint}</Text> : null}
    </AnyvoCard>
  );
}
