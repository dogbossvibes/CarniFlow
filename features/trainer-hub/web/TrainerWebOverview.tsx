import { useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { C } from '@/constants/colors';
import { formatTime } from '@/i18n/format';
import {
  announceToGroups, getTrainerWebOverview, listTrainerHubGroups, listUpcomingTrainings,
} from '@/services/trainerHubService';
import { pinUntil, summarizeRecipients, type HubGroup } from '../model';
import { isQuietHour } from '../webModel';
import { useTrainerWebT } from '../i18nWeb';
import { TrainerWebFrame, webStyles as w } from './TrainerWebFrame';

// Trainer Hub im Browser, Übersicht (Mockup Bild 1). Gleiche RPCs wie die App, daher kein
// eigener Abgleich: Neues erscheint sofort in der App, Antworten laden alle 30 Sekunden neu.

/** Neu laden alle 30 Sekunden (in Tests abschaltbar). */
export const TRAINER_WEB_REFRESH: { ms: number | false } = { ms: 30_000 };
const dateTime = (iso: string) => {
  const d = new Date(iso);
  return `${d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'numeric' })} · ${formatTime(d)}`;
};
const shortDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'numeric' });

export function useTrainerGroups() {
  return useQuery({
    queryKey: ['trainerWeb', 'groups'],
    queryFn: async () => { const r = await listTrainerHubGroups(); if (r.error) throw new Error('GROUPS_FAILED'); return r.groups; },
    refetchInterval: TRAINER_WEB_REFRESH.ms,
  });
}

