import { useTranslation } from 'react-i18next';
import { registerGroupResources } from '@/features/training-groups/registerResources';

// Trainer Hub im Browser und Trainingserinnerung (Freigabe Mockup 2026-12-07).

const de = {
  reminderLabel: 'Erinnerung an die Teilnehmenden',
  'rem.none': 'Keine',
  'rem.60': '1 Std. vorher',
  'rem.120': '2 Std. vorher',
  'rem.180': '3 Std. vorher',
  'rem.720': '12 Std. vorher',
  'rem.1440': '1 Tag vorher',
  'rem.2880': '2 Tage vorher',
  reminderHint: 'Alle Mitglieder, die nicht abgesagt haben, bekommen eine Push mit Titel und Uhrzeit, ohne Treffpunkt. Bei Entwürfen erst, wenn du den Termin veröffentlichst.',
  reminderShort: 'Erinnerung {when}',
  reminderFailed: 'Der Trainingstag ist gespeichert, die Erinnerung aber nicht. Bitte später nochmals einstellen.',
  hubTag: 'Trainer Hub',
  switchClub: 'Vereins-Planer',
  switchTrainer: 'Trainer Hub',
  sideOverview: 'Übersicht',
  sideGroups: 'Meine Gruppen',
  sideCourses: 'Kurse & Anwesenheit',
  sideAppHint: 'Chat, GPS und Fährten bleiben in der App.',
  synced: 'Mit der App verbunden',
  nextTrainings: 'Nächste Trainings',
  noTrainings: 'Keine kommenden Trainingstage.',
  yesOf: '{yes} zugesagt',
  newPlan: '+ Trainingstag',
  polls: 'Umfragen',
  noPolls: 'Keine Umfragen in den letzten 30 Tagen.',
  pollVotes: '{votes} von {people}',
  anonymous: 'anonym',
  groupsCount: '{count} Gruppen',
  untilDate: 'bis {date}',
  lastAnnouncements: 'Letzte Mitteilungen',
  noAnnouncements: 'Noch keine Mitteilungen.',
  readCount: '{count} gelesen',
  compose: 'Neue Mitteilung',
  to: 'An',
  title: 'Titel',
  text: 'Text',
  titlePlaceholder: 'z. B. Training am Montag in der Halle',
  pin: 'Anheften (3 Tage)',
  send: 'An {count} Personen senden',
  sendNoGroup: 'Gruppe wählen',
  sent: 'Mitteilung gesendet.',
  sendFailed: 'Senden hat nicht geklappt.',
  sendInvalid: 'Bitte Titel oder Text eingeben.',
  sendRateLimited: 'Zu viele Mitteilungen in kurzer Zeit. Bitte etwas warten.',
  quietNow: 'Es ist {time} Uhr. Die Push kommt erst um 7 Uhr, in der App ist die Mitteilung sofort sichtbar.',
  loadFailed: 'Laden hat nicht geklappt.',
  retry: 'Erneut versuchen',
  courseTitle: 'Kurse & Anwesenheit',
  coursePick: 'Gruppe wählen',
  courseSummary: '{total} Termine · {held} durchgeführt',
  courseTapHint: 'Klick auf ein Feld: ✓ → E → – → leer',
  colPerson: 'Teilnehmende',
  colQuota: 'Quote',
  courseEmpty: 'Noch keine veröffentlichten Trainingstage in dieser Gruppe.',
  courseNoPeople: 'Noch keine Mitglieder.',
  confirmation: 'Kursbestätigung',
  confirmationHint: 'Teilnehmende erstellen ihre Bestätigung selbst in der App. Hier siehst du, wer die Mindestquote erreicht.',
  minLabel: 'Mindestens',
  minNone: 'Keine Mindestquote',
  minOf: '{min} von {total} Terminen',
  reached: 'erreicht',
  notReached: 'noch offen',
  homework: 'Hausaufgabe senden',
  print: 'Drucken',
  saveFailed: 'Speichern hat nicht geklappt.',
  trainerOnlyTitle: 'Nur für Trainer:innen und Vereine',
  trainerOnlyBody: 'Der Browser ist für Personen, die eine Trainingsgruppe leiten oder dort Trainer:in sind, und für Vereine mit Vereins-Abo. Alles andere findest du in der ANYVO-App.',
  minQuotaApp: 'Mindestquote: {min} Termine',
};

type Dict = typeof de;

const gsw: Dict = {
  ...de,
  reminderLabel: 'Erinnerig a d Teilnehmende',
  'rem.none': 'Keini',
  reminderShort: 'Erinnerig {when}',
  synced: 'Mit de App verbunde',
  noTrainings: 'Kei kommendi Trainingstäg.',
};

