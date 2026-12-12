// Welche Tabellen in «Meine Daten herunterladen» kommen und wie sie auf das eigene Konto
// eingeschränkt werden. Jede Abfrage läuft mit dem eigenen Login (Datenbankregeln/RLS gelten)
// UND filtert zusätzlich ausdrücklich auf die eigene User-ID, die eigenen Hunde oder die
// eigenen Fährten. So kommen keine Daten anderer Personen hinein, auch wenn eine Regel mehr
// zeigen würde (z. B. Hunde, die andere mit mir teilen, oder Nachrichten anderer im Gruppenchat).

/** In welcher Datei unter daten/ ein Bereich landet. */
export type ExportSection =
  | 'konto' | 'abo' | 'hunde' | 'trainings' | 'faehrten' | 'gesundheit'
  | 'pruefungsbuch' | 'ziele-termine' | 'gruppen' | 'nachrichten';

export const SECTIONS: readonly ExportSection[] = [
  'konto', 'abo', 'hunde', 'trainings', 'faehrten', 'gesundheit',
  'pruefungsbuch', 'ziele-termine', 'gruppen', 'nachrichten',
];

/**
 * Filter auf eigene Daten:
 * - `me`: Spalte = eigene User-ID
 * - `dogs`: Spalte in den IDs der eigenen Hunde (dogs.owner_id = ich)
 * - `sessions`: Spalte in den IDs der eigenen Trainings/Fährten (training_sessions.owner_id = ich)
 * - `examEntries`: Spalte in den IDs der eigenen Prüfungsmeldungen in Gruppen
 * - `inner`: über eine verknüpfte Tabelle, deren Spalte = eigene User-ID ist
 */
export type OwnFilter =
  | { by: 'me'; column: string }
  | { by: 'dogs'; column: string }
  | { by: 'sessions'; column: string }
  | { by: 'examEntries'; column: string }
  | { by: 'inner'; relation: string; column: string };

export interface TableSpec {
  /** Schlüssel in der JSON-Datei; mehrere Specs dürfen dieselbe Tabelle mit anderem Filter lesen. */
  key: string;
  table: string;
  section: ExportSection;
  filter: OwnFilter;
  /** Stabile Reihenfolge für das seitenweise Laden (Standard: id). */
  order?: readonly string[];
  /** Spalten mit Angaben anderer Personen (Namen, Kopien fremder Nachrichten), die wegfallen. */
  omit?: readonly string[];
}

const me = (column: string): OwnFilter => ({ by: 'me', column });
const dogs = (column = 'dog_id'): OwnFilter => ({ by: 'dogs', column });
const sessions = (column = 'session_id'): OwnFilter => ({ by: 'sessions', column });

