import { useTranslation } from 'react-i18next';
import { registerGroupResources } from '@/features/training-groups/registerResources';

// Texte für Trainer Hub Stufe 3 (Training fällt aus, Mini-Umfrage). Eigener Namespace.

const de = {
  quickCancel: 'Training fällt aus',
  quickMiniPoll: 'Mini-Umfrage',

  modeAnnounce: 'Mitteilung',
  modePoll: 'Umfrage',
  pollQuestion: 'Frage',
  pollQuestionPlaceholder: 'z. B. Welches Thema am Theorieabend?',
  pollOptions: 'Antworten',
  pollOptionPlaceholder: 'Antwort {nr}',
  pollAddOption: 'Antwort hinzufügen',
  pollRemoveOption: 'Antwort entfernen',
  pollAnonymous: 'Anonym (nur Zahlen)',
  pollAnonymousHint: 'Ohne «anonym» sehen Mitglieder die Namen aus ihrer eigenen Gruppe, nie aus anderen Gruppen.',
  pollEnds: 'Abstimmen bis',
  'ends.none': 'Offen',
  'ends.1d': 'Morgen',
  'ends.3d': '3 Tage',
  'ends.7d': '1 Woche',
  pollGroupsOnly: 'Umfragen gehen nur an Gruppen. Gewählte Einzelpersonen werden nicht gefragt.',
  pollSend: 'Umfrage senden',
  pollSent: 'Umfrage gesendet.',
  pollErrInvalid: 'Bitte Frage und mindestens 2 verschiedene Antworten eingeben.',
  pollNeedGroup: 'Wähle mindestens eine Gruppe.',

  pollBadge: 'Umfrage',
  pollVotes: '{votes} von {people} abgestimmt',
  pollUntil: 'bis {date}',
  pollClosed: 'beendet',
  pollMyVote: 'Deine Stimme: {option}',
  pollTapToVote: 'Tippe auf eine Antwort.',
  pollWithdraw: 'Stimme zurücknehmen',
  pollClose: 'Umfrage beenden',
  pollClosedToast: 'Umfrage beendet.',
  pollVoteFailed: 'Abstimmen hat nicht geklappt.',
  pollIsClosed: 'Die Umfrage ist beendet.',

  cancelTitle: 'Training fällt aus',
  whichTrainings: 'Welche Trainings?',
  noTrainings: 'Keine kommenden Trainingstage in Gruppen, die du leitest.',
  loadFailed: 'Trainingstage konnten nicht geladen werden.',
  yesCount: '{count} Zusagen',
  reason: 'Grund',
  'reason.weather': 'Wetter',
  'reason.sick': 'Krankheit',
  'reason.closed': 'Platz gesperrt',
  'reason.other': 'Anderer',
  message: 'Nachricht',
  'msg.weather': 'Wegen des Wetters trainieren wir nicht. Ein Nachholtermin folgt.',
  'msg.sick': 'Ich bin krank, das Training fällt leider aus. Ein Nachholtermin folgt.',
  'msg.closed': 'Der Platz ist gesperrt, das Training fällt aus. Ein Nachholtermin folgt.',
  'msg.other': 'Das Training fällt leider aus.',
  followUp: 'Gleich Terminumfrage für Nachholtermin',
  people: '{count} Personen bekommen eine Mitteilung. Der Trainingstag wird abgesagt, nichts wird gelöscht.',
  cancelBtn: '{count} Trainings absagen',
  confirmTitle: 'Trainings absagen?',
  confirmBody: 'Die gewählten Trainingstage werden abgesagt und alle in diesen Gruppen bekommen eine Mitteilung.',
  confirmOk: 'Absagen',
  done: '{count} Trainings abgesagt.',
  errInvalid: 'Bitte eine Nachricht eingeben.',
  errNoAccess: 'Diese Trainings kannst du nicht absagen.',
  errFailed: 'Absagen hat nicht geklappt. Bitte versuche es nochmals.',
  makeupTitle: 'Nachholtermin: {title}',
  cancel: 'Abbrechen',
};

type Dict = typeof de;

const gsw: Dict = {
  ...de,
  pollTapToVote: 'Tipp uf e Antwort.',
  pollWithdraw: 'Stimm zruggnäh',
  pollVoteFailed: 'Abstimme hät nöd klappt.',
  noTrainings: 'Kei kommendi Trainingstäg i Gruppe, wo du leitisch.',
  'msg.weather': 'Wäg em Wätter trainiered mir nöd. En Nachholtermin chunnt.',
  'msg.sick': 'Ich bi chrank, s Training fallt leider us. En Nachholtermin chunnt.',
  'msg.closed': 'De Platz isch gsperrt, s Training fallt us. En Nachholtermin chunnt.',
  'msg.other': 'S Training fallt leider us.',
  people: '{count} Persone überchömed e Mitteilig. De Trainingstag wird abgseit, nüt wird glöscht.',
  errFailed: 'Absäge hät nöd klappt. Bitte probier nomal.',
};

