import type { Dog } from '@/types';

// ── View-Model-Typen für den Dog Hub ─────────────────────────────────────────
// Bewusst entkoppelt von der DB-`Dog`-Struktur: die Screens/Komponenten arbeiten
// nur mit diesen Props. Fehlende Daten sind `null` und werden in der UI als
// „noch keine Daten / bald verfügbar" dargestellt. Keine `any`.

export type DogGender = 'male' | 'female' | null;

export interface DogIdentity {
  id:               string;
  name:             string;
  photoUrl:         string | null;   // null ⇒ Anyvo-Avatar (DogIcon)
  breed:            string | null;
  ageLabel:         string | null;   // "4 J." | "8 Mon."
  gender:           DogGender;
  discipline:       string | null;   // Hauptsparte
  statusLabel:      string | null;   // z. B. "IGP · Prüfungsvorbereitung"
  weightKg:         number | null;
  shoulderHeightCm: number | null;   // v1 immer null (kein DB-Feld)
  titles:           string[];
}

export interface DogStat { key: string; value: string; label: string; accent?: boolean }

export interface DogTrainingItem {
  id:         string;
  source:     'unit' | 'session' | 'track';
  discipline: string;
  dateLabel:  string;
  points:     number | null;   // 0..100
  /** Nur Alt-Sitzungen: z. B. 'zughund' oder 'gassi' (eigene Detailseite). */
  sessionType?: string | null;
}

export interface DogFaehrteSummary {
  thisWeek:       number;
  avgLengthLabel: string | null;
  articles:       number | null;
  angles:         number | null;
  qualityPct:     number | null;   // 0..100
  trend:          number[];        // 0..1, kleine Fortschrittslinie
}

export interface DogGoal {
  title:      string | null;       // "IGP 1"
  overallPct: number | null;       // 0..100
  parts:      { label: string; pct: number }[];
}

// Ein echtes hochgeladenes Dokument (aus dog_documents) — keine fixen Vorgaben mehr.
export interface DogDocument {
  id:        string;
  title:     string;                        // Anzeigetitel (Fallback: Kategorie-Label)
  category:  string;                        // kind-Key (Kategorie)
  fileUrl:   string | null;                 // Storage-Objektpfad → Signed-URL zum Öffnen
  fileType:  'pdf' | 'image' | 'file';
  issuedOn:  string | null;                 // yyyy-mm-dd (optional)
  createdAt: string | null;
}

export interface DogHealth {
  weightKg:        number | null;
  loadLabel:       string | null;  // Belastung, z. B. "Mittel"
  restDays:        number | null;
  intenseSessions: number | null;
  note:            string | null;
  nextVetLabel:    string | null;
}

export interface DogTrainer {
  name:        string | null;
  plan:        string | null;
  lastComment: string | null;
}

export interface DogAiTip {
  title:          string;
  hint:           string;
  recommendation: string | null;
  discipline?:    string | null;   // vorgeschlagene Sparte (Label) → Timer/Doku-Prefill
  schedule?:      { today?: string; tomorrow?: string; rest?: string };
}

export interface DogHubVM {
  identity:            DogIdentity;
  stats:               DogStat[];
  trainingsThisWeek:   number;         // Dashboard-Statuskachel
  lastTrainingLabel:   string | null;
  lastFaehrteLabel:    string | null;  // Dashboard: letzte Fährte (relativ)
  todayRecommendation: string | null;
  recentTrainings:     DogTrainingItem[];
  faehrte:             DogFaehrteSummary;
  goal:                DogGoal;
  health:              DogHealth;
  documents:           DogDocument[];
  trainer:             DogTrainer | null;
  aiTip:               DogAiTip | null;
  isDemo?:             boolean;
}

// ── Pure Label-Helfer (ohne Service-Abhängigkeit) ────────────────────────────
export function ageLabel(birth: string | null): string | null {
  if (!birth) return null;
  const months = Math.floor((Date.now() - new Date(birth).getTime()) / (30 * 24 * 3600 * 1000));
  if (months < 0) return null;
  return months < 12 ? `${months} Mon.` : `${(months / 12).toFixed(months % 12 === 0 ? 0 : 1)} J.`;
}

export function genderLabel(g: DogGender): string | null {
  return g === 'male' ? '♂ Rüde' : g === 'female' ? '♀ Hündin' : null;
}

// Canonical female-dog check (Health/Läufigkeit-Integration, 29.09.2026).
// Matches the exact comparison already used consistently everywhere else in
// this codebase (DogHubScreen.tsx's `isFemale`, DogCard.tsx, HomeHeatCard.tsx,
// add-dog.tsx/edit-dog.tsx) — `dog.gender === 'female'`, the real, canonical
// stored value (types/index.ts: `gender: 'male' | 'female' | null`). Male,
// unset (null), and any other/unexpected value are all treated as
// "not confirmed female" — never render Läufigkeit UI unless the dog is
// unambiguously female. Accepts a minimal `{ gender }` shape so callers don't
// need a full `Dog` object just to check this.
export function isFemaleDog(dog: { gender: DogGender } | null | undefined): boolean {
  return dog?.gender === 'female';
}

// DB-`Dog` → Identität (nur Basisfelder, sonst null).
export function dogToIdentity(dog: Dog): DogIdentity {
  const status = dog.discipline;
  return {
    id:               dog.id,
    name:             dog.name,
    photoUrl:         dog.photo_url,
    breed:            dog.breed,
    ageLabel:         ageLabel(dog.birth_date),
    gender:           dog.gender,
    discipline:       dog.discipline,
    statusLabel:      status,
    weightKg:         dog.weight_kg,
    shoulderHeightCm: null,
    titles:           dog.titles ?? [],
  };
}
