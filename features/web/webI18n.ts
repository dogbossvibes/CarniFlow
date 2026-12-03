import { useTranslation } from 'react-i18next';
import { registerGroupResources } from '@/features/training-groups/registerResources';

// Texte der Browser-Ansicht. Eigener Namespace, damit die App-Texte unberührt bleiben.

const de = {
  clubOnlyTitle: "Nur für Vereine",
  clubOnlyBody: "Der Planer im Browser ist für Besitzer:innen und Organisator:innen einer Vereinsgruppe mit Vereins-Abo und Vereinsplatz. Deine Prüfungen und dein Feld siehst du in der ANYVO-App.",
  accessFailedTitle: "Zugang konnte nicht geprüft werden",
  accessFailedBody: "Aus Sicherheitsgründen bleibt der Planer gesperrt, bis die Prüfung klappt. Prüfe die Verbindung und versuche es erneut.",
  signOut: "Abmelden",
  plannerTag: 'Planer',
  myGroups: 'Meine Gruppen',
  legendBarrier: "Sperrlinie",
  legendAccess: "Zufahrt",
  legendArticle: "Gegenstand",
  legendSketch: "Fährtenskizze",
  mapLoading: 'Karte wird geladen …',
  mapFailed: 'Die Karte konnte nicht geladen werden. Prüfe die Verbindung.',
  retry: 'Erneut versuchen',
  layerChImage: 'Luftbild Schweiz (swisstopo)',
  layerChMap: 'Karte Schweiz (swisstopo)',
  layerDeMap: 'Karte Deutschland (basemap.de)',
  onlyAppTitle: 'Nur in der ANYVO-App',
  onlyAppBody: 'Im Browser planst du Prüfungen und Fährtengelände deiner Gruppen. Fährten aufnehmen, GPS, Bluetooth und Offline-Karten gibt es nur in der App.',
  toGroups: 'Zu meinen Gruppen',
};
const gsw: typeof de = { ...de };
const en: typeof de = {
  clubOnlyTitle: "Clubs only",
  clubOnlyBody: "The browser planner is for owners and organisers of a club group with a club plan and club seat. You can see your exams and your field in the ANYVO app.",
  accessFailedTitle: "Access could not be checked",
  accessFailedBody: "For security the planner stays locked until the check succeeds. Check your connection and try again.",
  signOut: "Sign out",
  plannerTag: 'Planner',
  myGroups: 'My groups',
  legendBarrier: "Barrier",
  legendAccess: "Access",
  legendArticle: "Article",
  legendSketch: "Track sketch",
  mapLoading: 'Loading map …',
  mapFailed: 'The map could not be loaded. Check your connection.',
  retry: 'Try again',
  layerChImage: 'Aerial Switzerland (swisstopo)',
  layerChMap: 'Map Switzerland (swisstopo)',
  layerDeMap: 'Map Germany (basemap.de)',
  onlyAppTitle: 'Only in the ANYVO app',
  onlyAppBody: 'In the browser you plan exams and tracking grounds for your groups. Recording tracks, GPS, Bluetooth and offline maps are only available in the app.',
  toGroups: 'To my groups',
};
const fr: typeof de = {
  clubOnlyTitle: "Réservé aux clubs",
  clubOnlyBody: "Le planificateur dans le navigateur est réservé aux propriétaires et organisateurs·rices d'un groupe de club avec abonnement club et place de club. Tes examens et ton champ sont dans l'app ANYVO.",
  accessFailedTitle: "Accès non vérifié",
  accessFailedBody: "Par sécurité, le planificateur reste verrouillé jusqu'à ce que la vérification réussisse. Vérifie la connexion et réessaie.",
  signOut: "Se déconnecter",
  plannerTag: 'Planificateur',
  myGroups: 'Mes groupes',
  legendBarrier: "Ligne d'obstacle",
  legendAccess: "Accès",
  legendArticle: "Objet",
  legendSketch: "Esquisse de piste",
  mapLoading: 'Chargement de la carte …',
  mapFailed: "La carte n'a pas pu être chargée. Vérifie la connexion.",
  retry: 'Réessayer',
  layerChImage: 'Image aérienne Suisse (swisstopo)',
  layerChMap: 'Carte Suisse (swisstopo)',
  layerDeMap: 'Carte Allemagne (basemap.de)',
  onlyAppTitle: "Uniquement dans l'app ANYVO",
  onlyAppBody: "Dans le navigateur, tu planifies les examens et les terrains de pistage de tes groupes. L'enregistrement des pistes, le GPS, le Bluetooth et les cartes hors ligne sont réservés à l'app.",
  toGroups: 'Vers mes groupes',
};
const it: typeof de = {
  clubOnlyTitle: "Solo per club",
  clubOnlyBody: "Il pianificatore nel browser è per proprietari e organizzatori di un gruppo club con abbonamento club e posto club. Le tue prove e il tuo campo sono nell'app ANYVO.",
  accessFailedTitle: "Accesso non verificato",
  accessFailedBody: "Per sicurezza il pianificatore resta bloccato finché la verifica non riesce. Controlla la connessione e riprova.",
  signOut: "Esci",
  plannerTag: 'Pianificatore',
  myGroups: 'I miei gruppi',
  legendBarrier: "Linea di sbarramento",
  legendAccess: "Accesso",
  legendArticle: "Oggetto",
  legendSketch: "Schizzo della pista",
  mapLoading: 'Caricamento mappa …',
  mapFailed: 'Impossibile caricare la mappa. Controlla la connessione.',
  retry: 'Riprova',
  layerChImage: 'Foto aerea Svizzera (swisstopo)',
  layerChMap: 'Carta Svizzera (swisstopo)',
  layerDeMap: 'Carta Germania (basemap.de)',
  onlyAppTitle: "Solo nell'app ANYVO",
  onlyAppBody: "Nel browser pianifichi prove e terreni di pista dei tuoi gruppi. Registrare piste, GPS, Bluetooth e mappe offline sono disponibili solo nell'app.",
  toGroups: 'Ai miei gruppi',
};

export const WEB_NS = 'anyvoWeb';
export const webResources = { de, gsw, en, fr, it };
registerGroupResources(WEB_NS, webResources);

export type WebKey = keyof typeof de;
export function useWebT() {
  const { t } = useTranslation(WEB_NS);
  return (key: WebKey) => t(key) as string;
}
