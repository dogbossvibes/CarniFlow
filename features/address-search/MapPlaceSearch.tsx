import { useState } from 'react';
import { Keyboard, Pressable, StyleSheet, TextInput, View, type StyleProp, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { C } from '@/constants/colors';
import type { Place } from '@/features/web/geocode';
import { useAddressSearchT } from './i18n';
import { SuggestionList } from './SuggestionList';
import { BLUR_CLOSE_MS, useAddressSuggestions, useLater } from './useAddressSuggestions';

/**
 * Suchfeld über einer Karte: Adresse, PLZ, Ort oder Flurname tippen, Vorschlag antippen, die Karte
 * springt hin (onPick). Die Suche wird nirgends gespeichert und nicht geteilt.
 */
export function MapPlaceSearch({ onPick, onClear, style, overlay = true, testID = 'map-place-search' }: {
  onPick: (place: Place) => void;
  onClear?: () => void;
  style?: StyleProp<ViewStyle>;
  /** true = schwebt glasig über der Karte, false = normales Feld über einer Karte im Formular. */
  overlay?: boolean;
  testID?: string;
}) {
  const t = useAddressSearchT();
  const [query, setQuery] = useState('');
  const [typed, setTyped] = useState(false);
  const [focused, setFocused] = useState(false);
  // Nach «Suchen» schliesst die Tastatur (Feld verliert den Fokus); die Treffer bleiben trotzdem sichtbar.
  const [held, setHeld] = useState(false);
  // Liste kurz nach dem Fokusverlust schliessen, damit ein Tipp auf einen Vorschlag noch ankommt.
  const blur = useLater(BLUR_CLOSE_MS);
  const { places, searching, searched, short, searchFull, abroadLive } = useAddressSuggestions(query, 'map', typed);
  const show = typed && (focused || held) && !short && (searching || searched !== 'none');

  return (
    <View style={[{ gap: 6 }, style]} pointerEvents="box-none">
      <View style={[s.field, overlay ? s.glass : s.plain]}>
        <Ionicons name="search" size={17} color={C.accent} />
        <TextInput style={s.input} value={query} placeholder={t('placeholderMap')} placeholderTextColor="#9fb3ad"
          accessibilityLabel={t('placeholderMap')} testID={testID} autoCorrect={false} returnKeyType="search" submitBehavior="submit"
          textContentType="fullStreetAddress" selectionColor={C.accent}
          onFocus={() => { blur.cancel(); setFocused(true); }} onBlur={() => blur.later(() => setFocused(false))}
          onChangeText={v => { setQuery(v.slice(0, 100)); setTyped(true); setHeld(false); }}
          onSubmitEditing={() => { if (typed) { setHeld(true); searchFull(); } }} />
        {query ? (
          <Pressable accessibilityRole="button" accessibilityLabel={t('clear')} hitSlop={10} testID={`${testID}-clear`}
            onPress={() => { setQuery(''); setTyped(false); setHeld(false); onClear?.(); }}>
            <Ionicons name="close-circle" size={18} color="#9fb3ad" />
          </Pressable>
        ) : null}
      </View>
      {show ? (
        <SuggestionList places={places} searching={searching} searched={searched} t={t} testID={`${testID}-suggestions`} abroadLive={abroadLive}
          onPick={pl => { setTyped(false); setHeld(false); setQuery(pl.text ?? pl.label); Keyboard.dismiss(); onPick(pl); }} />
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  field: { minHeight: 48, borderRadius: 14, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 9, borderWidth: 1 },
  glass: { backgroundColor: 'rgba(12,16,17,0.86)', borderColor: 'rgba(255,255,255,0.18)' },
  plain: { backgroundColor: C.cardAlt, borderColor: C.border },
  input: { flex: 1, color: C.white, fontSize: 15, paddingVertical: 10 },
});
