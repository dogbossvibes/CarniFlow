import { useTranslation } from 'react-i18next';
import { registerGroupResources } from '@/features/training-groups/registerResources';

// Texte der Browser-Ansicht. Eigener Namespace, damit die App-Texte unberührt bleiben.

const de = {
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