const en: Dict = {
  quickCancel: 'Training cancelled', quickMiniPoll: 'Quick poll',
  modeAnnounce: 'Announcement', modePoll: 'Poll', pollQuestion: 'Question', pollQuestionPlaceholder: 'e.g. Which topic for the theory evening?',
  pollOptions: 'Answers', pollOptionPlaceholder: 'Answer {nr}', pollAddOption: 'Add answer', pollRemoveOption: 'Remove answer',
  pollAnonymous: 'Anonymous (numbers only)', pollAnonymousHint: 'If not anonymous, members see names from their own group, never from other groups.',
  pollEnds: 'Vote until', 'ends.none': 'Open', 'ends.1d': 'Tomorrow', 'ends.3d': '3 days', 'ends.7d': '1 week',
  pollGroupsOnly: 'Polls only go to groups. Selected individuals are not asked.', pollSend: 'Send poll', pollSent: 'Poll sent.',
  pollErrInvalid: 'Please enter a question and at least 2 different answers.', pollNeedGroup: 'Choose at least one group.',
  pollBadge: 'Poll', pollVotes: '{votes} of {people} voted', pollUntil: 'until {date}', pollClosed: 'closed', pollMyVote: 'Your vote: {option}',
  pollTapToVote: 'Tap an answer.', pollWithdraw: 'Withdraw vote', pollClose: 'Close poll', pollClosedToast: 'Poll closed.',
  pollVoteFailed: 'Voting failed.', pollIsClosed: 'The poll is closed.',
  cancelTitle: 'Training cancelled', whichTrainings: 'Which trainings?', noTrainings: 'No upcoming training days in groups you lead.',
  loadFailed: 'Training days could not be loaded.', yesCount: '{count} yes', reason: 'Reason', 'reason.weather': 'Weather', 'reason.sick': 'Illness',
  'reason.closed': 'Ground closed', 'reason.other': 'Other', message: 'Message',
  'msg.weather': 'Because of the weather we are not training. A make-up date will follow.',
  'msg.sick': 'I am ill, training is cancelled. A make-up date will follow.',
  'msg.closed': 'The ground is closed, training is cancelled. A make-up date will follow.', 'msg.other': 'Training is unfortunately cancelled.',
  followUp: 'Start a date poll for a make-up date', people: '{count} people get an announcement. The training day is cancelled, nothing is deleted.',
  cancelBtn: 'Cancel {count} trainings', confirmTitle: 'Cancel trainings?', confirmBody: 'The selected training days are cancelled and everyone in these groups gets an announcement.',
  confirmOk: 'Cancel trainings', done: '{count} trainings cancelled.', errInvalid: 'Please enter a message.', errNoAccess: 'You cannot cancel these trainings.',
  errFailed: 'Cancelling failed. Please try again.', makeupTitle: 'Make-up date: {title}', cancel: 'Back',
};

const fr: Dict = {
  quickCancel: 'Entraînement annulé', quickMiniPoll: 'Mini-sondage',
  modeAnnounce: 'Annonce', modePoll: 'Sondage', pollQuestion: 'Question', pollQuestionPlaceholder: 'p. ex. Quel thème pour la soirée théorie ?',
  pollOptions: 'Réponses', pollOptionPlaceholder: 'Réponse {nr}', pollAddOption: 'Ajouter une réponse', pollRemoveOption: 'Retirer la réponse',
  pollAnonymous: 'Anonyme (chiffres seulement)', pollAnonymousHint: 'Sinon, les membres voient les noms de leur propre groupe, jamais d’autres groupes.',
  pollEnds: 'Voter jusqu’à', 'ends.none': 'Ouvert', 'ends.1d': 'Demain', 'ends.3d': '3 jours', 'ends.7d': '1 semaine',
  pollGroupsOnly: 'Les sondages vont seulement aux groupes. Les personnes choisies individuellement ne sont pas interrogées.',
  pollSend: 'Envoyer le sondage', pollSent: 'Sondage envoyé.', pollErrInvalid: 'Saisis une question et au moins 2 réponses différentes.',
  pollNeedGroup: 'Choisis au moins un groupe.', pollBadge: 'Sondage', pollVotes: '{votes} sur {people} ont voté', pollUntil: 'jusqu’au {date}',
  pollClosed: 'clôturé', pollMyVote: 'Ton vote : {option}', pollTapToVote: 'Touche une réponse.', pollWithdraw: 'Retirer mon vote',
  pollClose: 'Clôturer le sondage', pollClosedToast: 'Sondage clôturé.', pollVoteFailed: 'Le vote a échoué.', pollIsClosed: 'Le sondage est clôturé.',
  cancelTitle: 'Entraînement annulé', whichTrainings: 'Quels entraînements ?', noTrainings: 'Aucune journée d’entraînement à venir dans tes groupes.',
  loadFailed: 'Impossible de charger les journées.', yesCount: '{count} inscrits', reason: 'Motif', 'reason.weather': 'Météo', 'reason.sick': 'Maladie',
  'reason.closed': 'Terrain fermé', 'reason.other': 'Autre', message: 'Message',
  'msg.weather': 'À cause de la météo, nous ne nous entraînons pas. Une date de remplacement suivra.',
  'msg.sick': 'Je suis malade, l’entraînement est annulé. Une date de remplacement suivra.',
  'msg.closed': 'Le terrain est fermé, l’entraînement est annulé. Une date de remplacement suivra.', 'msg.other': 'L’entraînement est malheureusement annulé.',
  followUp: 'Lancer un sondage pour une date de remplacement', people: '{count} personnes reçoivent une annonce. La journée est annulée, rien n’est supprimé.',
  cancelBtn: 'Annuler {count} entraînements', confirmTitle: 'Annuler les entraînements ?', confirmBody: 'Les journées choisies sont annulées et tout le monde dans ces groupes reçoit une annonce.',
  confirmOk: 'Annuler', done: '{count} entraînements annulés.', errInvalid: 'Saisis un message.', errNoAccess: 'Tu ne peux pas annuler ces entraînements.',
  errFailed: 'L’annulation a échoué. Réessaie.', makeupTitle: 'Remplacement : {title}', cancel: 'Retour',
};

