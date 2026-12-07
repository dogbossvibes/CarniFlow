import { useEffect, useSyncExternalStore } from 'react';
import { Alert, Modal, Platform, Pressable, Share, StyleSheet, Text, View, type AlertButton, type AlertOptions } from 'react-native';
import { C } from '@/constants/colors';
import i18n from '@/i18n/config';
import { WEB_NS, type WebKey } from './webI18n';

// Im Browser ist Alert.alert von react-native-web leer: Rückfragen wie «Prüfung absagen?»,
// «Eintrag entfernen?» oder das Mitglieder-Menü erschienen nie, die Knöpfe taten scheinbar nichts.
// Dieser Baustein ersetzt Alert.alert in der Browser-Ansicht durch einen eigenen Dialog mit allen
// Knöpfen (auch mehr als drei). Share.share fällt ohne Teilen-Funktion des Browsers auf die
// Zwischenablage zurück. Nur Browser: installWebDialogs() wird ausschliesslich von WebRoot aufgerufen.

export interface WebAlertRequest { id: number; title: string; message?: string; buttons: AlertButton[]; cancelable: boolean; onDismiss?: () => void }

let nextId = 1;
let queue: WebAlertRequest[] = [];
const listeners = new Set<(q: WebAlertRequest[]) => void>();
const emit = () => { for (const l of listeners) l(queue); };
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
const getQueue = () => queue;

const wt = (key: WebKey) => i18n.t(key, { ns: WEB_NS }) as string;

/** Reiht einen Dialog ein (Schnittstelle wie Alert.alert). */
export function showWebAlert(title: string, message?: string, buttons?: AlertButton[], options?: AlertOptions) {
  const list = buttons && buttons.length ? buttons : [{ text: wt('alertOk') }];
  queue = [...queue, { id: nextId++, title, message, buttons: list, cancelable: options?.cancelable ?? true, onDismiss: options?.onDismiss }];
  emit();
}

function close(id: number, then?: () => void) {
  queue = queue.filter(a => a.id !== id);
  emit();
  then?.();
}

/** Knopf, der bei «daneben tippen» bzw. Escape gilt: der Abbrechen-Knopf, sonst nur onDismiss. */
export function dismissAction(a: WebAlertRequest): (() => void) | null {
  const cancel = a.buttons.find(b => b.style === 'cancel');
  if (cancel) return () => cancel.onPress?.();
  if (a.buttons.length === 1) return () => a.buttons[0].onPress?.();
  if (!a.cancelable) return null;
  return () => a.onDismiss?.();
}

/** Teilen im Browser: Teilen-Funktion des Browsers, sonst Zwischenablage mit Hinweis. */
export async function shareOnWeb(content: { message?: string; url?: string; title?: string }) {
  const text = [content.message, content.url].filter(Boolean).join('\n');
  const nav = typeof navigator !== 'undefined' ? navigator as Navigator & { share?: (d: ShareData) => Promise<void> } : undefined;
  if (nav?.share) {
    try { await nav.share({ title: content.title, text }); return { action: Share.sharedAction }; }
    catch (e) { if ((e as { name?: string })?.name === 'AbortError') return { action: Share.dismissedAction }; }
  }
  await nav?.clipboard?.writeText(text);
  showWebAlert(wt('copiedTitle'), wt('copiedBody'));
  return { action: Share.sharedAction };
}

let installed = false;
export function installWebDialogs() {
  if (installed || Platform.OS !== 'web') return;
  installed = true;
  Alert.alert = showWebAlert;
  (Share as { share: unknown }).share = shareOnWeb;
}

/** Zeigt den jeweils ersten Dialog der Warteschlange. In WebRoot einmal eingebunden. */
export function WebAlertHost() {
  const items = useSyncExternalStore(subscribe, getQueue, getQueue);
  const a = items[0];
  useEffect(() => {
    if (!a || typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const d = dismissAction(a);
      if (d) close(a.id, d);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [a]);
  if (!a) return null;
  const dismiss = dismissAction(a);
  return (
    <Modal transparent visible animationType="fade" onRequestClose={() => { if (dismiss) close(a.id, dismiss); }}>
      <Pressable style={s.backdrop} onPress={() => { if (dismiss) close(a.id, dismiss); }} accessibilityLabel={a.title}>
        <Pressable style={s.card} onPress={() => undefined} accessibilityRole="alert" testID="web-alert">
          <Text style={s.title}>{a.title}</Text>
          {a.message ? <Text style={s.body}>{a.message}</Text> : null}
          <View style={[s.buttons, a.buttons.length > 2 && s.buttonsStack]}>
            {a.buttons.map((b, i) => (
              <Pressable key={`${i}-${b.text}`} accessibilityRole="button" testID={`web-alert-button-${i}`}
                style={[s.btn, a.buttons.length > 2 && s.btnStack, b.style === 'cancel' && s.btnCancel, b.style === 'destructive' && s.btnDanger]}
                onPress={() => close(a.id, () => b.onPress?.())}>
                <Text style={[s.btnText, b.style === 'cancel' && s.btnTextCancel, b.style === 'destructive' && s.btnTextDanger]}>{b.text ?? wt('alertOk')}</Text>
              </Pressable>
            ))}
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center', padding: 24 },
  card: { width: '100%', maxWidth: 420, backgroundColor: C.card, borderRadius: 18, borderWidth: 1, borderColor: C.border, padding: 22, gap: 10 },
  title: { fontSize: 18, color: C.white, fontWeight: '800' },
  body: { fontSize: 15, color: C.muted, lineHeight: 22 },
  buttons: { flexDirection: 'row-reverse', flexWrap: 'wrap', gap: 10, marginTop: 8 },
  buttonsStack: { flexDirection: 'column' },
  btn: { minHeight: 44, paddingHorizontal: 18, borderRadius: 12, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center' },
  btnStack: { alignSelf: 'stretch' },
  btnCancel: { backgroundColor: 'transparent', borderWidth: 1, borderColor: C.border },
  btnDanger: { backgroundColor: C.dangerDim },
  btnText: { fontSize: 15, color: C.accentText, fontWeight: '800' },
  btnTextCancel: { color: C.white },
  btnTextDanger: { color: C.danger },
});
