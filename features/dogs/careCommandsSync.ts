import { onCommandsChanged } from '@/features/dogs/dogCommands';
import { syncCareCommands } from '@/services/dogCareService';

// Hält die Kommando-Kopie im Betreuungs-Steckbrief aktuell, wenn der Besitzer
// ein Kommando anlegt, ändert, löscht oder als Favorit markiert. Die lokale
// Kommandoliste wird dabei nur gelesen. Einmal beim App-Start registrieren.
let registered = false;
export function registerCareCommandsSync(): void {
  if (registered) return;
  registered = true;
  onCommandsChanged((dogId, list) => { void syncCareCommands(dogId, list); });
}