const en: Dict = {
  reminderLabel: 'Reminder for participants',
  'rem.none': 'None', 'rem.60': '1 h before', 'rem.120': '2 h before', 'rem.180': '3 h before', 'rem.720': '12 h before',
  'rem.1440': '1 day before', 'rem.2880': '2 days before',
  reminderHint: 'All members who have not declined get a push with title and time, without meeting point. For drafts only once you publish the date.',
  reminderShort: 'Reminder {when}',
  reminderFailed: 'The training day is saved, but the reminder is not. Please set it again later.',
  hubTag: 'Trainer Hub', switchClub: 'Club planner', switchTrainer: 'Trainer Hub',
  sideOverview: 'Overview', sideGroups: 'My groups', sideCourses: 'Courses & attendance', sideAppHint: 'Chat, GPS and tracks stay in the app.',
  synced: 'Connected to the app', nextTrainings: 'Next trainings', noTrainings: 'No upcoming training days.', yesOf: '{yes} confirmed',
  newPlan: '+ Training day', polls: 'Polls', noPolls: 'No polls in the last 30 days.', pollVotes: '{votes} of {people}', anonymous: 'anonymous',
  groupsCount: '{count} groups', untilDate: 'until {date}', lastAnnouncements: 'Latest announcements', noAnnouncements: 'No announcements yet.',
  readCount: '{count} read', compose: 'New announcement', to: 'To', title: 'Title', text: 'Text', titlePlaceholder: 'e.g. Monday training in the hall',
  pin: 'Pin (3 days)', send: 'Send to {count} people', sendNoGroup: 'Choose a group', sent: 'Announcement sent.', sendFailed: 'Sending failed.',
  sendInvalid: 'Please enter a title or text.', sendRateLimited: 'Too many announcements in a short time. Please wait a little.',
  quietNow: 'It is {time}. The push arrives at 7:00, the announcement is visible in the app right away.',
  loadFailed: 'Loading failed.', retry: 'Try again', courseTitle: 'Courses & attendance', coursePick: 'Choose group',
  courseSummary: '{total} dates · {held} held', courseTapHint: 'Click a cell: ✓ → E → – → empty', colPerson: 'Participants', colQuota: 'Rate',
  courseEmpty: 'No published training days in this group yet.', courseNoPeople: 'No members yet.', confirmation: 'Course confirmation',
  confirmationHint: 'Participants create their confirmation themselves in the app. Here you see who reaches the minimum.',
  minLabel: 'At least', minNone: 'No minimum', minOf: '{min} of {total} dates', reached: 'reached', notReached: 'not yet',
  homework: 'Send homework', print: 'Print', saveFailed: 'Saving failed.',
  trainerOnlyTitle: 'For trainers and clubs only',
  trainerOnlyBody: 'The browser is for people who lead a training group or are a trainer there, and for clubs with a club subscription. Everything else is in the ANYVO app.',
  minQuotaApp: 'Minimum: {min} dates',
};

const fr: Dict = {
  ...en,
  reminderLabel: 'Rappel aux participant·es',
  'rem.none': 'Aucun', 'rem.60': '1 h avant', 'rem.120': '2 h avant', 'rem.180': '3 h avant', 'rem.720': '12 h avant',
  'rem.1440': '1 jour avant', 'rem.2880': '2 jours avant',
  reminderHint: 'Tous les membres qui ne se sont pas désistés reçoivent une notification avec le titre et l’heure, sans lieu de rendez-vous. Pour les brouillons, seulement après publication.',
  reminderShort: 'Rappel {when}',
  reminderFailed: 'La journée est enregistrée, mais pas le rappel. Réessaie plus tard.',
  sideOverview: 'Aperçu', sideGroups: 'Mes groupes', sideCourses: 'Cours & présences', synced: 'Connecté à l’app',
  nextTrainings: 'Prochains entraînements', compose: 'Nouvelle annonce', polls: 'Sondages', lastAnnouncements: 'Dernières annonces',
  courseTitle: 'Cours & présences', confirmation: 'Attestation de cours', minQuotaApp: 'Minimum : {min} séances',
};

const it: Dict = {
  ...en,
  reminderLabel: 'Promemoria ai partecipanti',
  'rem.none': 'Nessuno', 'rem.60': '1 h prima', 'rem.120': '2 h prima', 'rem.180': '3 h prima', 'rem.720': '12 h prima',
  'rem.1440': '1 giorno prima', 'rem.2880': '2 giorni prima',
  reminderHint: 'Tutti i membri che non hanno disdetto ricevono una notifica con titolo e ora, senza luogo d’incontro. Per le bozze solo dopo la pubblicazione.',
  reminderShort: 'Promemoria {when}',
  reminderFailed: 'La giornata è salvata, il promemoria no. Riprova più tardi.',
  sideOverview: 'Panoramica', sideGroups: 'I miei gruppi', sideCourses: 'Corsi & presenze', synced: 'Collegato all’app',
  nextTrainings: 'Prossimi allenamenti', compose: 'Nuova comunicazione', polls: 'Sondaggi', lastAnnouncements: 'Ultime comunicazioni',
  courseTitle: 'Corsi & presenze', confirmation: 'Attestato del corso', minQuotaApp: 'Minimo: {min} incontri',
};

export const TRAINER_WEB_NS = 'trainerWeb';
export const trainerWebResources = { de, gsw, en, fr, it };
registerGroupResources(TRAINER_WEB_NS, trainerWebResources);

export type TrainerWebKey = keyof Dict;
export function useTrainerWebT() {
  return useTranslation(TRAINER_WEB_NS).t;
}
