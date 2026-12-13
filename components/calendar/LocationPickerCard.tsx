import { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import * as Location from 'expo-location';
import { Ionicons } from '@expo/vector-icons';
import { C } from '@/constants/colors';
import { RNMaps, MAPS_AVAILABLE } from '@/components/tracking/TrackMap';
import { SoftBoundary } from '@/components/ui/SoftBoundary';
import { tapHaptic } from '@/lib/haptics';
import { AddressInput } from '@/features/address-search/AddressInput';
import { useAddressSearchT } from '@/features/address-search/i18n';

const ACCENT = '#00F5D4';

export function LocationPickerCard({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [loading, setLoading] = useState(false);
  const ta = useAddressSearchT();

  const useCurrent = async () => {
    tapHaptic();
    setLoading(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') { setLoading(false); return; }
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const { latitude, longitude } = pos.coords;
      setCoords({ lat: latitude, lng: longitude });
      const geo = await Location.reverseGeocodeAsync({ latitude, longitude });
      const place = geo[0];
      const name = place?.city ?? place?.district ?? place?.subregion ?? '';
      if (name) onChange(name);
    } catch { /* ignore */ }
    setLoading(false);
  };

  return (
    <View>
      <View style={s.searchRow}>
        <View style={s.flex}>
          <AddressInput style={s.inputBox} value={value} onChangeText={onChange}
            placeholder={ta('placeholderMap')} placeholderTextColor={C.subtle} accessibilityLabel={ta('placeholderMap')}
            testID="event-location" onPickPlace={pl => setCoords({ lat: pl.lat, lng: pl.lng })} />
        </View>
        <TouchableOpacity style={s.gpsBtn} onPress={useCurrent} activeOpacity={0.8} disabled={loading}>
          {loading ? <ActivityIndicator size="small" color={ACCENT} /> : <Ionicons name="navigate" size={18} color={ACCENT} />}
        </TouchableOpacity>
      </View>

      {coords && (
        <View style={s.mapCard}>
          {MAPS_AVAILABLE && RNMaps ? (
            <SoftBoundary fallback={<View style={s.mapFallback}><Ionicons name="location" size={20} color={ACCENT} /></View>}>
              <RNMaps.default showsScale={false}
                provider={RNMaps.PROVIDER_DEFAULT}
                style={StyleSheet.absoluteFill}
                pointerEvents="none"
                initialRegion={{ latitude: coords.lat, longitude: coords.lng, latitudeDelta: 0.01, longitudeDelta: 0.01 }}
              >
                <RNMaps.Marker coordinate={{ latitude: coords.lat, longitude: coords.lng }} pinColor={ACCENT} />
              </RNMaps.default>
            </SoftBoundary>
          ) : (
            <View style={s.mapFallback}>
              <Ionicons name="location" size={20} color={ACCENT} />
              <Text style={s.mapTxt}>{value || 'Standort gesetzt'}</Text>
            </View>
          )}
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  searchRow: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  flex:      { flex: 1 },
  inputBox:  { backgroundColor: C.input, borderRadius: 12, borderWidth: 1, borderColor: C.border, paddingHorizontal: 12, paddingVertical: 12, color: C.white, fontSize: 15, minHeight: 48 },
  gpsBtn:    { width: 48, height: 48, borderRadius: 12, borderWidth: 1, borderColor: `${ACCENT}55`, backgroundColor: 'rgba(0,245,212,0.1)', alignItems: 'center', justifyContent: 'center' },
  mapCard:   { height: 120, borderRadius: 20, overflow: 'hidden', marginTop: 12, borderWidth: 1, borderColor: C.border, backgroundColor: '#0A0A10' },
  mapFallback:{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', gap: 6, flexDirection: 'row' },
  mapTxt:    { fontSize: 13, color: C.white, fontWeight: '600' },
});
