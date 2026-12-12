import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, Linking, Modal, Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View, useWindowDimensions,
  type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewInstance,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { C } from '@/constants/colors';

// Chat-Bild im Vollbild (Gruppen-/Vereinschat und 1:1-Chat): wischen zwischen
// mehreren Bildern, auf dem iPhone mit zwei Fingern zoomen.
// «Speichern / Teilen» öffnet das Teilen-Fenster des Systems; dort gibt es auf dem
// iPhone «Bild sichern», auf Android z. B. «In Fotos speichern» oder «Dateien».
// (Direkt in die Fotomediathek speichern braucht eine Berechtigung im nativen Build.)

export interface ViewerImage { key: string; url: string | null; w?: number; h?: number }

export interface ChatImageViewerLabels {
  close: string; share: string; report: string; shareFailed: string; loadFailed: string;
  /** «Bild 1 von 3» für Bildschirmleser. */
  position: (n: number, total: number) => string;
}

export function ChatImageViewer({
  visible, images, startIndex = 0, title, subtitle, caption, labels, onClose, onReport,
}: {
  visible: boolean;
  images: readonly ViewerImage[];
  startIndex?: number;
  title?: string;
  subtitle?: string;
  caption?: string | null;
  labels: ChatImageViewerLabels;
  onClose: () => void;
  /** Fehlt für eigene Bilder: dann kein «Melden». */
  onReport?: () => void;
}) {
  const { width, height } = useWindowDimensions();
  const [index, setIndex] = useState(startIndex);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const pager = useRef<ScrollViewInstance>(null);

  // Nach dem Öffnen zur angetippten Seite springen (Android kennt contentOffset nicht).
  // Die aufrufende Seite zeigt den Viewer nur bei Bedarf und mit eigenem key,
  // daher startet der Zustand bei jedem Öffnen neu.
  useEffect(() => {
    if (!visible) return;
    const t = setTimeout(() => pager.current?.scrollTo({ x: startIndex * width, animated: false }), 0);
    return () => clearTimeout(t);
  }, [visible, startIndex, width]);

  const onScrollEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const next = Math.round(e.nativeEvent.contentOffset.x / Math.max(1, width));
    if (next !== index) { setIndex(Math.max(0, Math.min(images.length - 1, next))); setNote(null); }
  };

  const current = images[index];
  const share = async () => {
    if (!current?.url || busy) return;
    setNote(null);
    if (Platform.OS === 'web') { void Linking.openURL(current.url).catch(() => setNote(labels.shareFailed)); return; }
    setBusy(true);
    try {
      if (!FileSystem.cacheDirectory || !(await Sharing.isAvailableAsync())) throw new Error('unavailable');
      const local = `${FileSystem.cacheDirectory}ANYVO-Bild-${Date.now()}.jpg`;
      const res = await FileSystem.downloadAsync(current.url, local);
      if (res.status !== 200) throw new Error('download');
      await Sharing.shareAsync(res.uri, { mimeType: 'image/jpeg', UTI: 'public.jpeg', dialogTitle: labels.share });
    } catch {
      setNote(labels.shareFailed);
    } finally {
      setBusy(false);
    }
  };

  const areaH = Math.max(200, height - 260);
  return (
    <Modal visible={visible} animationType="fade" onRequestClose={onClose} presentationStyle="fullScreen" statusBarTranslucent>
      <View style={s.root} testID="chat-image-viewer">
        <SafeAreaView edges={['top']}>
          <View style={s.head}>
            <TouchableOpacity style={s.close} onPress={onClose} hitSlop={8} accessibilityRole="button" accessibilityLabel={labels.close}
              testID="chat-image-viewer-close">
              <Ionicons name="close" size={22} color={C.white} />
            </TouchableOpacity>
            <View style={s.headText}>
              {title ? <Text style={s.title} numberOfLines={1}>{title}</Text> : null}
              {subtitle ? <Text style={s.sub} numberOfLines={1}>{subtitle}</Text> : null}
            </View>
            {images.length > 1 ? (
              <Text style={s.count} accessibilityLabel={labels.position(index + 1, images.length)}>{`${index + 1} / ${images.length}`}</Text>
            ) : null}
          </View>
        </SafeAreaView>

        <ScrollView ref={pager} horizontal pagingEnabled showsHorizontalScrollIndicator={false} onMomentumScrollEnd={onScrollEnd}
          style={s.flex} contentOffset={{ x: startIndex * width, y: 0 }}>
          {images.map((img, i) => (
            <ScrollView key={img.key} style={{ width, height: areaH }} contentContainerStyle={s.page}
              maximumZoomScale={3} minimumZoomScale={1} centerContent bouncesZoom
              showsHorizontalScrollIndicator={false} showsVerticalScrollIndicator={false}>
              {img.url ? (
                <Image source={{ uri: img.url }} style={{ width, height: areaH }} contentFit="contain"
                  accessibilityLabel={labels.position(i + 1, images.length)} />
              ) : (
                <View style={[s.missing, { width, height: areaH }]}>
                  <Ionicons name="image-outline" size={34} color={C.muted} />
                  <Text style={s.missingTxt}>{labels.loadFailed}</Text>
                </View>
              )}
            </ScrollView>
          ))}
        </ScrollView>

        {caption ? <Text style={s.caption} numberOfLines={4}>{caption}</Text> : null}
        {note ? <Text style={s.note} accessibilityRole="alert">{note}</Text> : null}
        <SafeAreaView edges={['bottom']}>
          <View style={s.bar}>
            <TouchableOpacity style={s.btn} onPress={() => { void share(); }} disabled={!current?.url || busy}
              accessibilityRole="button" accessibilityLabel={labels.share} testID="chat-image-viewer-share">
              <View style={s.btnIcon}>{busy ? <ActivityIndicator color={C.white} /> : <Ionicons name="share-outline" size={21} color={C.white} />}</View>
              <Text style={s.btnTxt}>{labels.share}</Text>
            </TouchableOpacity>
            {onReport ? (
              <TouchableOpacity style={s.btn} onPress={onReport} accessibilityRole="button" accessibilityLabel={labels.report}
                testID="chat-image-viewer-report">
                <View style={s.btnIcon}><Ionicons name="flag-outline" size={20} color={C.danger} /></View>
                <Text style={s.btnTxt}>{labels.report}</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  flex: { flex: 1 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 10 },
  close: { width: 44, height: 44, borderRadius: 12, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center' },
  headText: { flex: 1 },
  title: { color: C.white, fontSize: 15, fontWeight: '800' },
  sub: { color: C.textMuted, fontSize: 12, marginTop: 2 },
  count: { color: C.textMuted, fontSize: 12, backgroundColor: C.card, borderRadius: 10, paddingHorizontal: 9, paddingVertical: 3, overflow: 'hidden' },
  page: { alignItems: 'center', justifyContent: 'center', flexGrow: 1 },
  missing: { alignItems: 'center', justifyContent: 'center', gap: 8 },
  missingTxt: { color: C.textMuted, fontSize: 13 },
  caption: { color: '#ddd', fontSize: 15, lineHeight: 21, paddingHorizontal: 18, paddingTop: 10 },
  note: { color: C.danger, fontSize: 13, paddingHorizontal: 18, paddingTop: 6 },
  bar: { flexDirection: 'row', justifyContent: 'space-around', paddingVertical: 12, borderTopWidth: 1, borderTopColor: C.border, marginTop: 10 },
  btn: { alignItems: 'center', gap: 4, minWidth: 90, minHeight: 44 },
  btnIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: C.cardAlt, alignItems: 'center', justifyContent: 'center' },
  btnTxt: { color: '#ddd', fontSize: 12 },
});
