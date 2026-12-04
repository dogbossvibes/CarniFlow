import { Modal, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AnyvoButton } from '@/components/ui/AnyvoButton';
import { AnyvoCard } from '@/components/ui/AnyvoCard';
import { useT } from '@/i18n';
import { C } from '@/constants/colors';
import { contactStyles as cs, initial } from '@/features/contacts/contactStyles';
import type { GroupMember } from '@/features/tracking-exchange/groups/groupModels';
import type { ClubSeatOverview } from '@/features/subscription/clubSeats';

// «Plätze verwalten» (Spec 6, Teil B4, Mockup vereins-platzverwaltung-2026-12-04).
// Zeigt, wer einen Platz hat und wer nicht. «Freigeben» entfernt nur die Rolle
// Organisator:in (wie «Rolle entfernen»); Daten bleiben unverändert. Bei Verein Plus
// gibt es nichts freizugeben: Der Platz hängt an der Mitgliedschaft.
export function GroupClubSeatsSheet({ visible, onClose, seats, ownerUserId, userId, groupTitle, canRelease, busyUserId, onRelease }: {
  visible: boolean; onClose(): void; seats: ClubSeatOverview; ownerUserId: string; userId: string | null; groupTitle: string;
  canRelease: boolean; busyUserId: string | null; onRelease(member: GroupMember): void;
}) {
  const { t } = useT();
  const plus = seats.tier === 'club_plus';
  const used = Math.min(seats.holders.length, seats.limit);
  const roleText = (m: GroupMember) => t(m.userId === ownerUserId ? 'groups.roleOwner' : m.isOrganizer ? 'groups.roleOrganizer' : 'groups.roleMember');
  const name = (m: GroupMember) => `${m.displayName}${m.userId === userId ? ` (${t('groups.you')})` : ''}`;

  const row = (m: GroupMember, index: number, withSeat: boolean) => {
    const releasable = withSeat && canRelease && !plus && m.userId !== ownerUserId && m.isOrganizer;
    return (
      <View key={m.userId}>
        {index > 0 ? <View style={cs.divider} /> : null}
        <View style={cs.row}>
          <View style={cs.avatar}><Text style={cs.avatarText}>{initial(m.displayName)}</Text></View>
          <View style={cs.rowText}>
            <Text style={cs.rowTitle}>{name(m)}</Text>
            <Text style={[cs.rowSub, !withSeat && { color: C.trackWarning }]}>
              {roleText(m)} · {withSeat
                ? (m.userId === ownerUserId && !plus ? t('groups.clubSeatOwner') : t(plus ? 'groups.clubMemberActive' : 'groups.clubSeat'))
                : t(plus ? 'groups.clubNoActive' : 'groups.clubNoSeat')}
            </Text>
          </View>
          {releasable ? (
            <AnyvoButton label={t('groups.clubRelease')} variant="ghost" disabled={!!busyUserId} loading={busyUserId === m.userId}
              onPress={() => onRelease(m)} />
          ) : null}
        </View>
      </View>
    );
  };

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView edges={['top', 'bottom']} style={cs.root}>
        <View style={{ paddingHorizontal: 16, paddingTop: 12 }}>
          <Text accessibilityRole="header" style={{ color: C.trackText, fontSize: 20, fontWeight: '900' }}>
            {t(plus ? 'groups.clubSeatsTitlePlus' : 'groups.clubSeatsTitle', { used, limit: seats.limit })}
          </Text>
          <Text style={cs.hint}>{t(plus ? 'groups.clubTierPlus' : 'groups.clubTier', { n: seats.limit })} · {groupTitle}</Text>
        </View>
        <ScrollView contentContainerStyle={cs.scroll}>
          <AnyvoCard>
            <Text style={cs.section}>{t(plus ? 'groups.clubWithActive' : 'groups.clubWithSeat')}</Text>
            {seats.holders.map((m, i) => row(m, i, true))}
            {seats.withoutSeat.length > 0 ? (
              <>
                <Text style={[cs.section, { marginTop: 14 }]}>{t(plus ? 'groups.clubWithoutActive' : 'groups.clubWithoutSeatSection')}</Text>
                {seats.withoutSeat.map((m, i) => row(m, i, false))}
              </>
            ) : null}
          </AnyvoCard>
          <Text style={cs.hint}>{t(plus ? 'groups.clubSeatOrderPlus' : 'groups.clubSeatOrder')}</Text>
          <AnyvoButton label={t('groups.clubSeatsDone')} onPress={onClose} />
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}
