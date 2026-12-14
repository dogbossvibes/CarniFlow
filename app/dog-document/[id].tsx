import { KeyboardAwareScrollView as ScrollView } from '@/components/ui/KeyboardAwareScrollView';
import { useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import { C } from '@/constants/colors';
import { AnyvoButton } from '@/components/ui/AnyvoButton';
import { useToast } from '@/components/ui/Toast';
import { saveDogDocument } from '@/services/dogDocumentSave';
import { toISODate } from '@/features/dogs/dateInput';
import { DateField } from '@/components/ui/DateField';
import { DOC_CATEGORIES, HEALTH_DOC_SUBTYPES } from '@/features/dogs/documentCategories';
import { useT } from '@/i18n';
import { haptic } from '@/lib/haptics';
import { DOG_DOCUMENT_MAX_BYTES, dogDocumentMime, dogDocumentProblem, megabytes } from '@/lib/mediaLimits';
import { STACK_SCREEN_EDGES } from '@/lib/safeAreaEdges';

type PickedFile = { uri: string; name: string; mime: string };

// Editor: Dokument hochladen (Storage `dog-documents`) + Zeile in dog_documents.
export default function DogDocumentEditor() {
  const router = useRouter();
  const { id: dogId, category: requestedCategory } = useLocalSearchParams<{ id: string; category?: string }>();
  const healthMode = requestedCategory === 'health';
  const { showToast, toast } = useToast();
  const { t } = useT();

  const [kind, setKind]   = useState('gesundheit');
  const [subtype, setSubtype] = useState('other');
  const [title, setTitle] = useState('');
  const [file, setFile]   = useState<PickedFile | null>(null);
  const [issued, setIssued] = useState<Date | null>(null);
  const [note, setNote]   = useState('');
  const [saving, setSaving] = useState(false);

  const pick = async () => {
    const res = await DocumentPicker.getDocumentAsync({ type: ['application/pdf', 'image/*'], copyToCacheDirectory: true });
    if (res.canceled || !res.assets?.[0]) return;
    const a = res.assets[0];
    const mime = dogDocumentMime(a.mimeType, a.name);
    // Gleiche Regeln wie der Speicher (max. 10 MB, PDF/JPG/PNG/HEIC/WebP): sofort
    // eine klare Meldung statt erst nach dem Hochladen «fehlgeschlagen».
    const problem = dogDocumentProblem({ mime, size: a.size });
    if (problem) {
      haptic.error();
      showToast(problem === 'too_large'
        ? t('dog.documentTooLarge', { mb: megabytes(DOG_DOCUMENT_MAX_BYTES) })
        : t('dog.documentTypeUnsupported'));
      return;
    }
    setFile({ uri: a.uri, name: a.name ?? 'dokument', mime });
    if (!title.trim() && a.name) setTitle(a.name.replace(/\.[^.]+$/, ''));
  };

  const save = async () => {
    if (!dogId || saving) return;
    if (!file) { showToast(t('dog.selectFileFirst')); return; }
    const issuedOn = issued;

    setSaving(true);
    try {
      const result = await saveDogDocument(dogId, file, {
        kind, title: title.trim() || null,
        issued_on: issuedOn ? toISODate(issuedOn) : null, note: note.trim() || null,
        ...(healthMode ? { category: 'health', subtype } : {}),
      });
      if (!result.ok) {
        showToast(t(result.stage === 'upload' ? 'media.uploadFailed' : 'dog.documentSaveFailed'));
        return;
      }
      haptic.success();
      router.back();
    } catch {
      showToast(t('dog.documentSaveFailed'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={s.root}>
      <SafeAreaView edges={STACK_SCREEN_EDGES} style={{ flex: 1 }}>
        <View style={s.bar}>
          <TouchableOpacity style={s.iconBtn} onPress={() => router.back()} hitSlop={8}><Ionicons name="chevron-back" size={20} color={C.trackText} /></TouchableOpacity>
          <Text style={s.barTitle}>{t('dog.addDocument')}</Text>
          <View style={{ width: 38 }} />
        </View>

        <ScrollView contentContainerStyle={s.scroll} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" automaticallyAdjustKeyboardInsets>
          <Text style={s.label}>{healthMode ? 'Gesundheitskategorie' : t('dog.category')}</Text>
          <View style={s.kinds}>
            {DOC_CATEGORIES.map(k => {
              const on = kind === k.key;
              return (
                <TouchableOpacity key={k.key} style={[s.kind, on && s.kindOn]} onPress={() => setKind(k.key)} activeOpacity={0.85}>
                  <Text style={[s.kindTxt, on && s.kindTxtOn]}>{k.label}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {healthMode ? (
            <>
              <Text style={s.label}>Dokumenttyp</Text>
              <View style={s.kinds}>
                {HEALTH_DOC_SUBTYPES.map(item => {
                  const on = subtype === item.key;
                  return <TouchableOpacity key={item.key} style={[s.kind, on && s.kindOn]} onPress={() => setSubtype(item.key)} activeOpacity={0.85}><Text style={[s.kindTxt, on && s.kindTxtOn]}>{item.label}</Text></TouchableOpacity>;
                })}
              </View>
            </>
          ) : null}

          <Text style={s.label}>{t('dog.file')}</Text>
          <TouchableOpacity style={s.fileBtn} onPress={pick} activeOpacity={0.85}>
            <Ionicons name={file ? 'document-text' : 'cloud-upload-outline'} size={18} color={C.trackPrimary} />
            <Text style={s.fileTxt} numberOfLines={1}>{file ? file.name : t('dog.selectPdfOrImage')}</Text>
          </TouchableOpacity>

          <Text style={s.label}>{t('dog.title')}</Text>
          <TextInput value={title} onChangeText={setTitle} placeholder={t('common.optional')} placeholderTextColor={C.trackTextMut} style={s.input} />

          <Text style={s.label}>{t('dog.issuedOnOptional')}</Text>
          <DateField value={issued} onChange={setIssued} onClear={() => setIssued(null)} placeholder={t('dog.noDate')} maximumDate={new Date()} />

          <Text style={s.label}>{t('common.notes')}</Text>
          <TextInput value={note} onChangeText={setNote} placeholder={t('common.optional')} placeholderTextColor={C.trackTextMut} multiline style={[s.input, s.multiline]} />

          <View style={{ height: 16 }} />
          <AnyvoButton label={t('dog.uploadAndSave')} icon="cloud-upload" onPress={save} loading={saving} />
        </ScrollView>
      </SafeAreaView>
      {toast}
    </View>
  );
}

const s = StyleSheet.create({
  root:      { flex: 1, backgroundColor: C.trackBg },
  bar:       { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 8 },
  iconBtn:   { width: 38, height: 38, borderRadius: 12, borderWidth: 1, borderColor: C.trackBorder, backgroundColor: C.trackCard, alignItems: 'center', justifyContent: 'center' },
  barTitle:  { flex: 1, fontSize: 16, color: C.trackText, fontWeight: '800', textAlign: 'center' },
  scroll:    { padding: 16, gap: 8 },
  label:     { fontSize: 11, color: C.trackTextMut, fontWeight: '800', letterSpacing: 1.2, textTransform: 'uppercase', marginTop: 12, marginBottom: 2 },
  input:     { backgroundColor: C.trackCard, borderRadius: 14, borderWidth: 1, borderColor: C.trackBorder, paddingHorizontal: 14, paddingVertical: 13, fontSize: 15, color: C.trackText },
  multiline: { minHeight: 80, textAlignVertical: 'top' },
  kinds:     { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  kind:      { backgroundColor: C.trackCard, borderRadius: 12, borderWidth: 1, borderColor: C.trackBorder, paddingHorizontal: 13, paddingVertical: 9 },
  kindOn:    { backgroundColor: C.trackPrimary, borderColor: C.trackPrimary },
  kindTxt:   { fontSize: 13, color: C.trackTextSec, fontWeight: '700' },
  kindTxtOn: { color: '#04201b', fontWeight: '800' },
  fileBtn:   { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: C.trackCard, borderRadius: 14, borderWidth: 1, borderColor: C.accentMid, borderStyle: 'dashed', paddingHorizontal: 14, paddingVertical: 16 },
  fileTxt:   { flex: 1, fontSize: 14, color: C.trackText, fontWeight: '600' },
});
