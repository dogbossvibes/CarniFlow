import { useCallback, useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { C } from '@/constants/colors';
import i18n from '@/i18n/config';
import { abroadBlocked, hasLiveAbroad, MIN_QUERY, searchPlaces, type Place } from '@/features/web/geocode';
import { useAddressSearchT } from '@/features/address-search/i18n';
import { useWebT } from '@/features/web/webI18n';

/**
 * Ortssuche über der Geländekarte in der App (und im schmalen Browser), wie am Laptop: Beim Tippen
 * nur swisstopo, «Suchen» auf der Tastatur zusätzlich ausserhalb der Schweiz (OpenStreetMap).
 * Es geht nur der Suchbegriff hinaus.
 */
export function GroundPlaceSearch({ onPick }: { onPick: (place: Place) => void }) {
  const w = useWebT();
  const ta = useAddressSearchT();
  // Nach jeder Suche neu gelesen: Lehnt Geoapify ab (Tageslimit), gilt wieder «Suchen» für das Ausland.
  const [live, setLive] = useState(() => hasLiveAbroad() && !abroadBlocked());
  const [query, setQuery] = useState('');
  const [places, setPlaces] = useState<Place[]>([]);
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState<'none' | 'ch' | 'full'>('none');
  const [open, setOpen] = useState(false);

  const run = useCallback(async (q: string, full: boolean, signal?: AbortSignal) => {
    setSearching(true);
    const res = await searchPlaces(q, { full, lang: i18n.language || 'de', signal, app: Platform.OS !== 'web' });
    if (signal?.aborted) return;
    setPlaces(res); setSearching(false); setSearched(full ? 'full' : 'ch');
    setLive(hasLiveAbroad() && !abroadBlocked());
  }, []);
  useEffect(() => {
    if (query.trim().length < MIN_QUERY) return;
    const ctrl = new AbortController();
    const timer = setTimeout(() => { void run(query, false, ctrl.signal); }, 300);
    return () => { clearTimeout(timer); ctrl.abort(); };
  }, [query, run]);

  const short = query.trim().length < MIN_QUERY;
  const show = open && !short;
  return (
    <View style={s.wrap}>
      <TextInput style={s.input} value={query} placeholder={w('gsSearch')} placeholderTextColor={C.trackTextMut}
        accessibilityLabel={w('gsSearch')} returnKeyType="search" autoCorrect={false} testID="ground-place-search"
        onChangeText={v => { setQuery(v); setOpen(true); if (v.trim().length < MIN_QUERY) { setPlaces([]); setSearched('none'); } }}
        onSubmitEditing={() => { if (!short) { setOpen(true); void run(query, true); } }} />
      {show ? (
        <View style={s.list} accessibilityRole="list">
          {searching && !places.length ? <Text style={s.muted}>{w('gsSearching')}</Text> : null}
          {places.map(pl => (
            <Pressable key={pl.id} accessibilityRole="button" style={s.item} testID={`ground-place-${pl.id}`}
              onPress={() => { setOpen(false); setQuery(pl.label); onPick(pl); }}>
              <Text style={s.label} numberOfLines={1}>{pl.label}</Text>
              {pl.detail ? <Text style={s.muted} numberOfLines={1}>{pl.detail}</Text> : null}
            </Pressable>
          ))}
          {!searching && searched !== 'none' && !places.length ? <Text style={s.muted}>{live ? ta('noHit') : w('gsNoHitApp')}</Text> : null}
          {searched === 'ch' && places.length && !live ? <Text style={s.muted}>{w('gsSearchMoreApp')}</Text> : null}
          {places.some(pl => pl.source === 'geoapify') ? <Text style={s.muted}>{ta('srcGeoapify')}</Text> : null}
          {places.some(pl => pl.source === 'osm') ? <Text style={s.muted}>{w('gsOsm')}</Text> : null}
        </View>
      ) : null}
    </View>
  );
}
const s = StyleSheet.create({
  wrap: { gap: 6 },
  input: { minHeight: 48, backgroundColor: C.trackCardAlt, borderRadius: 12, borderWidth: 1, borderColor: C.border, paddingHorizontal: 12, color: C.white, fontSize: 15 },
  list: { backgroundColor: C.trackCardAlt, borderRadius: 12, borderWidth: 1, borderColor: C.border, paddingVertical: 4 },
  item: { minHeight: 48, paddingHorizontal: 12, paddingVertical: 8, justifyContent: 'center' },
  label: { color: C.white, fontSize: 15 },
  muted: { color: C.trackTextMut, fontSize: 12.5, paddingHorizontal: 12, paddingVertical: 6 },
});
