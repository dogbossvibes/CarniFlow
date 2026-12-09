import { useLocalSearchParams } from 'expo-router';
import GroupPlanScreen from '@/features/training-groups/plans/GroupPlanScreen';
import { WebClubFrame } from '@/features/web/club/WebClubFrame';

export default function GroupPlanRoute() {
  const { groupId } = useLocalSearchParams<{ groupId?: string }>();
  return <WebClubFrame groupId={typeof groupId === 'string' ? groupId : ''} active="plans"><GroupPlanScreen /></WebClubFrame>;
}