const it: Dict = {
  quickCancel: 'Allenamento annullato', quickMiniPoll: 'Mini-sondaggio',
  modeAnnounce: 'Comunicazione', modePoll: 'Sondaggio', pollQuestion: 'Domanda', pollQuestionPlaceholder: 'p. es. Quale tema per la serata teorica?',
  pollOptions: 'Risposte', pollOptionPlaceholder: 'Risposta {nr}', pollAddOption: 'Aggiungi risposta', pollRemoveOption: 'Rimuovi risposta',
  pollAnonymous: 'Anonimo (solo numeri)', pollAnonymousHint: 'Altrimenti i membri vedono i nomi del proprio gruppo, mai di altri gruppi.',
  pollEnds: 'Votare entro', 'ends.none': 'Aperto', 'ends.1d': 'Domani', 'ends.3d': '3 giorni', 'ends.7d': '1 settimana',
  pollGroupsOnly: 'I sondaggi vanno solo ai gruppi. Le persone scelte singolarmente non vengono interpellate.',
  pollSend: 'Invia sondaggio', pollSent: 'Sondaggio inviato.', pollErrInvalid: 'Inserisci una domanda e almeno 2 risposte diverse.',
  pollNeedGroup: 'Scegli almeno un gruppo.', pollBadge: 'Sondaggio', pollVotes: '{votes} su {people} hanno votato', pollUntil: 'fino al {date}',
  pollClosed: 'chiuso', pollMyVote: 'Il tuo voto: {option}', pollTapToVote: 'Tocca una risposta.', pollWithdraw: 'Ritira il voto',
  pollClose: 'Chiudi sondaggio', pollClosedToast: 'Sondaggio chiuso.', pollVoteFailed: 'Voto non riuscito.', pollIsClosed: 'Il sondaggio è chiuso.',
  cancelTitle: 'Allenamento annullato', whichTrainings: 'Quali allenamenti?', noTrainings: 'Nessuna giornata di allenamento nei gruppi che dirigi.',
  loadFailed: 'Impossibile caricare le giornate.', yesCount: '{count} sì', reason: 'Motivo', 'reason.weather': 'Meteo', 'reason.sick': 'Malattia',
  'reason.closed': 'Campo chiuso', 'reason.other': 'Altro', message: 'Messaggio',
  'msg.weather': 'A causa del meteo non ci alleniamo. Seguirà una data di recupero.',
  'msg.sick': 'Sono malato/a, l’allenamento è annullato. Seguirà una data di recupero.',
  'msg.closed': 'Il campo è chiuso, l’allenamento è annullato. Seguirà una data di recupero.', 'msg.other': 'Purtroppo l’allenamento è annullato.',
  followUp: 'Avvia un sondaggio per la data di recupero', people: '{count} persone ricevono una comunicazione. La giornata viene annullata, nulla viene cancellato.',
  cancelBtn: 'Annulla {count} allenamenti', confirmTitle: 'Annullare gli allenamenti?', confirmBody: 'Le giornate scelte vengono annullate e tutti nei gruppi ricevono una comunicazione.',
  confirmOk: 'Annulla', done: '{count} allenamenti annullati.', errInvalid: 'Inserisci un messaggio.', errNoAccess: 'Non puoi annullare questi allenamenti.',
  errFailed: 'Annullamento non riuscito. Riprova.', makeupTitle: 'Recupero: {title}', cancel: 'Indietro',
};

export const TRAINER_HUB3_NS = 'trainerHub3';
export const trainerHub3Resources = { de, gsw, en, fr, it };
registerGroupResources(TRAINER_HUB3_NS, trainerHub3Resources);

export function useTrainerHub3T() {
  return useTranslation(TRAINER_HUB3_NS).t;
}