export const TABLES: readonly TableSpec[] = [
  // Konto
  { key: 'profil', table: 'profiles', section: 'konto', filter: me('id') },
  { key: 'profil_fuer_kontakte', table: 'community_profiles', section: 'konto', filter: me('user_id'), order: ['user_id'] },
  { key: 'profilbild', table: 'profile_photos', section: 'konto', filter: me('user_id'), order: ['user_id'] },
  { key: 'connect_profil', table: 'connect_profiles', section: 'konto', filter: me('user_id'), order: ['user_id'] },
  { key: 'connect_privatsphaere', table: 'connect_privacy_settings', section: 'konto', filter: me('user_id'), order: ['user_id'] },
  { key: 'trainerprofil', table: 'trainer_profiles', section: 'konto', filter: me('user_id') },
  { key: 'kontakt_codes', table: 'contact_codes', section: 'konto', filter: me('user_id') },
  { key: 'mitteilungen_einstellungen', table: 'group_notify_settings', section: 'konto', filter: me('user_id'), order: ['user_id'] },
  { key: 'freischaltungen', table: 'user_capabilities', section: 'konto', filter: me('user_id'), order: ['user_id'] },

  // Abo
  { key: 'abos', table: 'subscriptions', section: 'abo', filter: me('user_id') },
  { key: 'berechtigungen', table: 'user_entitlements', section: 'abo', filter: me('user_id') },
  { key: 'vereins_reservierungen', table: 'club_group_reservations', section: 'abo', filter: me('user_id') },

  // Hunde
  { key: 'hunde', table: 'dogs', section: 'hunde', filter: me('owner_id') },
  { key: 'steckbriefe', table: 'dog_care_profiles', section: 'hunde', filter: dogs(), order: ['dog_id'] },
  { key: 'notfallkarten', table: 'dog_emergency_cards', section: 'hunde', filter: dogs() },
  { key: 'gewicht_einstellungen', table: 'dog_weight_settings', section: 'hunde', filter: dogs(), order: ['dog_id'] },
  { key: 'hundeprofile_fuer_kontakte', table: 'connect_dog_profiles', section: 'hunde', filter: dogs(), order: ['dog_id'] },
  { key: 'eigene_kategorien', table: 'custom_categories', section: 'hunde', filter: me('owner_id') },

  // Trainings
  { key: 'trainings', table: 'training_sessions', section: 'trainings', filter: me('owner_id') },
  { key: 'trainingseinheiten', table: 'training_units', section: 'trainings', filter: me('owner_id') },
  { key: 'uebungen', table: 'training_exercises', section: 'trainings', filter: { by: 'inner', relation: 'training_units', column: 'owner_id' } },
  { key: 'sprachnotizen', table: 'voice_notes', section: 'trainings', filter: me('user_id') },
  { key: 'eigene_kommentare', table: 'training_comments', section: 'trainings', filter: me('author_id') },
  { key: 'geteilte_trainings', table: 'shared_trainings', section: 'trainings', filter: me('owner_id') },
  { key: 'auswertungen', table: 'training_analysis', section: 'trainings', filter: dogs() },
  { key: 'empfehlungen', table: 'training_recommendations', section: 'trainings', filter: dogs() },
  { key: 'hinweise', table: 'ai_insights', section: 'trainings', filter: me('user_id') },
  { key: 'trainings_alt', table: 'trainings', section: 'trainings', filter: me('user_id') },
  { key: 'verknuepfte_faehrten', table: 'training_unit_tracks', section: 'trainings', filter: me('owner_id') },

  // Fährten (Geometrie zusätzlich als GPX unter faehrten/)
  { key: 'punkte', table: 'track_points', section: 'faehrten', filter: sessions(), order: ['session_id', 'timestamp', 'id'] },
  { key: 'marker', table: 'track_markers', section: 'faehrten', filter: sessions() },
  { key: 'absuchen', table: 'track_runs', section: 'faehrten', filter: sessions() },
  { key: 'aufzeichnung_rohdaten', table: 'track_engine_sessions', section: 'faehrten', filter: sessions(), order: ['session_id'] },
  { key: 'freigaben_an_trainer', table: 'track_shares', section: 'faehrten', filter: me('owner_user_id') },
  { key: 'eigene_rueckmeldungen', table: 'track_feedback', section: 'faehrten', filter: me('author_user_id') },

  // Gesundheit
  { key: 'eintraege', table: 'dog_health_entries', section: 'gesundheit', filter: me('owner_id') },
  { key: 'erkrankungen', table: 'dog_health_conditions', section: 'gesundheit', filter: me('owner_id') },
  { key: 'medikamente', table: 'dog_health_medications', section: 'gesundheit', filter: me('owner_id') },
  { key: 'medikamente_gaben', table: 'dog_health_medication_administrations', section: 'gesundheit', filter: me('owner_id') },
  { key: 'impfungen', table: 'dog_health_vaccinations', section: 'gesundheit', filter: me('owner_id') },
  { key: 'entwurmungen', table: 'dog_deworming_entries', section: 'gesundheit', filter: me('owner_id') },
  { key: 'koerperzustand', table: 'dog_body_condition_scores', section: 'gesundheit', filter: me('owner_id') },
  { key: 'laeufigkeiten', table: 'dog_heat_cycles', section: 'gesundheit', filter: me('owner_id') },
  { key: 'laeufigkeit_beobachtungen', table: 'dog_heat_observations', section: 'gesundheit', filter: me('owner_id') },
  { key: 'laeufigkeit_phasen', table: 'dog_heat_phases', section: 'gesundheit', filter: me('owner_id') },
  { key: 'tierarzttermine', table: 'dog_vet_appointments', section: 'gesundheit', filter: me('owner_id') },
  { key: 'dokumente', table: 'dog_documents', section: 'gesundheit', filter: me('owner_id') },
  { key: 'freigaben', table: 'dog_health_access_grants', section: 'gesundheit', filter: me('owner_id') },

  // Prüfungsbuch
  { key: 'pruefungen', table: 'dog_exam_results', section: 'pruefungsbuch', filter: me('owner_id') },
  { key: 'links', table: 'dog_exam_links', section: 'pruefungsbuch', filter: me('owner_id') },
  { key: 'freigaben', table: 'dog_exam_access_grants', section: 'pruefungsbuch', filter: me('owner_id') },

  // Ziele und Termine
  { key: 'ziele', table: 'dog_goals', section: 'ziele-termine', filter: me('owner_id') },
  { key: 'termine', table: 'calendar_events', section: 'ziele-termine', filter: me('owner_id') },

  // Gruppen: nur eigene Mitgliedschaften und was die eigenen Hunde betrifft, keine Mitgliederlisten.
  { key: 'eigene_gruppen', table: 'training_private_groups', section: 'gruppen', filter: me('owner_id') },
  { key: 'mitgliedschaften', table: 'training_private_members', section: 'gruppen', filter: me('user_id'), order: ['group_id', 'user_id'] },
  { key: 'teilnahmen', table: 'training_private_participants', section: 'gruppen', filter: me('user_id'), order: ['user_id', 'dog_id'] },
  { key: 'beitrittsanfragen', table: 'training_private_join_requests', section: 'gruppen', filter: me('user_id') },
  { key: 'pruefungshelfer', table: 'training_private_exam_helpers', section: 'gruppen', filter: me('user_id') },
  { key: 'pruefungsmeldungen', table: 'training_private_exam_entries', section: 'gruppen', filter: me('handler_id') },
  { key: 'pruefungsergebnisse', table: 'training_private_exam_results', section: 'gruppen', filter: { by: 'examEntries', column: 'entry_id' }, order: ['entry_id'] },
  { key: 'trainingsplan', table: 'training_private_plan_entries', section: 'gruppen', filter: me('handler_id'), omit: ['layer_response'] },
  { key: 'gruppenfaehrten', table: 'training_private_tracks', section: 'gruppen', filter: me('handler_id') },
  { key: 'gruppenauswertungen', table: 'training_private_evaluations', section: 'gruppen', filter: me('handler_id'), order: ['track_id'], omit: ['layer_name'] },
  { key: 'anmeldungen', table: 'training_plan_signups', section: 'gruppen', filter: me('user_id'), order: ['plan_id', 'user_id'] },
  { key: 'anwesenheit', table: 'training_plan_attendance', section: 'gruppen', filter: me('user_id'), order: ['plan_id', 'user_id'] },
  { key: 'umfrage_teilnahmen', table: 'umfrage_teilnahme', section: 'gruppen', filter: me('user_id'), order: ['umfrage_id', 'user_id'] },
  { key: 'umfrage_antworten', table: 'umfrage_antworten', section: 'gruppen', filter: me('user_id'), order: ['umfrage_id', 'termin_id'] },
  { key: 'umfrage_stimmen', table: 'group_chat_poll_votes', section: 'gruppen', filter: me('user_id'), order: ['message_id', 'user_id'] },
  { key: 'geteilte_erfolge', table: 'community_shares', section: 'gruppen', filter: me('author_id') },
  { key: 'pfoten', table: 'community_share_reactions', section: 'gruppen', filter: me('user_id'), order: ['share_id', 'user_id'] },
  { key: 'eigene_trainingstage', table: 'training_plans', section: 'gruppen', filter: me('trainer_id') },
  { key: 'eigene_terminumfragen', table: 'trainer_umfragen', section: 'gruppen', filter: me('trainer_id') },
  { key: 'live_freigaben', table: 'training_live_grants', section: 'gruppen', filter: me('owner_id') },

  // Nachrichten: nur selbst geschriebene.
  { key: 'gruppenchat', table: 'group_chat_messages', section: 'nachrichten', filter: me('sender_id') },
  { key: 'kontakt_chats', table: 'connection_messages', section: 'nachrichten', filter: me('sender_id') },
  { key: 'gesendete_kontaktanfragen', table: 'contact_requests', section: 'nachrichten', filter: me('from_user_id') },
  { key: 'kontakte_eigene', table: 'connections', section: 'nachrichten', filter: me('owner_user_id') },
  { key: 'kontakte_bei_anderen', table: 'connections', section: 'nachrichten', filter: me('connected_user_id') },
  { key: 'freundschaftsanfragen', table: 'connect_friendships', section: 'nachrichten', filter: me('requester_user_id') },
  // Eigene Meldungen ohne die Kopie fremder Nachrichten (context).
  { key: 'eigene_meldungen', table: 'community_reports', section: 'nachrichten', filter: me('reporter_id'), omit: ['context'] },
];

