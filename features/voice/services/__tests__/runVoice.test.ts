import { FIELD_COMMAND_HINT_KEYS, FIELD_CONTEXT_STRINGS, parseFieldCommand } from '../fieldVoiceCommands';
import { createFieldVoiceController, END_CONFIRM_MS } from '../fieldVoiceController';
import { runVoiceStep, trailVoiceStep } from '../runVoiceBridge';
import { statusParts } from '../voiceFeedback';
import { deCH } from '@/i18n/de-CH';
import { gswCH } from '@/i18n/gsw-CH';
import { fr } from '@/i18n/locales/fr';
import { it as itLocale } from '@/i18n/locales/it';
import { en } from '@/i18n/locales/en';

const run = (t: string) => parseFieldCommand(t, 'run');
const trail = (t: string) => parseFieldCommand(t, 'trail');

describe('Zughund-Lauf: Befehle', () => {
  it.each([['Pause', 'PAUSE'], ['Lauf Pause', 'PAUSE'], ['pausieren', 'PAUSE'], ['Weiter', 'RESUME'], ['weiterlaufen', 'RESUME'],
    ['Lauf weiter', 'RESUME'], ['Wie weit', 'STATUS'], ['Wie weit?', 'STATUS'], ['Status', 'STATUS'], ['Stopp', 'END'], ['Lauf beenden', 'END'], ['Ja', 'CONFIRM']])(
    '%s → %s', (text, type) => { expect(run(text)?.type).toBe(type); });

  it('Hundekommandos und Gespräch lösen nichts aus', () => {
    for (const t of ['Halt', 'Steh', 'Hike', 'Gee', 'Easy', 'Fuss', 'mach mal eine Pause bitte jetzt gleich']) expect(run(t)).toBeNull();
  });

  it('Fährtenbefehle gelten beim Lauf nicht und umgekehrt', () => {
    expect(run('Winkel links')).toBeNull();
    expect(run('Gegenstand gefunden')).toBeNull();
    expect(parseFieldCommand('Pause', 'lay')).toBeNull();
    expect(parseFieldCommand('Wie weit', 'search')).toBeNull();
    // «Weiter» bleibt bei der Fährte ein «Nein» zur Ende-Rückfrage (unverändert).
    expect(parseFieldCommand('weiter', 'lay')).toEqual({ type: 'CANCEL' });
  });

  it('Mantrailing kennt nur Ende, Ja, Nein', () => {
    expect(trail('Ende')).toEqual({ type: 'END' });
    expect(trail('Trail beenden')).toEqual({ type: 'END' });
    expect(trail('Ja')).toEqual({ type: 'CONFIRM' });
    expect(trail('Nein')).toEqual({ type: 'CANCEL' });
    expect(trail('Pause')).toBeNull();
    expect(trail('Gegenstand gefunden')).toBeNull();
  });

  it('Erkennungshilfen werden selbst erkannt', () => {
    for (const t of FIELD_CONTEXT_STRINGS.run) expect(run(t)).not.toBeNull();
    for (const t of FIELD_CONTEXT_STRINGS.trail) expect(trail(t)).not.toBeNull();
  });
});

describe('Zughund-Lauf: Ablauf', () => {
  it('«Stopp» beendet nie sofort, erst «Ja»', () => {
    const c = createFieldVoiceController('run');
    expect(runVoiceStep(c.handle('Stopp', 0)).run).toBe('ask_end');
    expect(runVoiceStep(c.handle('Ja', 2000)).run).toBe('finish');
  });
  it('«Ja» ohne Rückfrage tut nichts; zu spätes «Ja» auch nicht', () => {
    const c = createFieldVoiceController('run');
    expect(runVoiceStep(c.handle('Ja', 0)).run).toBe('none');
    c.handle('Stopp', 10_000);
    expect(runVoiceStep(c.handle('Ja', 10_000 + END_CONFIRM_MS + 1)).run).toBe('none');
  });
  it('«Weiter» während der Rückfrage heisst: nicht beenden', () => {
    const c = createFieldVoiceController('run');
    c.handle('Stopp', 0);
    expect(runVoiceStep(c.handle('Weiter', 1500)).run).toBe('end_cancelled');
    expect(runVoiceStep(c.handle('Ja', 2500)).run).toBe('none');
  });
  it('Antippen in der Rückfrage (cancelEnd): späteres «Ja» beendet nicht', () => {
    const c = createFieldVoiceController('run');
    c.handle('Stopp', 0);
    c.cancelEnd();
    expect(runVoiceStep(c.handle('Ja', 1000)).run).toBe('none');
  });
  it('Pause, Weiter, Stand', () => {
    const c = createFieldVoiceController('run');
    expect(runVoiceStep(c.handle('Pause', 0))).toEqual({ run: 'pause', speakKey: 'voiceField.paused' });
    expect(runVoiceStep(c.handle('Weiter', 3000))).toEqual({ run: 'resume', speakKey: 'voiceField.resumed' });
    expect(runVoiceStep(c.handle('Wie weit', 6000))).toEqual({ run: 'status' });
  });
  it('Doppelt erkannte Äusserung zählt einmal', () => {
    const c = createFieldVoiceController('run');
    expect(runVoiceStep(c.handle('Pause', 0)).run).toBe('pause');
    expect(runVoiceStep(c.handle('Pause', 300)).run).toBe('none');
  });
  it('Mantrailing: Pause/Stand ohne Wirkung, Ende mit Ja', () => {
    const c = createFieldVoiceController('trail');
    expect(trailVoiceStep(c.handle('Ende', 0)).run).toBe('ask_end');
    expect(trailVoiceStep(c.handle('Ja', 1000)).run).toBe('finish');
  });
  it('Stand-Ansage rundet', () => {
    expect(statusParts(3420, 1028)).toEqual({ km: '3.4', min: 17 });
    expect(statusParts(0, -5)).toEqual({ km: '0.0', min: 0 });
  });
});

describe('Texte', () => {
  const keys = ['voiceCard.sub', 'voiceCard.say', 'voiceCard.sayGerman', 'voiceCard.note', 'voiceEnd.title.run', 'voiceEnd.title.lay',
    'voiceEnd.title.search', 'voiceEnd.title.trail', 'voiceEnd.body', 'voiceEnd.confirm', 'voiceEnd.cancel', 'voiceField.paused',
    'voiceField.resumed', 'voiceField.statusRun', 'holdAlt.title', 'holdAlt.body', 'holdAlt.confirm', 'profile.tapInsteadOfHold',
    'profile.tapInsteadOfHoldSub', 'track.announceOn', 'track.announceOff',
    ...Object.values(FIELD_COMMAND_HINT_KEYS).flat()];
  it.each([['de', deCH], ['gsw', gswCH], ['fr', fr], ['it', itLocale], ['en', en]] as const)('%s hat alle Texte', (_l, dict) => {
    for (const k of keys) expect((dict as Record<string, string>)[k]).toBeTruthy();
  });
  it('Befehle sind in allen Sprachen die deutschen Wörter (Erkennung ist Deutsch)', () => {
    for (const k of Object.values(FIELD_COMMAND_HINT_KEYS).flat()) {
      for (const d of [gswCH, fr, itLocale, en]) expect((d as Record<string, string>)[k]).toBe((deCH as Record<string, string>)[k]);
    }
  });
});
