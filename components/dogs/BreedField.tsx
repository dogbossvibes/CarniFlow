import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View, type TextInputInstance } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { C } from '@/constants/colors';
import { useT, type AppLocale } from '@/i18n';
import {
  breedShortName,
  getBreed,
  normalizeBreedText,
  searchBreeds,
  type BreedEntry,
} from '@/features/dogs/breeds';

type Props = {
  label: string;
  placeholder?: string;
  value: string;
  onChangeText: (value: string) => void;
  /** Hinweis unter dem Feld, z. B. «Freiwillig» beim leeren Feld eines neuen Hundes. */
  hint?: string;
  testID?: string;
};

const MAX_SUGGESTIONS = 6;

function metaLine(entry: BreedEntry, locale: AppLocale, t: ReturnType<typeof useT>['t']): string | null {
  if (entry.kind === 'mix') {
    const parents = (entry.parents ?? []).map((id) => getBreed(id)).filter((p): p is BreedEntry => !!p);
    return parents.map((p) => breedShortName(p, locale)).join(' × ') || null;
  }
  if (entry.kind === 'other') return t('dog.breedNotFci');
  if (entry.fci) return t('dog.breedFciMeta', { number: entry.fci, group: entry.group ?? '–' });
  return null;
}

/**
 * Feld «Rasse» mit Vorschlägen beim Tippen (FCI-Rassen, bekannte Mischlinge).
 * Freie Eingabe bleibt möglich: Der Text im Feld wird unverändert gespeichert,
 * ein Vorschlag ersetzt ihn nur, wenn man ihn antippt.
 */
