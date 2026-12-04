import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { C } from '@/constants/colors';
import { AnyvoBottomSheet } from '@/components/ui/AnyvoBottomSheet';
import { AnyvoButton } from '@/components/ui/AnyvoButton';
import { formatDate } from '@/i18n/format';
import { haptic } from '@/lib/haptics';
import { useBadgeT } from '@/features/badges/components';
import { createShare, listShareGroups, type ShareGroupTarget } from '@/services/communityShareService';
import { SHARE_NOTE_MAX, type ShareCreateError, type ShareDraft } from './shareModel';
import { useShareT } from './shareI18n';
import { shareIcon, shareWhat, visibleSummary } from './shareText';

type IconName = React.ComponentProps<typeof Ionicons>['name'];
type Target = { audience: 'contacts'; groupId: null } | { audience: 'group'; groupId: string };

function payloadOf(d: ShareDraft) {
  if (d.kind === 'badge') return { key: '', badgeId: d.badgeId, tier: d.tier, date: d.date };
  if (d.kind === 'milestone') return { key: '', milestoneId: d.milestoneId, count: d.count, date: d.date };
  return { key: '', examType: 'other', examLabel: d.label, examLevel: null, date: d.date };
}

/**
 * Teilen-Dialog (Mockup 2). Genau eine Zielgruppe; nichts ist vorausgewählt,
 * «Teilen» wird erst nach der Wahl aktiv. Hundename an (abschaltbar), Punkte
 * einer Prüfung nur mit eigenem Schalter (Standard aus, E10).
 */
export function ShareSheet({ draft, onClose, onShared }: {
  draft: ShareDraft | null; onClose: () => void; onShared?: (message: string) => void;
}) {
  const t = useShareT();
  if (!draft) return null;
  // Jeder neue Erfolg bekommt ein frisches Formular (Opt-in pro Eintrag).
  return (
    <AnyvoBottomSheet visible onClose={onClose} title={t('sheetTitle')} keyboardAware closeButton>
      <ShareForm key={JSON.stringify(draft)} draft={draft} onClose={onClose} onShared={onShared} />
    </AnyvoBottomSheet>
  );
}

