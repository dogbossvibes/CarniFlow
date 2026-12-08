import { useState } from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { Image } from 'expo-image';
import { C } from '@/constants/colors';
import type { ProfilePhoto } from './profilePhotoModel';

// Rundes Profilbild; ohne Bild (oder wenn es nicht lädt) die Initiale wie bisher.
// Rein dekorativ für Screenreader: der Name steht immer daneben.
export function ProfileAvatar({ photo, label, size = 40, color = C.trackPrimary, backgroundColor = C.trackCardAlt, style, textSize, testID }: {
  photo?: ProfilePhoto | null;
  label: string;
  size?: number;
  color?: string;
  backgroundColor?: string;
  style?: StyleProp<ViewStyle>;
  textSize?: number;
  testID?: string;
}) {
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const showPhoto = photo && failedKey !== photo.cacheKey;
  return (
    <View style={[s.base, { width: size, height: size, borderRadius: size / 2, backgroundColor }, style]}
      accessible={false} importantForAccessibility="no-hide-descendants" testID={testID}>
      {showPhoto ? (
        <Image source={{ uri: photo.uri, cacheKey: photo.cacheKey }} style={{ width: size, height: size, borderRadius: size / 2 }}
          contentFit="cover" transition={120} cachePolicy="disk" recyclingKey={photo.cacheKey}
          onError={() => setFailedKey(photo.cacheKey)} testID={testID ? `${testID}-photo` : undefined} />
      ) : (
        <Text style={[s.txt, { color, fontSize: textSize ?? Math.round(size * 0.4) }]}>{label || '?'}</Text>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  base: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  txt: { fontWeight: '900' },
});
