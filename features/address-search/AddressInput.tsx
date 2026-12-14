import { useState } from 'react';
import { TextInput, View, type StyleProp, type TextStyle } from 'react-native';
import type { Place } from '@/features/web/geocode';
import { useAddressSearchT } from './i18n';
import { SuggestionList } from './SuggestionList';
import { BLUR_CLOSE_MS, useAddressSuggestions, useLater } from './useAddressSuggestions';

/**
 * Textfeld für Adresse, Treffpunkt oder Ort, mit Vorschlägen beim Tippen. Freies Tippen bleibt
 * möglich; ein Vorschlag setzt nur den Text («Strasse Nr, PLZ Ort»). Gespeichert wird wie bisher
 * nur der Text, keine Koordinaten. mode «locality» schlägt nur Orte und PLZ vor (öffentliche Profile).
 */
export function AddressInput({ value, onChangeText, mode = 'address', maxLength, style, placeholder, placeholderTextColor,
  accessibilityLabel, testID, onPickPlace }: {
  value: string;
  onChangeText: (v: string) => void;
  mode?: 'address' | 'locality';
  maxLength?: number;
  style?: StyleProp<TextStyle>;
  placeholder?: string;
  placeholderTextColor?: string;
  accessibilityLabel?: string;
  testID?: string;
  /** Optional: gewählter Vorschlag mit Koordinaten (z. B. Kartenvorschau im Kalender). */
  onPickPlace?: (place: Place) => void;
}) {
  const t = useAddressSearchT();
  const [typed, setTyped] = useState(false);
  const [focused, setFocused] = useState(false);
  // Nach «Suchen» schliesst die Tastatur (Feld verliert den Fokus); die Treffer bleiben trotzdem sichtbar.
  const [held, setHeld] = useState(false);
  // Liste kurz nach dem Fokusverlust schliessen, damit ein Tipp auf einen Vorschlag noch ankommt.
  const blur = useLater(BLUR_CLOSE_MS);
  const { places, searching, searched, short, searchFull, abroadLive } = useAddressSuggestions(value, mode, typed);
  // Nur den Vorschlag kürzen; getippter Text läuft wie bisher über maxLength des Feldes, damit ein
  // längerer, schon gespeicherter Wert beim Bearbeiten nicht abgeschnitten wird.
  const cut = (v: string) => (maxLength ? v.slice(0, maxLength) : v);
  const show = typed && (focused || held) && !short && (searching || searched !== 'none');

  const pick = (pl: Place) => {
    setTyped(false); setHeld(false);
    onChangeText(cut(pl.text ?? pl.label));
    onPickPlace?.(pl);
  };
  return (
    <View style={{ gap: 6 }}>
      <TextInput style={style} value={value} placeholder={placeholder} placeholderTextColor={placeholderTextColor}
        accessibilityLabel={accessibilityLabel} testID={testID} maxLength={maxLength} autoCorrect={false}
        textContentType={mode === 'locality' ? 'addressCity' : 'fullStreetAddress'} returnKeyType="search" submitBehavior="submit"
        onFocus={() => { blur.cancel(); setFocused(true); }} onBlur={() => blur.later(() => setFocused(false))}
        onChangeText={v => { setTyped(true); setHeld(false); onChangeText(v); }}
        onSubmitEditing={() => { if (typed) { setHeld(true); searchFull(); } }} />
      {show ? (
        <SuggestionList places={places} searching={searching} searched={searched} onPick={pick} t={t} abroadLive={abroadLive}
          keepText={value.trim()} onKeep={() => { setTyped(false); setHeld(false); }} testID={testID ? `${testID}-suggestions` : undefined} />
      ) : null}
    </View>
  );
}