function ShareForm({ draft, onClose, onShared }: {
  draft: ShareDraft; onClose: () => void; onShared?: (message: string) => void;
}) {
  const t = useShareT();
  const tBadge = useBadgeT();
  const [groups, setGroups] = useState<ShareGroupTarget[] | null>(null);
  const [target, setTarget] = useState<Target | null>(null);
  const [showDog, setShowDog] = useState(true);
  const [showPoints, setShowPoints] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ShareCreateError | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    void listShareGroups().catch(() => null).then(g => { if (alive.current) setGroups(g ?? []); });
    return () => { alive.current = false; };
  }, []);

  const dog = draft.dogName?.trim() || null;
  const what = shareWhat(t, tBadge, draft.kind, payloadOf(draft));
  const date = (() => { const d = new Date(`${draft.date}T12:00:00`); return Number.isNaN(d.getTime()) ? '' : formatDate(d, { day: 'numeric', month: 'short', year: 'numeric' }); })();
  const pointsAllowed = draft.kind === 'exam' && draft.hasPoints;

  const submit = async () => {
    if (!target || busy) return;
    setBusy(true); setError(null);
    const res = await createShare(draft, target, { showDog: showDog && !!dog, showPoints: pointsAllowed && showPoints, note });
    if (!alive.current) return;
    setBusy(false);
    if (res.error) { haptic.error(); setError(res.error); return; }
    haptic.success();
    if (onShared) onShared(t('sharedDone')); else Alert.alert(t('sharedDone'));
    onClose();
  };

  const option = (key: string, on: boolean, title: string, sub: string, onPress: () => void) => (
    <Pressable key={key} onPress={onPress} style={[s.option, on && s.optionOn]}
      accessibilityRole="radio" accessibilityState={{ checked: on }} testID={`share-target-${key}`}>
      <View style={[s.dot, on && s.dotOn]}>{on ? <View style={s.dotInner} /> : null}</View>
      <View style={{ flex: 1 }}>
        <Text style={s.optTitle}>{title}</Text>
        <Text style={s.optSub}>{sub}</Text>
      </View>
    </Pressable>
  );

  return (
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.content}>
        <View style={s.preview}>
          <View style={s.icon}><Ionicons name={shareIcon(draft.kind, payloadOf(draft)) as IconName} size={22} color={C.trackPrimary} /></View>
          <View style={{ flex: 1 }}>
            <Text style={s.previewTitle}>{what}</Text>
            <Text style={s.optSub}>{[showDog && dog ? dog : null, date].filter(Boolean).join(' · ')}</Text>
          </View>
        </View>

        <Text style={s.section}>{t('whoSees')}</Text>
        <View accessibilityRole="radiogroup" style={{ gap: 8 }}>
          {option('contacts', target?.audience === 'contacts', t('audContacts'), t('audContactsSub'),
            () => setTarget({ audience: 'contacts', groupId: null }))}
          {groups === null ? <ActivityIndicator color={C.trackPrimary} />
            : groups.map(g => option(`group-${g.groupId}`, target?.audience === 'group' && target.groupId === g.groupId,
              t('audGroup', { title: g.title }), t('audGroupSub'), () => setTarget({ audience: 'group', groupId: g.groupId })))}
          {groups !== null && groups.length === 0 ? <Text style={s.optSub}>{t('noGroups')}</Text> : null}
        </View>

        {dog ? (
          <View style={s.switchRow}>
            <Text style={s.switchTxt}>{t('showDog')}</Text>
            <Switch value={showDog} onValueChange={setShowDog} accessibilityLabel={t('showDog')} testID="share-show-dog" />
          </View>
        ) : null}
        {pointsAllowed ? (
          <View style={s.switchRow}>
            <Text style={s.switchTxt}>{t('showPoints')}</Text>
            <Switch value={showPoints} onValueChange={setShowPoints} accessibilityLabel={t('showPoints')} testID="share-show-points" />
          </View>
        ) : null}

        <TextInput style={s.note} value={note} onChangeText={v => setNote(v.slice(0, SHARE_NOTE_MAX))}
          placeholder={t('notePlaceholder')} placeholderTextColor={C.trackTextMut} multiline maxLength={SHARE_NOTE_MAX}
          accessibilityLabel={t('notePlaceholder')} testID="share-note" />

        <View style={s.info}>
          <Ionicons name="eye-outline" size={16} color={C.trackTextSec} />
          <Text style={s.infoTxt}>{visibleSummary(t, draft.kind, {
            dog: showDog ? dog : null, points: pointsAllowed && showPoints, note: note.trim().length > 0 })}</Text>
        </View>
        {error ? <Text style={s.error} accessibilityRole="alert">{t(`err.${error === 'invalid' ? 'failed' : error}`)}</Text> : null}
        <AnyvoButton label={busy ? t('sharing') : t('share')} onPress={() => { void submit(); }}
          disabled={!target || busy} loading={busy} />
      </ScrollView>
  );
}

const s = StyleSheet.create({
  content: { gap: 12, paddingBottom: 12 },
  preview: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 14, borderWidth: 1, borderColor: C.trackBorder, backgroundColor: C.trackCard, padding: 12 },
  icon: { width: 42, height: 42, borderRadius: 12, backgroundColor: `${C.trackPrimary}1F`, alignItems: 'center', justifyContent: 'center' },
  previewTitle: { color: C.trackText, fontSize: 15, fontWeight: '800' },
  section: { color: C.trackTextMut, fontSize: 11, fontWeight: '800', letterSpacing: 1.4, textTransform: 'uppercase', marginTop: 4 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, borderRadius: 14, borderWidth: 1, borderColor: C.trackBorder, paddingHorizontal: 12, paddingVertical: 8 },
  optionOn: { borderColor: C.trackPrimary, backgroundColor: `${C.trackPrimary}14` },
  dot: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: C.trackTextSec, alignItems: 'center', justifyContent: 'center' },
  dotOn: { borderColor: C.trackPrimary },
  dotInner: { width: 10, height: 10, borderRadius: 5, backgroundColor: C.trackPrimary },
  optTitle: { color: C.trackText, fontSize: 14, fontWeight: '700' },
  optSub: { color: C.trackTextSec, fontSize: 12 },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 44 },
  switchTxt: { color: C.trackText, fontSize: 14, flex: 1 },
  note: { minHeight: 72, borderRadius: 12, borderWidth: 1, borderColor: C.trackBorder, backgroundColor: C.trackCard, color: C.trackText, padding: 10, fontSize: 14, textAlignVertical: 'top' },
  info: { flexDirection: 'row', gap: 8, alignItems: 'flex-start' },
  infoTxt: { color: C.trackTextSec, fontSize: 12, lineHeight: 17, flex: 1 },
  error: { color: C.trackDanger, fontSize: 13, fontWeight: '700' },
});
