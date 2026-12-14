import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { C } from '@/constants/colors';
import { hasLiveAbroad, type Place } from '@/features/web/geocode';
import type { AddressSearchT } from './i18n';

/** Vorschlagsliste unter einem Suchfeld, mit Quellenangabe (swisstopo, OpenStreetMap, Geoapify). */
export function SuggestionList({ places, searching, searched, onPick, keepText, onKeep, t, testID, abroadLive }: {
  places: Place[];
  searching: boolean;
  searched: 'none' | 'typed' | 'full';
  onPick: (place: Place) => void;
  /** Formulare: Zeile «so übernehmen» schliesst die Liste und lässt den getippten Text stehen. */
  keepText?: string;
  onKeep?: () => void;
  t: AddressSearchT;
  testID?: string;
  /** Ob das Ausland beim Tippen mitsucht. Ohne Angabe: ob ein Geoapify-Schlüssel da ist. */
  abroadLive?: boolean;
}) {
  const live = abroadLive ?? hasLiveAbroad();
  const sources = [
    places.some(p => p.source === 'swisstopo') ? t('srcCh') : null,
    places.some(p => p.source === 'geoapify') ? t('srcGeoapify') : null,
    places.some(p => p.source === 'osm') ? t('srcOsm') : null,
  ].filter(Boolean).join(' · ');
  const nothing = !searching && searched !== 'none' && !places.length;
  return (
    <View style={s.list} accessibilityRole="list" accessibilityLabel={t('suggestions')} testID={testID}>
      {searching && !places.length ? <Text style={s.muted}>{t('searching')}</Text> : null}
      {places.map(pl => (
        <Pressable key={pl.id} accessibilityRole="button" accessibilityLabel={[pl.label, pl.detail].filter(Boolean).join(', ')}
          style={({ pressed }) => [s.item, pressed && s.pressed]} testID={`address-suggestion-${pl.id}`} onPress={() => onPick(pl)}>
          <View style={s.icon}><Ionicons name={pl.kind === 'address' ? 'home-outline' : 'location-outline'} size={15} color={C.accent} /></View>
          <View style={s.flex}>
            <Text style={s.label} numberOfLines={1}>{pl.label}</Text>
            {pl.detail ? <Text style={s.detail} numberOfLines={1}>{pl.detail}</Text> : null}
          </View>
        </Pressable>
      ))}
      {keepText && onKeep ? (
        <Pressable accessibilityRole="button" style={({ pressed }) => [s.item, pressed && s.pressed]} onPress={onKeep} testID="address-keep-typed">
          <View style={[s.icon, s.iconPlain]}><Ionicons name="create-outline" size={15} color={C.white} /></View>
          <View style={s.flex}>
            <Text style={s.label} numberOfLines={1}>{t('keepTyped')}</Text>
            <Text style={s.detail} numberOfLines={1}>{`«${keepText}»`}</Text>
          </View>
        </Pressable>
      ) : null}
      {nothing ? <Text style={s.muted}>{live || searched === 'full' ? t('noHit') : t('noHitMore')}</Text> : null}
      {!live && searched === 'typed' && places.length ? <Text style={s.muted}>{t('moreAbroad')}</Text> : null}
      {sources ? <Text style={s.source}>{sources}</Text> : null}
    </View>
  );
}

const s = StyleSheet.create({
  list: { backgroundColor: '#151b1d', borderRadius: 12, borderWidth: 1, borderColor: '#263033', paddingVertical: 2, overflow: 'hidden' },
  item: { minHeight: 52, paddingHorizontal: 12, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#263033' },
  pressed: { backgroundColor: 'rgba(255,255,255,0.06)' },
  icon: { width: 30, height: 30, borderRadius: 15, backgroundColor: 'rgba(0,255,204,0.14)', alignItems: 'center', justifyContent: 'center' },
  iconPlain: { backgroundColor: 'rgba(255,255,255,0.08)' },
  flex: { flex: 1 },
  label: { color: C.white, fontSize: 15, fontWeight: '700' },
  detail: { color: '#9fb3ad', fontSize: 12.5, marginTop: 1 },
  muted: { color: '#9fb3ad', fontSize: 12.5, paddingHorizontal: 12, paddingVertical: 8 },
  source: { color: '#8fa29d', fontSize: 10.5, paddingHorizontal: 12, paddingVertical: 6 },
});
