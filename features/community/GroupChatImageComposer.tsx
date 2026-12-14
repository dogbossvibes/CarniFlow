import { useState } from 'react';
import {
  ActivityIndicator, KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { C } from '@/constants/colors';
import { AnyvoButton } from '@/components/ui/AnyvoButton';
import { GROUP_CHAT_IMAGES_MAX, GROUP_CHAT_MAX } from './groupChatModel';
import type { PickedImage } from './groupChatImages';
import { KEYBOARD_AVOIDING_BEHAVIOR } from '@/lib/safeAreaEdges';

export interface ComposerLabels {
  title: string; subtitle: (count: number) => string; close: string; remove: string; add: string;
  caption: string; privacy: string; send: string; sending: (percent: number) => string;
}

/**
 * Vorschau vor dem Senden (Mockup B): grosses Bild, Kacheln zum Wechseln/Entfernen,
 * «+» für weitere (bis 4), Bildtext, Hinweis zum Datenschutz, Senden mit Fortschritt.
 * Scheitert das Senden, bleibt alles stehen (Auswahl und Text), damit man es nochmals versuchen kann.
 */
export function GroupChatImageComposer({
  visible, images, caption, onCaption, onRemove, onAdd, onSend, onClose, progress, error, labels,
}: {
  visible: boolean;
  images: readonly PickedImage[];
  caption: string;
  onCaption: (v: string) => void;
  onRemove: (index: number) => void;
  onAdd: () => void;
  onSend: () => void;
  onClose: () => void;
  /** null = nicht am Senden, sonst 0..1. */
  progress: number | null;
  error: string | null;
  labels: ComposerLabels;
}) {
  const { width } = useWindowDimensions();
  const [selected, setSelected] = useState(0);
  const sel = Math.min(selected, Math.max(0, images.length - 1));
  const sending = progress !== null;
  const big = images[sel];
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={() => { if (!sending) onClose(); }} presentationStyle="fullScreen">
      <SafeAreaView style={s.root} edges={['top', 'bottom']} testID="group-chat-image-composer">
        <View style={s.head}>
          <TouchableOpacity style={s.iconBtn} onPress={onClose} disabled={sending} hitSlop={8}
            accessibilityRole="button" accessibilityLabel={labels.close} testID="composer-close">
            <Ionicons name="close" size={22} color={C.white} />
          </TouchableOpacity>
          <View style={s.headText}>
            <Text style={s.title} numberOfLines={1} accessibilityRole="header">{labels.title}</Text>
            <Text style={s.sub}>{labels.subtitle(images.length)}</Text>
          </View>
          <View style={{ width: 44 }} />
        </View>
        <KeyboardAvoidingView style={s.flex} behavior={KEYBOARD_AVOIDING_BEHAVIOR}>
          <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
            {big ? (
              <Image source={{ uri: big.uri }} style={[s.big, { height: Math.min(360, width * 0.85) }]} contentFit="contain" />
            ) : null}
            <View style={s.thumbs}>
              {images.map((img, i) => (
                <View key={img.uri + i}>
                  <TouchableOpacity onPress={() => setSelected(i)} accessibilityRole="imagebutton"
                    accessibilityState={{ selected: i === sel }} accessibilityLabel={`${i + 1} / ${images.length}`}>
                    <Image source={{ uri: img.uri }} style={[s.thumb, i === sel && s.thumbSel]} contentFit="cover" />
                  </TouchableOpacity>
                  {!sending ? (
                    <TouchableOpacity style={s.remove} onPress={() => onRemove(i)} hitSlop={10}
                      accessibilityRole="button" accessibilityLabel={labels.remove} testID={`composer-remove-${i}`}>
                      <Ionicons name="close" size={13} color={C.white} />
                    </TouchableOpacity>
                  ) : null}
                </View>
              ))}
              {images.length < GROUP_CHAT_IMAGES_MAX && !sending ? (
                <TouchableOpacity style={s.add} onPress={onAdd} accessibilityRole="button" accessibilityLabel={labels.add} testID="composer-add">
                  <Ionicons name="add" size={26} color={C.textMuted} />
                </TouchableOpacity>
              ) : null}
            </View>
            <TextInput style={s.input} value={caption} onChangeText={v => onCaption(v.slice(0, GROUP_CHAT_MAX))} editable={!sending}
              placeholder={labels.caption} placeholderTextColor={C.subtle} multiline maxLength={GROUP_CHAT_MAX}
              accessibilityLabel={labels.caption} testID="composer-caption" />
            <View style={s.note}>
              <Ionicons name="location-outline" size={16} color={C.textMuted} />
              <Text style={s.noteTxt}>{labels.privacy}</Text>
            </View>
            {error ? <Text style={s.error} accessibilityRole="alert" testID="composer-error">{error}</Text> : null}
            {sending ? (
              <View style={s.progress} accessibilityRole="progressbar" accessibilityLabel={labels.sending(Math.round((progress ?? 0) * 100))}>
                <ActivityIndicator color={C.accent} />
                <Text style={s.noteTxt}>{labels.sending(Math.round((progress ?? 0) * 100))}</Text>
              </View>
            ) : (
              <AnyvoButton label={labels.send} icon="arrow-up" onPress={onSend} disabled={images.length === 0} />
            )}
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  flex: { flex: 1 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: C.border },
  iconBtn: { width: 44, height: 44, borderRadius: 12, backgroundColor: C.cardAlt, borderWidth: 1, borderColor: C.border, alignItems: 'center', justifyContent: 'center' },
  headText: { flex: 1, alignItems: 'center' },
  title: { color: C.white, fontSize: 16, fontWeight: '900' },
  sub: { color: C.textMuted, fontSize: 12, marginTop: 2 },
  body: { padding: 16, gap: 12 },
  big: { width: '100%', borderRadius: 16, backgroundColor: '#000' },
  thumbs: { flexDirection: 'row', gap: 10, flexWrap: 'wrap' },
  thumb: { width: 64, height: 64, borderRadius: 12, backgroundColor: C.cardAlt },
  thumbSel: { borderWidth: 2, borderColor: C.accent },
  remove: { position: 'absolute', top: -6, right: -6, width: 24, height: 24, borderRadius: 12, backgroundColor: 'rgba(0,0,0,0.8)', borderWidth: 1, borderColor: C.border, alignItems: 'center', justifyContent: 'center' },
  add: { width: 64, height: 64, borderRadius: 12, borderWidth: 1, borderStyle: 'dashed', borderColor: '#3a3a3a', alignItems: 'center', justifyContent: 'center' },
  input: { minHeight: 48, maxHeight: 140, backgroundColor: C.input, borderRadius: 20, borderWidth: 1, borderColor: C.border, paddingHorizontal: 14, paddingTop: 12, paddingBottom: 12, color: C.white, fontSize: 15 },
  note: { flexDirection: 'row', gap: 9, alignItems: 'flex-start', backgroundColor: C.card, borderWidth: 1, borderColor: C.border, borderRadius: 12, padding: 10 },
  noteTxt: { flex: 1, color: C.textMuted, fontSize: 12.5, lineHeight: 18 },
  error: { color: C.danger, fontSize: 13, lineHeight: 18 },
  progress: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48 },
});