export function BreedField({ label, placeholder, value, onChangeText, hint, testID }: Props) {
  const { t, locale } = useT();
  const input = useRef<TextInputInstance | null>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [open, setOpen] = useState(false);
  const [focused, setFocused] = useState(false);

  useEffect(() => () => { if (closeTimer.current) clearTimeout(closeTimer.current); }, []);

  // Vorbelegter Grundeintrag («Mischling»): beim Antippen markieren, damit Tippen ihn ersetzt.
  const valueIsBasic = useMemo(() => {
    const n = normalizeBreedText(value);
    return !!n && searchBreeds('', locale).some((s) => normalizeBreedText(s.name) === n);
  }, [value, locale]);
  // Bei «Mischling»/«Unbekannt» beide Grundeinträge zeigen, sonst Treffer zur Eingabe.
  const suggestions = useMemo(
    () => (open ? searchBreeds(valueIsBasic ? '' : value, locale, MAX_SUGGESTIONS) : []),
    [open, value, valueIsBasic, locale],
  );
  const typed = value.trim();
  const typedIsListed = !!typed && suggestions.some((s) => normalizeBreedText(s.name) === normalizeBreedText(typed));
  const showUseTyped = open && !!typed && !typedIsListed;

  const choose = (name: string) => {
    onChangeText(name);
    setOpen(false);
    input.current?.blur();
  };

  return (
    <View style={s.wrap} testID={testID}>
      <Text style={s.label}>{label}</Text>
      <View style={[s.row, focused && s.rowFocused]}>
        <TextInput
          ref={input}
          style={s.input}
          value={value}
          onChangeText={(text) => { onChangeText(text); setOpen(true); }}
          placeholder={placeholder}
          placeholderTextColor={C.textPlaceholder}
          selectionColor={C.accent}
          autoCapitalize="words"
          autoCorrect={false}
          selectTextOnFocus={valueIsBasic}
          returnKeyType="done"
          accessibilityLabel={label}
          onFocus={() => {
            if (closeTimer.current) clearTimeout(closeTimer.current);
            setFocused(true);
            setOpen(true);
          }}
          onBlur={() => {
            setFocused(false);
            // Kurz warten, damit ein Tipp auf einen Vorschlag (Web: Klick nach Blur) noch ankommt.
            closeTimer.current = setTimeout(() => setOpen(false), 180);
          }}
          onSubmitEditing={() => setOpen(false)}
          testID={testID ? `${testID}-input` : undefined}
        />
        {focused && value.length > 0 ? (
          <Pressable
            onPress={() => { onChangeText(''); setOpen(true); input.current?.focus(); }}
            hitSlop={8}
            style={s.iconBtn}
            accessibilityRole="button"
            accessibilityLabel={t('dog.breedClear')}
          >
            <View style={s.clearDot}><Ionicons name="close" size={13} color={C.textMuted} /></View>
          </Pressable>
        ) : !focused ? (
          <View style={s.iconBtn} pointerEvents="none">
            <Ionicons accessible={false} name="search" size={17} color={C.textMuted} />
          </View>
        ) : null}
      </View>

      {open && (suggestions.length > 0 || showUseTyped) ? (
        <View style={s.list} accessibilityLabel={t('dog.breedSuggestions')} testID={testID ? `${testID}-list` : undefined}>
          {suggestions.map(({ entry, name }, index) => {
            const meta = metaLine(entry, locale, t);
            const tag = entry.kind === 'mix' ? t('dog.breedMixTag') : entry.fci ? 'FCI' : null;
            return (
              <Pressable
                key={entry.id}
                onPress={() => choose(name)}
                style={({ pressed }) => [s.item, index === suggestions.length - 1 && !showUseTyped && s.itemLast, pressed && s.itemPressed]}
                accessibilityRole="button"
                accessibilityLabel={meta ? `${name}, ${meta}` : name}
                testID={testID ? `${testID}-option-${entry.id}` : undefined}
              >
                <View style={s.itemText}>
                  <Text style={s.itemName} numberOfLines={2}>{name}</Text>
                  {meta ? <Text style={s.itemMeta} numberOfLines={1}>{meta}</Text> : null}
                </View>
                {tag ? (
                  <View style={[s.tag, entry.kind === 'mix' && s.tagMix]}>
                    <Text style={[s.tagText, entry.kind === 'mix' && s.tagTextMix]}>{tag}</Text>
                  </View>
                ) : null}
              </Pressable>
            );
          })}
          {showUseTyped ? (
            <Pressable
              onPress={() => choose(typed)}
              style={({ pressed }) => [s.item, s.itemLast, pressed && s.itemPressed]}
              accessibilityRole="button"
              testID={testID ? `${testID}-use-typed` : undefined}
            >
              <View style={s.plus}><Ionicons accessible={false} name="add" size={15} color={C.accent} /></View>
              <Text style={s.useTyped} numberOfLines={2}>{t('dog.breedUseTyped', { text: typed })}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {hint && !open ? <Text style={s.hint}>{hint}</Text> : null}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { gap: 8 },
  label: { fontSize: 12, color: C.textMuted, fontWeight: '600', letterSpacing: 0.5, textTransform: 'uppercase' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 52,
    backgroundColor: C.input,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: C.border,
    paddingLeft: 16,
    paddingRight: 4,
  },
  rowFocused: { borderColor: C.accent },
  input: { flex: 1, minWidth: 0, color: C.white, fontSize: 16, paddingVertical: 12 },
  iconBtn: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  clearDot: { width: 22, height: 22, borderRadius: 11, backgroundColor: C.borderLight, alignItems: 'center', justifyContent: 'center' },
  list: {
    marginTop: -2,
    backgroundColor: C.card,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: C.borderLight,
    overflow: 'hidden',
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 52,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: C.border,
  },
  itemLast: { borderBottomWidth: 0 },
  itemPressed: { backgroundColor: C.cardAlt },
  itemText: { flex: 1, minWidth: 0, gap: 2 },
  itemName: { color: C.white, fontSize: 15 },
  itemMeta: { color: C.textMuted, fontSize: 12 },
  tag: { paddingHorizontal: 7, paddingVertical: 3, borderRadius: 6, backgroundColor: C.accentDim },
  tagMix: { backgroundColor: C.border },
  tagText: { color: C.accent, fontSize: 11, fontWeight: '700' },
  tagTextMix: { color: '#BDBDBD' },
  plus: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: C.accent, alignItems: 'center', justifyContent: 'center' },
  useTyped: { flex: 1, color: C.accent, fontSize: 14 },
  hint: { fontSize: 12, color: C.textMuted },
});
