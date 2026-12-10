import { useRef } from 'react';
import { StyleSheet, Text, View, type GestureResponderEvent } from 'react-native';
import { panCrop, zoomCrop, type Box, type PhotoCrop, type Size } from './photoCrop';

// Fläche über der Vorschau zum Verschieben (ein Finger) und Zoomen (zwei Finger)
// des Fotos. Reines React-Native (Responder-System), kein neues natives Modul → OTA.
// Rechnet Fingerwege von Vorschau- in Bildpixel um; der Ausschnitt selbst liegt
// beim Bildschirm (onChange). Rund (Ring bei «Hund») oder eckig (Vorlage «Foto»).

interface Props {
  frame: Box;                 // Rahmen in Bildpixeln
  scale: number;              // Vorschau-px je Bildpixel
  img: Size | null | undefined;
  crop: PhotoCrop;
  onChange: (c: PhotoCrop) => void;
  round?: boolean;
  hint: string;
  testID?: string;
}

function touchInfo(e: GestureResponderEvent) {
  const ts = e.nativeEvent.touches ?? [];
  if (ts.length >= 2) {
    const [a, b] = ts;
    return { n: 2, x: (a.pageX + b.pageX) / 2, y: (a.pageY + b.pageY) / 2, dist: Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY) };
  }
  const t = ts[0] ?? e.nativeEvent;
  return { n: 1, x: t.pageX, y: t.pageY, dist: 0 };
}

export function PhotoCropOverlay({ frame, scale, img, crop, onChange, round, hint, testID }: Props) {
  // Startpunkt der Geste; Handler laufen nur bei Berührung, nie beim Zeichnen.
  const start = useRef<{ n: number; x: number; y: number; dist: number; crop: PhotoCrop } | null>(null);
  const begin = (e: GestureResponderEvent) => { start.current = { ...touchInfo(e), crop }; };
  const move = (e: GestureResponderEvent) => {
    const st = start.current;
    const now = touchInfo(e);
    if (!st || st.n !== now.n) { begin(e); return; }   // Finger dazu/weg: neu ansetzen, kein Sprung
    let next = st.crop;
    if (now.n === 2 && st.dist > 10) next = zoomCrop(next, st.crop.zoom * (now.dist / st.dist));
    onChange(panCrop(next, (now.x - st.x) / scale, (now.y - st.y) / scale, frame, img));
  };
  const end = () => { start.current = null; };
  const handlers = {
    onStartShouldSetResponder: () => true,
    onMoveShouldSetResponder: () => true,
    onMoveShouldSetResponderCapture: () => true,
    onResponderTerminationRequest: () => false,
    onResponderGrant: begin,
    onResponderMove: move,
    onResponderRelease: end,
    onResponderTerminate: end,
  };

  const box = { left: frame.x * scale, top: frame.y * scale, width: frame.w * scale, height: frame.h * scale };
  return (
    <View style={[s.area, box, round && { borderRadius: box.width / 2 }]} testID={testID} {...handlers}>
      {!round && (
        <>
          <View style={[s.line, { left: '33.3%', top: 0, bottom: 0, width: StyleSheet.hairlineWidth }]} />
          <View style={[s.line, { left: '66.6%', top: 0, bottom: 0, width: StyleSheet.hairlineWidth }]} />
          <View style={[s.line, { top: '33.3%', left: 0, right: 0, height: StyleSheet.hairlineWidth }]} />
          <View style={[s.line, { top: '66.6%', left: 0, right: 0, height: StyleSheet.hairlineWidth }]} />
        </>
      )}
      <View style={[s.hint, round ? { top: box.height + 10 } : { top: 12 }]} pointerEvents="none">
        <Text style={s.hintText}>{hint}</Text>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  area: { position: 'absolute', borderWidth: 2, borderColor: '#00FFCC', borderStyle: 'dashed', alignItems: 'center' },
  line: { position: 'absolute', backgroundColor: 'rgba(255,255,255,0.35)' },
  hint: { position: 'absolute', backgroundColor: 'rgba(10,14,15,0.8)', borderRadius: 14, paddingHorizontal: 12, paddingVertical: 6, borderWidth: 1, borderColor: 'rgba(255,255,255,0.2)' },
  hintText: { color: '#fff', fontSize: 11, fontWeight: '600' },
});