export function TrainerWebOverview({ preselectGroupId, nowMs }: { preselectGroupId?: string | null; nowMs?: number }) {
  const tw = useTrainerWebT();
  const router = useRouter();
  const wide = useWindowDimensions().width >= 1200;
  const groups = useTrainerGroups();
  const upcoming = useQuery({
    queryKey: ['trainerWeb', 'upcoming'],
    queryFn: async () => { const r = await listUpcomingTrainings(); if (r.error) throw new Error('UPCOMING_FAILED'); return r.trainings; },
    refetchInterval: TRAINER_WEB_REFRESH.ms,
  });
  const overview = useQuery({ queryKey: ['trainerWeb', 'overview'], queryFn: getTrainerWebOverview, refetchInterval: TRAINER_WEB_REFRESH.ms });

  if (!groups.data) {
    return (
      <View style={s.center}>
        {groups.isError ? (
          <>
            <Text style={w.body}>{tw('loadFailed')}</Text>
            <Pressable accessibilityRole="button" style={[w.btn, { marginTop: 12 }]} onPress={() => { void groups.refetch(); }}>
              <Text style={w.btnText}>{tw('retry')}</Text>
            </Pressable>
          </>
        ) : <ActivityIndicator size="large" color={C.accent} />}
      </View>
    );
  }
  const planGroups = groups.data.filter(g => g.open && (g.myRole === 'owner' || g.myRole === 'organizer'));

  return (
    <TrainerWebFrame area="overview" groups={groups.data}>
      <View style={[s.grid, wide && s.gridWide]}>
        <View style={[w.card, wide && s.col]} testID="tw-trainings">
          <Text style={w.cardTitle}>{tw('nextTrainings')}</Text>
          {upcoming.isError ? <Text style={w.error}>{tw('loadFailed')}</Text> : null}
          {upcoming.data && upcoming.data.length === 0 ? <Text style={w.mut}>{tw('noTrainings')}</Text> : null}
          {(upcoming.data ?? []).slice(0, 8).map(t => (
            <Pressable key={t.planId} accessibilityRole="link" style={w.line}
              onPress={() => router.navigate({ pathname: '/groups/plan/[id]', params: { id: t.planId, groupId: t.groupId } } as never)}>
              <View style={{ flexShrink: 1 }}>
                <Text style={w.body}>{dateTime(t.startsAt)}</Text>
                <Text style={w.mut} numberOfLines={1}>{t.title} · {t.groupTitle}</Text>
              </View>
              <View style={w.pill}><Text style={w.pillText}>{tw('yesOf', { yes: t.yesCount })}</Text></View>
            </Pressable>
          ))}
          {planGroups.length ? (
            <View style={[w.chips, { marginTop: 12 }]}>
              {planGroups.map(g => (
                <Pressable key={g.groupId} accessibilityRole="button" style={w.btnGhost} testID={`tw-new-plan-${g.groupId}`}
                  onPress={() => router.navigate({ pathname: '/groups/plan/edit', params: { groupId: g.groupId } } as never)}>
                  <Text style={w.btnGhostText}>{tw('newPlan')} · {g.title}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
        </View>

        <View style={[w.card, wide && s.col]} testID="tw-polls">
          <Text style={w.cardTitle}>{tw('polls')}</Text>
          {overview.isError ? <Text style={w.error}>{tw('loadFailed')}</Text> : null}
          {overview.data && overview.data.polls.length === 0 ? <Text style={w.mut}>{tw('noPolls')}</Text> : null}
          {(overview.data?.polls ?? []).map((p, i) => (
            <View key={`p${i}`} style={w.line}>
              <View style={{ flexShrink: 1 }}>
                <Text style={w.body} numberOfLines={2}>{p.question}</Text>
                <Text style={w.mut}>
                  {p.groups > 1 ? tw('groupsCount', { count: p.groups }) : p.groupTitle}
                  {p.closesAt ? ` · ${tw('untilDate', { date: shortDate(p.closesAt) })}` : ''}
                  {p.anonymous ? ` · ${tw('anonymous')}` : ''}
                </Text>
              </View>
              <View style={w.pill}><Text style={w.pillText}>{tw('pollVotes', { votes: p.votes, people: p.people })}</Text></View>
            </View>
          ))}
          <Text style={[w.cardTitle, { marginTop: 16 }]}>{tw('lastAnnouncements')}</Text>
          {overview.data && overview.data.announcements.length === 0 ? <Text style={w.mut}>{tw('noAnnouncements')}</Text> : null}
          {(overview.data?.announcements ?? []).map((a, i) => (
            <View key={`a${i}`} style={w.line}>
              <View style={{ flexShrink: 1 }}>
                <Text style={w.body} numberOfLines={1}>{a.title}</Text>
                <Text style={w.mut}>{a.groups > 1 ? tw('groupsCount', { count: a.groups }) : a.groupTitle} · {shortDate(a.createdAt)}</Text>
              </View>
              <Text style={w.mut}>{tw('readCount', { count: a.readCount })}</Text>
            </View>
          ))}
        </View>

        <ComposeCard groups={groups.data} preselectGroupId={preselectGroupId ?? null} nowMs={nowMs} style={wide ? s.colWide : null} />
      </View>
    </TrainerWebFrame>
  );
}

function ComposeCard({ groups, preselectGroupId, nowMs, style }: {
  groups: HubGroup[]; preselectGroupId: string | null; nowMs?: number; style: object | null;
}) {
  const tw = useTrainerWebT();
  const qc = useQueryClient();
  const targets = groups.filter(g => g.open && g.canAnnounce);
  const [picked, setPicked] = useState<string[]>(() => targets.some(g => g.groupId === preselectGroupId) ? [preselectGroupId as string] : []);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [pin, setPin] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const chosen = useMemo(() => targets.filter(g => picked.includes(g.groupId)), [targets, picked]);
  const people = summarizeRecipients(chosen, []).people;
  const [now] = useState(() => nowMs ?? Date.now());
  const quiet = isQuietHour(now);

  const toggle = (id: string) => setPicked(p => (p.includes(id) ? p.filter(x => x !== id) : [...p, id]));
  const send = async () => {
    if (!chosen.length || busy) return;
    if (!title.trim() && !body.trim()) { setStatus({ ok: false, text: tw('sendInvalid') }); return; }
    setBusy(true); setStatus(null);
    try {
      const { error } = await announceToGroups({ groupIds: chosen.map(g => g.groupId), title, body, pinnedUntil: pin ? pinUntil('3d') : null });
      if (error) {
        setStatus({ ok: false, text: tw(error === 'invalid' ? 'sendInvalid' : error === 'rate_limited' ? 'sendRateLimited' : 'sendFailed') });
        return;
      }
      setTitle(''); setBody(''); setPin(false);
      setStatus({ ok: true, text: tw('sent') });
      void qc.invalidateQueries({ queryKey: ['trainerWeb', 'overview'] });
    } catch { setStatus({ ok: false, text: tw('sendFailed') }); }
    finally { setBusy(false); }
  };

  return (
    <View style={[w.card, style]} testID="tw-compose">
      <Text style={w.cardTitle}>{tw('compose')}</Text>
      <Text style={w.label}>{tw('to')}</Text>
      <View style={w.chips}>
        {targets.map(g => {
          const on = picked.includes(g.groupId);
          return (
            <Pressable key={g.groupId} accessibilityRole="checkbox" accessibilityState={{ checked: on }} onPress={() => toggle(g.groupId)}
              style={[w.chip, on && w.chipOn]} testID={`tw-to-${g.groupId}`}>
              <Text style={[w.chipText, on && w.chipTextOn]}>{on ? '✓ ' : ''}{g.title}</Text>
            </Pressable>
          );
        })}
      </View>
      <Text style={w.label}>{tw('title')}</Text>
      <TextInput style={w.input} value={title} onChangeText={setTitle} maxLength={80} placeholder={tw('titlePlaceholder')}
        placeholderTextColor={C.textPlaceholder} accessibilityLabel={tw('title')} testID="tw-title" />
      <Text style={w.label}>{tw('text')}</Text>
      <TextInput style={[w.input, { minHeight: 110, textAlignVertical: 'top' }]} value={body} onChangeText={setBody} multiline maxLength={2000}
        accessibilityLabel={tw('text')} testID="tw-body" />
      <View style={[w.chips, { marginTop: 10 }]}>
        <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: pin }} onPress={() => setPin(p => !p)} style={[w.chip, pin && w.chipOn]}>
          <Text style={[w.chipText, pin && w.chipTextOn]}>📌 {tw('pin')}</Text>
        </Pressable>
      </View>
      {quiet ? <Text style={w.hint} testID="tw-quiet">{tw('quietNow', { time: formatTime(new Date(now)) })}</Text> : null}
      {status ? <Text style={[status.ok ? w.mut : w.error, { marginTop: 10 }]} accessibilityLiveRegion="polite">{status.text}</Text> : null}
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', marginTop: 14 }}>
        <Pressable accessibilityRole="button" accessibilityState={{ disabled: !chosen.length || busy }} onPress={() => { void send(); }}
          style={[w.btn, (!chosen.length || busy) && { opacity: 0.5 }]} testID="tw-send">
          <Text style={w.btnText}>{chosen.length ? tw('send', { count: people }) : tw('sendNoGroup')}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  grid: { gap: 16 },
  gridWide: { flexDirection: 'row', alignItems: 'flex-start' },
  col: { flex: 1 },
  colWide: { flex: 1.25 },
});
