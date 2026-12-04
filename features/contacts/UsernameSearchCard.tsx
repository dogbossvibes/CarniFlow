import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AnyvoCard } from '@/components/ui/AnyvoCard';
import { useT } from '@/i18n';
import { C } from '@/constants/colors';
import { sendContactRequest, type ContactSendResult } from '@/services/contactService';
import { contactStyles as cs, initial } from '@/features/contacts/contactStyles';
import { CONTACT_RESULT_TEXT } from '@/features/contacts/contactResultText';
import { useUsernameSearch } from '@/features/contacts/useUsernameSearch';

type RowState = 'sending' | ContactSendResult;

/** Benutzernamen suchen und direkt eine Kontaktanfrage schicken. */
export function UsernameSearchCard() {
  const { t } = useT();
  const [input, setInput] = useState('');
  const { state, retry } = useUsernameSearch(input);
  const [rows, setRows] = useState<Record<string, RowState>>({});
  const [last, setLast] = useState<{ username: string; result: ContactSendResult } | null>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const busy = Object.values(rows).includes('sending');

  const request = async (username: string) => {
    if (busy) return;
    setRows(prev => ({ ...prev, [username]: 'sending' }));
    setLast(null);
    const result = await sendContactRequest('username', username);
    if (!alive.current) return;
    setRows(prev => ({ ...prev, [username]: result }));
    setLast({ username, result });
  };

  const hint = state.phase === 'empty' ? t('contacts.searchHint')
    : state.phase === 'short' ? (state.missing === 1 ? t('contacts.searchMoreOne') : t('contacts.searchMoreMany', { count: state.missing }))
      : null;

  return (
    <AnyvoCard>
      <Text style={cs.section}>{t('contacts.searchUsername')}</Text>
      <View style={[cs.input, s.inputRow]}>
        <Ionicons name="search" size={17} color={C.trackTextMut} />
        <TextInput style={s.inputText} value={input}
          onChangeText={value => { setInput(value); setLast(null); }}
          placeholder={t('contacts.usernamePlaceholder')} placeholderTextColor={C.trackTextMut}
          accessibilityLabel={t('contacts.searchUsername')} autoCapitalize="none" autoCorrect={false}
          autoComplete="off" returnKeyType="search" maxLength={25} />
        {input.length > 0 ? (
          <Pressable onPress={() => { setInput(''); setLast(null); }} hitSlop={10}
            accessibilityRole="button" accessibilityLabel={t('contacts.searchClear')}>
            <Ionicons name="close-circle" size={18} color={C.trackTextMut} />
          </Pressable>
        ) : null}
      </View>

      {hint ? <Text style={[cs.hint, { marginTop: 8 }]}>{hint}</Text> : null}

      {state.phase === 'loading' ? (
        <View style={s.loading} accessibilityLiveRegion="polite">
          <ActivityIndicator size="small" color={C.trackPrimary} />
          <Text style={cs.body}>{t('contacts.searchLoading')}</Text>
        </View>
      ) : null}

      {state.phase === 'none' ? (
        <Text style={[cs.body, s.message]} accessibilityLiveRegion="polite">{t('contacts.searchEmpty')}</Text>
      ) : null}

      {state.phase === 'failed' ? (
        <View style={s.message}>
          <Text style={cs.body} accessibilityRole="alert">{t('contacts.searchFailed')}</Text>
          <Pressable style={cs.textButton} onPress={retry} accessibilityRole="button">
            <Text style={cs.textButtonLabel}>{t('contacts.searchRetry')}</Text>
          </Pressable>
        </View>
      ) : null}

      {state.phase === 'rate_limited' ? (
        <Text style={[cs.body, s.message, { color: C.trackWarning }]} accessibilityRole="alert">{t('contacts.searchRateLimited')}</Text>
      ) : null}

      {state.phase === 'results' ? (
        <View style={{ marginTop: 6 }}>
          {state.results.map((item, index) => {
            const row = rows[item.username];
            return (
              <View key={item.username}>
                {index > 0 ? <View style={cs.divider} /> : null}
                <View style={cs.row}>
                  <View style={cs.avatar}><Text style={cs.avatarText}>{initial(item.displayName, item.username)}</Text></View>
                  <View style={cs.rowText}>
                    <Text style={cs.rowTitle} numberOfLines={1}>{item.displayName ?? `@${item.username}`}</Text>
                    <Text style={cs.rowSub} numberOfLines={1}>{item.displayName ? `@${item.username}` : t('contacts.searchNoDisplayName')}</Text>
                  </View>
                  {row === 'sent' ? (
                    <View style={[s.pill, s.pillDone]} accessibilityLabel={t('contacts.searchSentTo', { username: item.username })}>
                      <Ionicons name="checkmark" size={15} color={C.trackPrimary} />
                      <Text style={[s.pillLabel, { color: C.trackPrimary }]}>{t('contacts.searchSent')}</Text>
                    </View>
                  ) : (
                    <Pressable style={[s.pill, (busy && row !== 'sending') && { opacity: 0.45 }]}
                      onPress={() => { void request(item.username); }} disabled={busy}
                      accessibilityRole="button" accessibilityState={{ busy: row === 'sending', disabled: busy }}
                      accessibilityLabel={t('contacts.searchRequestLabel', { username: item.username })}>
                      {row === 'sending'
                        ? <ActivityIndicator size="small" color="#04110F" />
                        : <Text style={s.pillLabel}>{t('contacts.searchRequest')}</Text>}
                    </Pressable>
                  )}
                </View>
              </View>
            );
          })}
        </View>
      ) : null}

      {last ? (
        <Text style={[cs.body, { color: last.result === 'sent' ? C.trackPrimary : C.trackText, marginTop: 6 }]}
          accessibilityRole="alert" accessibilityLiveRegion="polite">
          {last.result === 'sent' ? t('contacts.searchSentTo', { username: last.username }) : t(CONTACT_RESULT_TEXT[last.result])}
        </Text>
      ) : null}
    </AnyvoCard>
  );
}

const s = StyleSheet.create({
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  inputText: { flex: 1, color: C.trackText, fontSize: 16, fontWeight: '600', minHeight: 46 },
  loading: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12 },
  message: { marginTop: 10 },
  pill: { minHeight: 36, minWidth: 92, paddingHorizontal: 14, borderRadius: 12, backgroundColor: C.trackPrimary, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 6 },
  pillDone: { backgroundColor: 'rgba(0,255,204,0.12)' },
  pillLabel: { color: '#04110F', fontSize: 13, fontWeight: '800' },
});
