import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { C } from '@/constants/colors';
import { formatDate, formatTime } from '@/i18n/format';
import { useTrainerHub3T } from '@/features/trainer-hub/i18nStage3';
import { pollShare, type GroupChatMessage, type GroupChatPoll } from './groupChatModel';

/**
 * Mini-Umfrage im Gruppenchat (Mockup trainerhub/mockup-3-weitere-ideen.png):
 * Frage, Antworten mit Balken und Zahl, eigene Stimme hervorgehoben. Namen nur,
 * wenn die Umfrage nicht anonym ist (der Server liefert dann nur Namen aus dieser Gruppe).
 */
export function PollCard({ message, poll, selected, busy, onVote }: {
  message: GroupChatMessage; poll: GroupChatPoll; selected?: boolean; busy?: boolean; onVote: (option: number) => void;
}) {
  const t = useTrainerHub3T();
  const mine = poll.myVote ? poll.options[poll.myVote - 1]?.text ?? null : null;
  const meta = [
    t('pollVotes', { votes: poll.votes, people: poll.people }),
    !poll.open ? t('pollClosed')
      : poll.closesAt ? t('pollUntil', { date: formatDate(new Date(poll.closesAt), { weekday: 'short', day: '2-digit', month: '2-digit' }) }) : null,
  ].filter(Boolean).join(' · ');

  return (
    <View style={[s.card, selected && s.selected]} testID={`poll-${message.id}`}>
      <View style={s.head}>
        <Text style={s.badge}>{t('pollBadge').toUpperCase()}</Text>
        {message.broadcastCount && message.broadcastCount > 1 ? <Text style={s.meta}>{`· ${message.broadcastCount}`}</Text> : null}
      </View>
      <Text style={s.question}>{message.body}</Text>
      <View style={s.options} accessibilityRole="radiogroup">
        {poll.options.map((o, i) => {
          const nr = i + 1;
          const on = poll.myVote === nr;
          const share = pollShare(o, poll.votes);
          return (
            <TouchableOpacity key={nr} style={[s.option, on && s.optionOn]} disabled={!poll.open || busy}
              onPress={() => onVote(nr)} accessibilityRole="radio" accessibilityState={{ selected: on, disabled: !poll.open }}
              accessibilityLabel={`${o.text}, ${o.count}`} testID={`poll-${message.id}-option-${nr}`}>
              <View style={[s.bar, { width: `${share}%` }, on && s.barOn]} />
              <View style={s.optionRow}>
                {on ? <Ionicons name="checkmark-circle" size={16} color={C.accent} /> : null}
                <Text style={s.optionTxt} numberOfLines={2}>{o.text}</Text>
                <Text style={[s.count, on && { color: C.accent }]}>{o.count}</Text>
              </View>
              {o.voters.length ? <Text style={s.voters} numberOfLines={2}>{o.voters.join(', ')}</Text> : null}
            </TouchableOpacity>
          );
        })}
      </View>
      <Text style={s.hint}>{mine ? t('pollMyVote', { option: mine }) : poll.open ? t('pollTapToVote') : t('pollIsClosed')}</Text>
      <View style={s.foot}>
        <Text style={s.meta}>{meta}</Text>
        <Text style={s.meta}>{formatTime(new Date(message.createdAt))}</Text>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  card: { borderRadius: 18, borderWidth: 1, borderColor: `${C.trackBlue}88`, backgroundColor: `${C.trackBlue}12`, paddingHorizontal: 14, paddingVertical: 11, gap: 6 },
  selected: { borderColor: C.accent, borderWidth: 2 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  badge: { fontSize: 10, fontWeight: '900', color: C.bg, backgroundColor: C.trackBlue, borderRadius: 5, paddingHorizontal: 6, paddingVertical: 2, overflow: 'hidden' },
  question: { fontSize: 15.5, color: C.white, fontWeight: '900' },
  options: { gap: 6, marginTop: 2 },
  option: { minHeight: 44, borderRadius: 12, borderWidth: 1, borderColor: C.border, backgroundColor: C.card, overflow: 'hidden', justifyContent: 'center', paddingHorizontal: 12, paddingVertical: 8 },
  optionOn: { borderColor: C.accent },
  bar: { position: 'absolute', left: 0, top: 0, bottom: 0, backgroundColor: `${C.trackBlue}26` },
  barOn: { backgroundColor: `${C.accent}26` },
  optionRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  optionTxt: { flex: 1, fontSize: 14, color: C.white, fontWeight: '700' },
  count: { fontSize: 14, color: C.muted, fontWeight: '900' },
  voters: { fontSize: 11, color: C.textMuted, marginTop: 3 },
  hint: { fontSize: 12, color: C.muted },
  foot: { flexDirection: 'row', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' },
  meta: { fontSize: 11, color: C.muted },
});
