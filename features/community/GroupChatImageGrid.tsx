import { StyleSheet, TouchableOpacity, View } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { C } from '@/constants/colors';
import type { GroupChatImage } from './groupChatModel';

export const GRID_WIDTH = 232;
const GAP = 3;

/** Höhe eines einzelnen Bildes: Seitenverhältnis behalten, aber nicht extrem hoch oder flach. */
export function singleImageHeight(img: Pick<GroupChatImage, 'w' | 'h'>, width = GRID_WIDTH): number {
  const ratio = img.w > 0 && img.h > 0 ? img.h / img.w : 0.75;
  return Math.round(Math.max(width * 0.5, Math.min(width * 1.33, width * ratio)));
}

/**
 * Kacheln für 1–4 Bilder: 1 gross, 2 nebeneinander, 3 = zwei oben + eins breit,
 * 4 = Raster 2×2. Gibt Breite/Höhe je Bild zurück (in Pixeln).
 */
export function gridTiles(images: readonly Pick<GroupChatImage, 'w' | 'h'>[], width = GRID_WIDTH): { w: number; h: number }[] {
  const n = images.length;
  if (n === 0) return [];
  if (n === 1) return [{ w: width, h: singleImageHeight(images[0], width) }];
  const half = Math.floor((width - GAP) / 2);
  if (n === 2) return [{ w: half, h: half }, { w: half, h: half }];
  if (n === 3) return [{ w: half, h: half }, { w: half, h: half }, { w: width, h: Math.round(width * 0.5) }];
  return images.slice(0, 4).map(() => ({ w: half, h: half }));
}

export function GroupChatImageGrid({
  images, urls, onOpen, label,
}: {
  images: readonly GroupChatImage[];
  /** Signierte Links nach Pfad. Fehlt einer, zeigt die Kachel einen Platzhalter. */
  urls: ReadonlyMap<string, string>;
  onOpen: (index: number) => void;
  /** Bildschirmleser, z. B. «Bild 1 von 2, gross ansehen». */
  label: (n: number, total: number) => string;
}) {
  const tiles = gridTiles(images);
  return (
    <View style={s.grid} testID="group-chat-images">
      {images.slice(0, 4).map((img, i) => {
        const url = urls.get(img.path);
        return (
          <TouchableOpacity key={img.path + i} onPress={() => onOpen(i)} activeOpacity={0.85}
            accessibilityRole="imagebutton" accessibilityLabel={label(i + 1, images.length)} testID={`group-chat-image-${i}`}>
            {url ? (
              <Image source={{ uri: url }} style={[s.tile, { width: tiles[i].w, height: tiles[i].h }]} contentFit="cover"
                transition={120} recyclingKey={img.path} />
            ) : (
              <View style={[s.tile, s.placeholder, { width: tiles[i].w, height: tiles[i].h }]}>
                <Ionicons name="image-outline" size={24} color={C.muted} />
              </View>
            )}
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const s = StyleSheet.create({
  grid: { width: GRID_WIDTH, flexDirection: 'row', flexWrap: 'wrap', gap: GAP, borderRadius: 14, overflow: 'hidden' },
  tile: { backgroundColor: '#000' },
  placeholder: { backgroundColor: C.cardAlt, alignItems: 'center', justifyContent: 'center' },
});
