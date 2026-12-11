import { useCallback, useEffect, useRef, useState } from 'react';
import { Share, StyleSheet, Text, View } from 'react-native';
import { C } from '@/constants/colors';
import { AnyvoButton } from '@/components/ui/AnyvoButton';
import { AnyvoCard } from '@/components/ui/AnyvoCard';
import { useT } from '@/i18n';
import { contactLink, createContactCode } from '@/services/contactService';

// Betreuung starten (11.12.2026): Wer die Betreuungsperson noch nicht als Kontakt hat,
// schickt den Einladungslink direkt von hier, ohne den Ablauf zu verlassen.
// Nutzt denselben Kontakt-Code wie «Kontakt hinzufügen» (contact_code_create 'link');
// angenommen wird wie bisher auf der anderen Seite, danach steht die Person in der Liste.
export function CareInviteCard() {
  const { t } = useT();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);

  const invite = useCallback(async () => {
    if (busy) return;
    setBusy(true); setFailed(false);
    const created = await createContactCode('link');
    if (!alive.current) return;
    setBusy(false);
    if (!created) { setFailed(true); return; }
    try {
      await Share.share({ message: t('contacts.shareMessage', { link: contactLink(created.code), code: created.code }) });
    } catch { /* Teilen abgebrochen: kein Fehler */ }
  }, [busy, t]);

  return (
    <AnyvoCard>
      <View style={s.wrap} testID="care-invite">
        <Text style={s.title}>{t('careHub.inviteTitle')}</Text>
        <Text style={s.hint}>{t('careHub.inviteHint')}</Text>
        {failed ? <Text style={s.error} accessibilityRole="alert">{t('careHub.inviteFailed')}</Text> : null}
        <AnyvoButton label={t('careHub.inviteButton')} icon="share-outline" variant="secondary" loading={busy} onPress={invite} />
      </View>
    </AnyvoCard>
  );
}

const s = StyleSheet.create({
  wrap:  { gap: 8 },
  title: { fontSize: 15, color: C.trackText, fontWeight: '800' },
  hint:  { fontSize: 13, color: C.trackTextSec, lineHeight: 18 },
  error: { fontSize: 13, color: C.trackWarning, fontWeight: '700' },
});
