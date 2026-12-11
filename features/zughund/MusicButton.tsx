import { memo, useEffect, useState } from 'react';
import { Alert, Modal, Pressable, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { C } from '@/constants/colors';
import { Glass } from '@/components/ui/Glass';
import { hapticTap } from '@/features/tracking/utils/haptics';
import { useZughundT } from './i18n';
import { getMusicApp, MUSIC_APPS, openMusicApp, setMusicApp, type MusicAppId } from './music';

// Runder Musik-Knopf in der Knopfspalte der Live-Karte (Stufe 1).
// Antippen öffnet die zuletzt gewählte Musik-App; beim ersten Mal oder lange
// gedrückt erscheint die Auswahl. Die Aufnahme läuft im Hintergrund weiter.

export const MusicButton = memo(function MusicButton() {
  const t = useZughundT();
  const insets = useSafeAreaInsets();
  const [app, setApp] = useState<MusicAppId | null>(null);
  const [picking, setPicking] = useState(false);

  useEffect(() => {
    let alive = true;
    void getMusicApp().then(v => { if (alive) setApp(v); });
    return () => { alive = false; };
  }, []);

  const open = async (id: MusicAppId) => {
    const ok = await openMusicApp(id);
    if (!ok) Alert.alert(t('musicFailed'));
  };
  const choose = (id: MusicAppId) => {
    setPicking(false);
    setApp(id);
    void setMusicApp(id);
    void open(id);
  };

  const current = MUSIC_APPS.find(a => a.id === app);
  return (
    <>
      <TouchableOpacity
        testID="zughund-music"
        accessibilityRole="button"
        accessibilityLabel={current ? `${t('musicButton')}: ${current.name}` : t('musicButton')}
        accessibilityHint={t('musicChange')}
        onPress={() => { hapticTap(); if (app) void open(app); else setPicking(true); }}
        onLongPress={() => { hapticTap(); setPicking(true); }}
        activeOpacity={0.75}
        style={s.btn}
      >
        <Glass style={StyleSheet.absoluteFill} interactive fallbackStyle={s.btnFallback} />
        <Ionicons name="musical-notes" size={19} color={current?.color ?? '#fff'} />
      </TouchableOpacity>

      <Modal visible={picking} transparent animationType="fade" onRequestClose={() => setPicking(false)}>
        <Pressable style={s.dim} onPress={() => setPicking(false)} accessibilityRole="button" accessibilityLabel={t('close')} />
        <View style={[s.sheet, { paddingBottom: insets.bottom + 14 }]} testID="zughund-music-pick">
          <Text style={s.title} accessibilityRole="header">{t('musicPick')}</Text>
          {MUSIC_APPS.map(a => (
            <TouchableOpacity key={a.id} testID={`zughund-music-${a.id}`} accessibilityRole="button"
              accessibilityState={{ selected: a.id === app }} onPress={() => choose(a.id)} style={s.row}>
              <View style={[s.dot, { backgroundColor: a.color }]} />
              <Text style={s.rowText}>{a.name}</Text>
              {a.id === app && <Ionicons name="checkmark" size={18} color={C.accent} />}
            </TouchableOpacity>
          ))}
        </View>
      </Modal>
    </>
  );
});

const s = StyleSheet.create({
  btn: { width: 46, height: 46, borderRadius: 23, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  btnFallback: { backgroundColor: 'rgba(16,20,21,0.86)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)', borderRadius: 23 },
  dim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)' },
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: '#0f1413', borderTopLeftRadius: 24, borderTopRightRadius: 24, borderTopWidth: 1, borderColor: '#2a3331', paddingHorizontal: 16, paddingTop: 16, gap: 6 },
  title: { color: C.white, fontSize: 17, fontWeight: '800', marginBottom: 4 },
  row: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderColor: '#232a28', borderRadius: 14, paddingHorizontal: 14 },
  dot: { width: 14, height: 14, borderRadius: 7 },
  rowText: { flex: 1, color: C.white, fontSize: 15, fontWeight: '700' },
});
