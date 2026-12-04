import { useState } from 'react';
import { Alert, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { C } from '@/constants/colors';
import { AnyvoActionMenu, type AnyvoMenuAction } from '@/components/ui/AnyvoActionMenu';
import { formatDate } from '@/i18n/format';
import { haptic } from '@/lib/haptics';
import { useBadgeT } from '@/features/badges/components';
import { blockContact } from '@/services/contactService';
import { hideShare, setPaw, withdrawShare } from '@/services/communityShareService';
import { togglePaw, type SharedItem } from './shareModel';
import { useShareT } from './shareI18n';
import { shareDetails, shareIcon, shareWhat } from './shareText';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

function dateLabel(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(`${iso}T12:00:00`);
  return Number.isNaN(d.getTime()) ? null : formatDate(d, { day: 'numeric', month: 'short', year: 'numeric' });
}

/**
 * Eine geteilte Karte («Neuigkeiten», «Ich teile»). Pfote nur bei fremden
 * Karten; Menü: eigene → «Nicht mehr teilen»; fremde → Melden, Blockieren,
 * Leitung → Ausblenden. onChange(null) entfernt die Karte aus der Liste.
 */
export function ShareCard({ item, onChange, compact = false }: {
  item: SharedItem; onChange: (next: SharedItem | null) => void; compact?: boolean;
}) {
  const t = useShareT();
  const tBadge = useBadgeT();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const what = shareWhat(t, tBadge, item.kind, item.payload);
  const author = item.authorName ?? t('someone');
  const title = item.mine ? t('cardMine', { what }) : t('cardTitle', { author, what });
  const details = shareDetails(t, item, dateLabel(item.payload.date));
  const audienceLabel = item.audience === 'group' ? (item.groupTitle ?? '—') : t('audContacts');

  const paw = async () => {
    if (busy || item.mine) return;
    const on = !item.pawed;
    haptic.light();
    const optimistic = togglePaw(item, on);
    onChange(optimistic);
    setBusy(true);
    const res = await setPaw(item.id, on);
    setBusy(false);
    if (!res) { onChange(item); Alert.alert(t('pawFailed')); return; }
    onChange({ ...optimistic, paws: res.paws, pawed: res.pawed });
  };

  const confirmWithdraw = () => Alert.alert(t('withdrawTitle'), t('withdrawBody'), [
    { text: t('cancel'), style: 'cancel' },
    { text: t('menuWithdraw'), style: 'destructive', onPress: () => {
      void withdrawShare({ id: item.id }).then(ok => { if (ok) onChange(null); else Alert.alert(t('actionFailed')); });
    } },
  ]);
  const confirmHide = (hidden: boolean) => {
    const run = () => { void hideShare(item.id, hidden).then(ok => {
      if (!ok) { Alert.alert(t('actionFailed')); return; }
      onChange({ ...item, hidden });
    }); };
    if (!hidden) { run(); return; }
    Alert.alert(t('hideTitle'), t('hideBody'), [
      { text: t('cancel'), style: 'cancel' },
      { text: t('menuHide'), style: 'destructive', onPress: run },
    ]);
  };
  const confirmBlock = () => {
    if (!item.authorId) return;
    const authorId = item.authorId;
    Alert.alert(t('blockTitle', { name: author }), t('blockBody'), [
      { text: t('cancel'), style: 'cancel' },
      { text: t('block'), style: 'destructive', onPress: () => {
        void blockContact(authorId).then(ok => { if (ok) onChange(null); else Alert.alert(t('actionFailed')); });
      } },
    ]);
  };

  const actions: AnyvoMenuAction[] = [];
  if (item.mine) {
    actions.push({ key: 'who', icon: 'eye-outline', label: t('menuWhoSees', { audience: audienceLabel }), onPress: () => undefined });
    actions.push({ key: 'withdraw', icon: 'arrow-undo-outline', label: t('menuWithdraw'), destructive: true, onPress: confirmWithdraw });
  } else {
    if (item.canHide) {
      actions.push(item.hidden
        ? { key: 'unhide', icon: 'eye-outline', label: t('menuUnhide'), onPress: () => confirmHide(false) }
        : { key: 'hide', icon: 'eye-off-outline', label: t('menuHide'), destructive: true, onPress: () => confirmHide(true) });
    }
    actions.push({ key: 'report', icon: 'flag-outline', label: t('menuReport'), destructive: true,
      onPress: () => router.push({ pathname: '/community/report', params: {
        userId: item.authorId ?? '', name: author, shareId: item.id, excerpt: title } } as never) });
    if (item.authorId) {
      actions.push({ key: 'block', icon: 'ban-outline', label: t('menuBlock', { name: author }), destructive: true, onPress: confirmBlock });
    }
  }

  return (
    <View style={[s.card, item.hidden && s.cardHidden]} testID={`share-card-${item.id}`}>
      <View style={s.row}>
        <View style={s.icon}><Ionicons name={shareIcon(item.kind, item.payload) as IconName} size={20} color={C.trackPrimary} /></View>
        <View style={s.texts}>
          <Text style={s.title} numberOfLines={compact ? 2 : undefined}>{title}</Text>
          {details ? <Text style={s.sub} numberOfLines={1}>{details}</Text> : null}
        </View>
        <TouchableOpacity onPress={() => setMenuOpen(true)} hitSlop={10} style={s.more}
          accessibilityRole="button" accessibilityLabel={t('cardMenu')} testID={`share-menu-${item.id}`}>
          <Ionicons name="ellipsis-horizontal" size={18} color={C.trackTextSec} />
        </TouchableOpacity>
      </View>
      {item.note ? <Text style={s.note} numberOfLines={compact ? 2 : undefined}>«{item.note}»</Text> : null}
      {item.hidden ? <Text style={s.hidden}>{t('hiddenNote')}</Text> : null}
      <View style={s.footer}>
        {item.mine ? (
          <Text style={s.pawsMine}>🐾 {t('pawsMine', { count: item.paws })}</Text>
        ) : (
          <TouchableOpacity onPress={() => { void paw(); }} disabled={busy || item.hidden}
            style={[s.paw, item.pawed && s.pawOn]} accessibilityRole="button"
            accessibilityState={{ selected: item.pawed, disabled: busy || item.hidden }}
            accessibilityLabel={item.pawed ? t('pawA11yTake', { count: item.paws }) : t('pawA11yGive', { count: item.paws })}
            testID={`share-paw-${item.id}`}>
            <Text style={[s.pawTxt, item.pawed && s.pawTxtOn]}>🐾 {t('paw')}{item.paws > 0 ? ` · ${item.paws}` : ''}</Text>
          </TouchableOpacity>
        )}
        <Text style={s.audience} numberOfLines={1}>{audienceLabel}</Text>
      </View>
      <AnyvoActionMenu visible={menuOpen} onClose={() => setMenuOpen(false)} title={what} actions={actions} />
    </View>
  );
}

const s = StyleSheet.create({
  card: { borderRadius: 16, borderWidth: 1, borderColor: C.trackBorder, backgroundColor: C.trackCard, padding: 12, gap: 8 },
  cardHidden: { opacity: 0.6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  icon: { width: 38, height: 38, borderRadius: 12, backgroundColor: `${C.trackPrimary}1F`, alignItems: 'center', justifyContent: 'center' },
  texts: { flex: 1, gap: 2 },
  title: { color: C.trackText, fontSize: 14, fontWeight: '800' },
  sub: { color: C.trackTextSec, fontSize: 12 },
  more: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  note: { color: C.trackText, fontSize: 13, lineHeight: 18 },
  hidden: { color: C.warning, fontSize: 12, fontWeight: '700' },
  footer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  paw: { minHeight: 34, borderRadius: 17, borderWidth: 1, borderColor: C.trackBorder, paddingHorizontal: 12, justifyContent: 'center' },
  pawOn: { borderColor: C.trackPrimary, backgroundColor: `${C.trackPrimary}1F` },
  pawTxt: { color: C.trackTextSec, fontSize: 13, fontWeight: '700' },
  pawTxtOn: { color: C.trackPrimary },
  pawsMine: { color: C.trackTextSec, fontSize: 12, fontWeight: '700' },
  audience: { color: C.trackTextMut, fontSize: 12, flexShrink: 1 },
});
