import { useLocalSearchParams } from 'expo-router';
import { TrainerWebOverview } from '@/features/trainer-hub/web/TrainerWebOverview';

/** Trainer Hub im Browser (nur Web; Zugang prüft features/web/WebRoot über web_access_v2). */
export default function TrainerWebIndex() {
  const { groupId } = useLocalSearchParams<{ groupId?: string }>();
  return <TrainerWebOverview preselectGroupId={typeof groupId === 'string' ? groupId : null} />;
}
