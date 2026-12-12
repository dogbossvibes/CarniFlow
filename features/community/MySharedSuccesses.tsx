import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Switch, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { C } from '@/constants/colors';
import { AnyvoButton } from '@/components/ui/AnyvoButton';
import { AnyvoCard } from '@/components/ui/AnyvoCard';
import { listMyShares, pawsNotifySetting } from '@/services/communityShareService';
import type { SharedItem } from './shareModel';
import { useShareT } from './shareI18n';
import { ShareCard } from './ShareCard';

/**
 * «Ich teile» → «Geteilte Erfolge»: alle eigenen, nicht zurückgezogenen Karten
 * mit «Nicht mehr teilen» im Menü, dazu der Schalter für die
 * Pfoten-Sammelmitteilung (Standard aus, E3).
 */
export function MySharedSuccesses({ refreshKey = 0, hideTitle = false }: { refreshKey?: number; hideTitle?: boolean }) {
  const t = useShareT();
  const [items, setItems] = useState<SharedItem[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [notify, setNotify] = useState<boolean | null>(null);
  const run = useRef(0);

  const load = useCallback(() => {
    const id = ++run.current;
    void Promise.all([listMyShares().catch(() => null), pawsNotifySetting().catch(() => null)]).then(([list, on]) => {
      if (id !== run.current) return;
      if (list) { setItems(list); setFailed(false); } else setFailed(true);
      setNotify(on);
    });
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  useEffect(() => { if (refreshKey) load(); }, [refreshKey, load]);
  useEffect(() => () => { run.current += 1; }, []);

  const toggle = async (next: boolean) => {
    setNotify(next);
    const saved = await pawsNotifySetting(next);
    setNotify(saved ?? !next);
  };

  // Ohne Server-Funktion (ältere Datenbank) bleibt der Abschnitt weg.
  if (failed && items === null) return null;

  return (
    <View style={s.wrap} testID="my-shared-successes">
      {hideTitle ? null : <Text style={s.label}>{t('mySharesTitle')}{items ? ` · ${items.length}` : ''}</Text>}
      {items === null ? <ActivityIndicator color={C.accent} />
        : failed ? <AnyvoCard><Text style={s.muted}>{t('mySharesLoadFailed')}</Text><AnyvoButton label={t('retry')} onPress={load} /></AnyvoCard>
        : items.length === 0 ? <AnyvoCard><Text style={s.muted}>{t('mySharesEmpty')}</Text></AnyvoCard>
        : items.map(item => (
          <ShareCard key={item.id} item={item}
            onChange={next => setItems(list => list && (next ? list.map(i => (i.id === item.id ? next : i)) : list.filter(i => i.id !== item.id)))} />
        ))}
      {notify !== null ? (
        <View style={s.switchRow}>
          <View style={{ flex: 1 }}>
            <Text style={s.switchTitle}>{t('pawsNotify')}</Text>
            <Text style={s.muted}>{t('pawsNotifySub')}</Text>
          </View>
          <Switch value={notify} onValueChange={v => { void toggle(v); }} accessibilityLabel={t('pawsNotify')} testID="paws-notify-switch" />
        </View>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { gap: 10 },
  label: { color: C.muted, fontSize: 12, fontWeight: '900', letterSpacing: 1.1, textTransform: 'uppercase', marginTop: 4 },
  muted: { color: C.muted, fontSize: 13, lineHeight: 19 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 },
  switchTitle: { color: C.white, fontSize: 15, fontWeight: '700' },
});
