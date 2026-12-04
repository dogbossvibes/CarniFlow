import { useCallback, useRef, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { C } from '@/constants/colors';
import { listNews } from '@/services/communityShareService';
import { NEWS_PREVIEW, badgeText, type ShareFeed, type SharedItem } from './shareModel';
import { useShareT } from './shareI18n';
import { ShareCard } from './ShareCard';

/**
 * «Neuigkeiten» oben in Anyvis (Mockup 3): höchstens drei Karten, Zähler für
 * neue Karten, «Alle anzeigen». Ohne Karten und ohne Fehler bleibt der
 * Abschnitt unsichtbar, damit Anyvis für alle ohne geteilte Erfolge gleich bleibt.
 */
export function NewsSection({ refreshKey = 0 }: { refreshKey?: number }) {
  const t = useShareT();
  const router = useRouter();
  const [feed, setFeed] = useState<ShareFeed | null>(null);
  const generation = useRef(0);

  const load = useCallback(async () => {
    const current = ++generation.current;
    const next = await listNews(null, NEWS_PREVIEW).catch(() => null);
    if (current !== generation.current) return;
    // Fehler (z. B. Funktion noch nicht auf dem Server): letzten Stand behalten.
    if (next) setFeed(next);
  }, []);

  useFocusEffect(useCallback(() => {
    void load();
    return () => { generation.current++; };
  // refreshKey: Anyvis lädt beim Ziehen neu.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load, refreshKey]));

  if (!feed || feed.items.length === 0) return null;
  const update = (id: string, next: SharedItem | null) => setFeed(f => f && ({
    ...f, items: next ? f.items.map(i => (i.id === id ? next : i)) : f.items.filter(i => i.id !== id),
  }));
  const fresh = badgeText(feed.unseen);

  return (
    <View style={s.wrap} testID="connect-news">
      <View style={s.head}>
        <Text style={s.section} accessibilityRole="header">{t('news').toUpperCase()}</Text>
        {fresh ? <View style={s.badge} accessible accessibilityLabel={t('newsNew', { count: feed.unseen })}>
          <Text style={s.badgeTxt}>{fresh}</Text></View> : null}
      </View>
      {feed.items.slice(0, NEWS_PREVIEW).map(item => (
        <ShareCard key={item.id} item={item} compact onChange={next => update(item.id, next)} />
      ))}
      <TouchableOpacity style={s.all} onPress={() => router.push('/community/news' as never)}
        accessibilityRole="button" testID="connect-news-all">
        <Text style={s.allTxt}>{t('newsAll')}</Text>
        <Ionicons name="chevron-forward" size={16} color={C.trackPrimary} />
      </TouchableOpacity>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { gap: 8 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6 },
  section: { color: C.trackTextMut, fontSize: 11, fontWeight: '800', letterSpacing: 1.6 },
  badge: { minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 6, backgroundColor: C.trackPrimary, alignItems: 'center', justifyContent: 'center' },
  badgeTxt: { color: '#04110F', fontSize: 11, fontWeight: '900' },
  all: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, minHeight: 40 },
  allTxt: { color: C.trackPrimary, fontSize: 13, fontWeight: '800' },
});
