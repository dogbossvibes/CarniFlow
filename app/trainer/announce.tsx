import { useLocalSearchParams } from 'expo-router';
import { AnnounceScreen } from '@/features/trainer-hub/AnnounceScreen';

// Trainer Hub: Mitteilung an Gruppen und einzelne Kund:innen.
// Ohne Trainer-Modul erreichbar (z. B. Vereinsleitung über den Gruppenchat);
// die Rechte prüft der Server (group_announce) bzw. die bestehende Kundenverbindung.
export default function AnnounceRoute() {
  const { groupId } = useLocalSearchParams<{ groupId?: string }>();
  return <AnnounceScreen preselectGroupId={typeof groupId === 'string' && groupId ? groupId : undefined} />;
}
