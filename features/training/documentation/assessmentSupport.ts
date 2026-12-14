import { useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '@/lib/supabase';

// Kennt der Server die Spalte training_exercises.assessment schon (Migration 20261229120000)?
//
// Die App kann vor der Migration auf den Geräten sein. Dann würde eine gewählte Einschätzung
// beim Speichern abgelehnt. Darum zeigt die Erfassung die Auswahl erst, wenn der Server die
// Spalte nachweislich kennt. Einmal gesehen, bleibt das gemerkt (auch ohne Netz).
// Nur lesend: eine Abfrage mit limit 1, es wird nichts geschrieben.

const KEY = 'anyvo.training.assessmentSupported.v1';
let known: boolean | null = null;
let probing: Promise<boolean> | null = null;

async function probe(): Promise<boolean> {
  try {
    if ((await AsyncStorage.getItem(KEY)) === '1') return true;
  } catch { /* Speicher nicht lesbar: beim Server nachsehen */ }
  try {
    const { error } = await supabase.from('training_exercises').select('assessment').limit(1);
    if (error) return false;   // Spalte fehlt, ohne Netz oder anderer Fehler: (noch) nicht zeigen
    void AsyncStorage.setItem(KEY, '1').catch(() => {});
    return true;
  } catch { return false; }
}

/** true, sobald der Server die Spalte kennt. Ein «nein» wird beim nächsten Aufruf neu geprüft. */
export function assessmentSupported(): Promise<boolean> {
  if (known) return Promise.resolve(true);
  probing ??= probe().then(ok => { known = ok ? true : null; probing = null; return ok; });
  return probing;
}

/** Für die Erfassung: Auswahl der Einschätzung zeigen? `hint` = der Server hat das Feld schon geliefert. */
export function useAssessmentSupported(hint = false): boolean {
  const [supported, setSupported] = useState(known === true);
  useEffect(() => {
    if (supported || hint) return;
    let alive = true;
    void assessmentSupported().then(ok => { if (alive && ok) setSupported(true); });
    return () => { alive = false; };
  }, [supported, hint]);
  return supported || hint;
}

/** Nur für Tests. */
export function resetAssessmentSupportForTests(): void { known = null; probing = null; }
