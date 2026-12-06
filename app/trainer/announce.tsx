import { useLocalSearchParams } from 'expo-router';
import { AnnounceScreen } from '@/features/trainer-hub/AnnounceScreen';

// Trainer Hub: Mitteilung oder Mini-Umfrage an Gruppen (Mitteilung auch an einzelne Kund:innen).
// Ohne Trainer-Modul erreichbar (z. B. Vereinsleitung über den Gruppenchat);
// die Rechte prüft der Server (group_announce, group_poll_create) bzw. die bestehende Kundenverbindung.
export default function AnnounceRoute() {
  const { groupId, mode } = useLocalSearchParams<{ groupId?: string; mode?: string }>();
  return (
    <AnnounceScreen
      preselectGroupId={typeof groupId === 'string' && groupId ? groupId : undefined}
      initialMode={mode === 'poll' ? 'poll' : 'announce'}
    />
  );
}
