import AsyncStorage from '@react-native-async-storage/async-storage';
import { Linking, Platform } from 'react-native';
import { setIsAudioActiveAsync } from 'expo-audio';
import { setAppAudioModeAsync } from '@/lib/greetingAudioSafety';

// Musik beim Lauf (Stufe 1, gewählt 11.12.): ein Knopf öffnet die Musik-App, und die
// Musik wird während einer Ansage kurz leiser. Keine Wiedergabe in ANYVO selbst (das
// bräuchte MusicKit/Spotify-SDK und einen nativen Build). Nur Einstellungen in
// AsyncStorage, keine Lauf- oder Kundendaten.

export type MusicAppId = 'spotify' | 'appleMusic' | 'youtubeMusic';
export const MUSIC_APPS: readonly { id: MusicAppId; name: string; scheme: string; web: string; color: string }[] = [
  { id: 'spotify', name: 'Spotify', scheme: 'spotify:', web: 'https://open.spotify.com', color: '#1ED760' },
  { id: 'appleMusic', name: 'Apple Music', scheme: 'music://', web: 'https://music.apple.com', color: '#FA2D48' },
  { id: 'youtubeMusic', name: 'YouTube Music', scheme: 'youtubemusic://', web: 'https://music.youtube.com', color: '#FF0000' },
];

const APP_KEY = 'anyvo.zughund.musicApp.v1';
const DUCK_KEY = 'anyvo.zughund.duckMusic.v1';

export async function getMusicApp(): Promise<MusicAppId | null> {
  try {
    const v = await AsyncStorage.getItem(APP_KEY);
    return MUSIC_APPS.some(a => a.id === v) ? (v as MusicAppId) : null;
  } catch { return null; }
}
export async function setMusicApp(id: MusicAppId): Promise<void> {
  try { await AsyncStorage.setItem(APP_KEY, id); } catch { /* nur Komfort */ }
}
/** «Musik bei Ansagen leiser»: Standard an. */
export async function getDuckMusic(): Promise<boolean> {
  try { return (await AsyncStorage.getItem(DUCK_KEY)) !== 'false'; } catch { return true; }
}
export async function setDuckMusic(on: boolean): Promise<void> {
  try { await AsyncStorage.setItem(DUCK_KEY, on ? 'true' : 'false'); } catch { /* nur Komfort */ }
}

/** Öffnet die Musik-App; ohne App die Web-Seite (die öffnet auf vielen Geräten die App). */
export async function openMusicApp(id: MusicAppId): Promise<boolean> {
  const app = MUSIC_APPS.find(a => a.id === id);
  if (!app) return false;
  try { await Linking.openURL(app.scheme); return true; } catch { /* App fehlt */ }
  try { await Linking.openURL(app.web); return true; } catch { return false; }
}

// ── Musik bei Ansagen leiser ─────────────────────────────────────────────────
// iOS: Für die Dauer der Ansage die Audio-Sitzung auf «duckOthers» stellen, danach
// freigeben und zurück auf «mixWithOthers», damit die Musik wieder laut wird. Android: die Sprachausgabe des Systems regelt das selbst (je nach Gerät).
// Fehler der Audio-Sitzung dürfen die Ansage und die Aufnahme nie stören.
const DUCK_MODE = { playsInSilentMode: true, allowsRecording: false, shouldPlayInBackground: true, interruptionMode: 'duckOthers' as const };
const MIX_MODE = { playsInSilentMode: true, allowsRecording: false, shouldPlayInBackground: false, interruptionMode: 'mixWithOthers' as const };

let ducking = 0;
let chain: Promise<void> = Promise.resolve();
const run = (f: () => Promise<void>) => { chain = chain.then(f).catch(() => {}); return chain; };

export function beginDuck(): Promise<void> {
  if (Platform.OS !== 'ios') return Promise.resolve();
  ducking += 1;
  if (ducking > 1) return chain;
  return run(async () => { await setAppAudioModeAsync(DUCK_MODE); await setIsAudioActiveAsync(true); });
}
export function endDuck(): Promise<void> {
  if (Platform.OS !== 'ios' || ducking === 0) return Promise.resolve();
  ducking -= 1;
  if (ducking > 0) return chain;
  // Erst im Duck-Modus freigeben (meldet anderen Apps «wieder laut»), dann zurück auf
  // Mischen und Wiedergabe in ANYVO wieder erlauben (setIsAudioActiveAsync(false) sperrt
  // sonst alle Player der App, z. B. Sprachnotizen).
  return run(async () => {
    try { await setIsAudioActiveAsync(false); } finally {
      await setAppAudioModeAsync(MIX_MODE);
      await setIsAudioActiveAsync(true);
    }
  });
}

type SpeakFn = (text: string, opts: { language?: string; onDone?: () => void; onStopped?: () => void; onError?: () => void }) => void;

/** Spricht eine Ansage; mit `duck` wird Musik anderer Apps dabei leiser. */
export async function speakAnnouncement(speak: SpeakFn, text: string, language: string, duck: boolean): Promise<void> {
  if (!duck || Platform.OS !== 'ios') { speak(text, { language }); return; }
  await beginDuck();
  let ended = false;
  let safety: ReturnType<typeof setTimeout> | undefined;
  const end = () => {
    if (ended) return;
    ended = true;
    if (safety) clearTimeout(safety);
    void endDuck();
  };
  try {
    speak(text, { language, onDone: end, onStopped: end, onError: end });
  } catch {
    end(); // Ansage fehlgeschlagen: Musik sofort wieder laut, Aufnahme läuft weiter.
    return;
  }
  // Sicherheitsnetz: nie dauerhaft leiser, falls kein Ende gemeldet wird.
  if (!ended) safety = setTimeout(end, 20_000);
}

/** Nur für Tests. */
export const __musicTest = { reset: () => { ducking = 0; chain = Promise.resolve(); }, settled: () => chain, ducking: () => ducking };
