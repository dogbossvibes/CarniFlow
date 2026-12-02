import { useLocalSearchParams } from 'expo-router';
import { ProfileViewScreen } from '@/features/community/ProfileViewScreen';

// Profil einer Person, so wie sie es für Kontakte und Gruppen freigibt.
export default function CommunityProfileRoute() {
  const { userId, name, connectionId } = useLocalSearchParams<{ userId: string; name?: string; connectionId?: string }>();
  return <ProfileViewScreen userId={userId} fallbackName={name} connectionId={connectionId} />;
}
