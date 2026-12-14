import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, Text } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { C } from '@/constants/colors';
import { AnyvoButton } from '@/components/ui/AnyvoButton';
import { AnyvoCard } from '@/components/ui/AnyvoCard';
import { ContactScreenHeader } from '@/features/contacts/ContactScreenHeader';
import { contactStyles as cs } from '@/features/contacts/contactStyles';
import { ShareCard } from '@/features/community/ShareCard';
import { useShareT } from '@/features/community/shareI18n';
import type { SharedItem } from '@/features/community/shareModel';
import { listNews, markNewsSeen } from '@/services/communityShareService';
import { STACK_SCREEN_EDGES } from '@/lib/safeAreaEdges';

const PAGE = 20;

// Alle Neuigkeiten: geteilte Erfolge von Kontakten und aus den eigenen Gruppen.
// Öffnen setzt den Zähler in Anyvis zurück. Keine Kommentare (Nicht-Ziel V1).
export default function CommunityNewsScreen() {
  const t = useShareT();
  const [items, setItems] = useState<SharedItem[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const load = useCallback(async (before?: string) => {
    setLoading(true);
    const page = await listNews(before ?? null, PAGE).catch(() => null);
    if (!alive.current) return;
    setLoading(false);
    if (!page) { setFailed(true); return; }
    setFailed(false);
    setMore(page.items.length >= PAGE);
    setItems(prev => (before && prev ? [...prev, ...page.items.filter(i => !prev.some(p => p.id === i.id))] : page.items));
    if (!before) void markNewsSeen().catch(() => undefined);
  }, []);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const update = (id: string, next: SharedItem | null) =>
    setItems(list => list && (next ? list.map(i => (i.id === id ? next : i)) : list.filter(i => i.id !== id)));

  return (
    <SafeAreaView edges={STACK_SCREEN_EDGES} style={cs.root}>
      <ContactScreenHeader title={t('newsAll')} />
      <ScrollView contentContainerStyle={cs.scroll}
        refreshControl={<RefreshControl refreshing={loading && !!items} onRefresh={() => { void load(); }} tintColor={C.trackPrimary} />}>
        {items === null ? (
          failed ? <AnyvoCard><Text style={cs.body}>{t('newsLoadFailed')}</Text><AnyvoButton label={t('retry')} onPress={() => { void load(); }} /></AnyvoCard>
            : <ActivityIndicator color={C.trackPrimary} />
        ) : items.length === 0 ? (
          <AnyvoCard><Text style={cs.body}>{t('newsEmpty')}</Text></AnyvoCard>
        ) : (
          items.map(item => <ShareCard key={item.id} item={item} onChange={next => update(item.id, next)} />)
        )}
        {items && more ? (
          <AnyvoButton variant="secondary" label={t('more')} loading={loading}
            onPress={() => { const last = items[items.length - 1]; if (last) void load(last.createdAt); }} />
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}
