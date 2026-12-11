import { Modal, Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { C } from '@/constants/colors';
import { useZughundT, type ZughundKey } from './i18n';

// Blatt «Welches Geschirr?» (ⓘ neben «Geschirr» beim Start). Nur Text, keine Daten.
// Dieselben Texte erscheinen im Hilfe-Center (app/help.tsx).

export const HARNESS_TYPES: readonly { id: 'x' | 'h' | 'v' | 'y'; title: ZughundKey; body: ZughundKey; example?: ZughundKey; path: string }[] = [
  { id: 'x', title: 'harnessXTitle', body: 'harnessX', path: 'M20 4v8M8 12l24 34M32 12L8 46' },
  { id: 'h', title: 'harnessHTitle', body: 'harnessH', path: 'M12 6v40M28 6v40M12 26h16' },
  { id: 'v', title: 'harnessVTitle', body: 'harnessV', path: 'M8 6l12 22M32 6L20 28v18' },
  { id: 'y', title: 'harnessYTitle', body: 'harnessY', example: 'harnessYExample', path: 'M8 6l12 16M32 6L20 22v14' },
];

export function HarnessInfoSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const t = useZughundT();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={s.dim} onPress={onClose} accessibilityRole="button" accessibilityLabel={t('close')} />
      <View style={[s.sheet, { paddingBottom: insets.bottom + 16 }]} testID="zughund-harness-info">
        <View style={s.grab} />
        <Text style={s.title} accessibilityRole="header">{t('harnessInfoTitle')}</Text>
        <Text style={s.sub}>{t('harnessInfoSub')}</Text>
        <ScrollView contentContainerStyle={{ gap: 8, paddingBottom: 8 }}>
          {HARNESS_TYPES.map(h => (
            <View key={h.id} style={s.card} accessible accessibilityLabel={`${t(h.title)}. ${h.example ? `${t(h.example)}. ` : ''}${t(h.body)}`}>
              <Svg width={40} height={52} viewBox="0 0 40 52">
                <Path d={h.path} stroke={C.accent} strokeWidth={3} fill="none" strokeLinecap="round" strokeLinejoin="round" />
              </Svg>
              <View style={{ flex: 1 }}>
                <Text style={s.cardTitle}>{t(h.title)}</Text>
                {h.example ? <Text style={s.example}>{t(h.example)}</Text> : null}
                <Text style={s.body}>{t(h.body)}</Text>
              </View>
            </View>
          ))}
        </ScrollView>
        <TouchableOpacity accessibilityRole="button" onPress={onClose} style={s.close} testID="zughund-harness-info-close">
          <Text style={s.closeText}>{t('close')}</Text>
        </TouchableOpacity>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  dim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)' },
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, maxHeight: '86%', backgroundColor: '#0f1413', borderTopLeftRadius: 26, borderTopRightRadius: 26, borderTopWidth: 1, borderColor: '#2a3331', paddingHorizontal: 16, paddingTop: 10 },
  grab: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: '#3a4442', marginBottom: 12 },
  title: { color: C.white, fontSize: 19, fontWeight: '800' },
  sub: { color: C.textMuted, fontSize: 13, marginTop: 2, marginBottom: 10, lineHeight: 18 },
  card: { flexDirection: 'row', gap: 12, borderWidth: 1, borderColor: '#232a28', borderRadius: 14, padding: 12 },
  cardTitle: { color: C.white, fontSize: 15, fontWeight: '800' },
  example: { color: C.accent, fontSize: 12, fontWeight: '700', marginTop: 1 },
  body: { color: '#c3d3cf', fontSize: 13, lineHeight: 19, marginTop: 3 },
  close: { minHeight: 48, borderRadius: 24, borderWidth: 1, borderColor: C.border, alignItems: 'center', justifyContent: 'center', marginTop: 8 },
  closeText: { color: C.white, fontSize: 15, fontWeight: '800' },
});
