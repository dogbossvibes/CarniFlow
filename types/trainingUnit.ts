// Multi-Übungs-Trainingsmodell: eine Einheit (TrainingUnit) enthält mehrere
// Übungen (TrainingExercise) über mehrere Sparten hinweg.

export type TrainingUnitStatus = 'active' | 'completed';

export interface AudioFile {
  url:        string;
  duration:   string;        // z.B. "1:23"
  transcript: string | null; // optional, später per STT
}

export interface TrainingUnit {
  id:           string;
  owner_id:     string;
  dog_id:       string;
  session_date: string;
  started_at:   string | null;
  ended_at:     string | null;
  duration_sec: number | null;
  rating:       number | null;   // Live-Flow: 1–5 Sterne
  score:        number | null;   // Dokumentation: Gesamtbewertung 1–10
  notes:        string | null;
  photos:       string[];
  videos:       string[];
  audio_files:  AudioFile[];
  // Analytics-Metriken (1–5, optional) — Basis für KI-Auswertung
  motivation:      number | null;
  konzentration:   number | null;
  praezision:      number | null;
  ausdauer:        number | null;
  trieblage:       number | null;
  impulskontrolle: number | null;
  shared_with_trainer: boolean;
  status:       TrainingUnitStatus;
  created_at:   string;
  dog?:         { name: string };
  exercises?:   TrainingExercise[];
}

export interface TrainingExercise {
  // Optional additive backend identity; absent legacy rows are never matched
  // solely by their potentially ambiguous display name.
  exercise_identity_id?: string | null;
  discipline_key?: string | null;
  id?:           string;
  unit_id?:      string;
  discipline:    string;        // Fährte | Unterordnung | Schutzdienst | <eigene>
  exercise_name: string;
  rating:        number | null;
  // Additiv (T-184): 'lernstufe' = rating ist Lernstufe 1/2/4/5.
  // Leer/fehlend = alte Sternebewertung 1–5, wird nie umgedeutet.
  rating_scale?: 'lernstufe' | null;
  // Additiv (Trainingsdoku 14.12.2026): freiwillige Einschätzung des HEUTIGEN
  // Trainings, getrennt vom Ausbildungsstand. Fehlt bei alten Einträgen und
  // solange die Migration 20261229120000 nicht angewendet ist.
  assessment?: 'sehr_gut' | 'gut' | 'durchzogen' | 'schwierig' | null;
  notes:         string | null;
  duration_sec:  number | null;
  seq_index:     number;
  created_at?:   string;
}

export type NewTrainingUnit = Pick<TrainingUnit, 'dog_id' | 'session_date'>;
