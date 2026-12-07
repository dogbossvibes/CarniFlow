import { useLocalSearchParams } from 'expo-router';
import GroupPlanFormScreen from '@/features/training-groups/plans/GroupPlanFormScreen';
import { WebClubFrame } from '@/features/web/club/WebClubFrame';

export default function GroupPlanEditRoute() {
  const { groupId } = useLocalSearchParams<{ groupId?: string }>();
  return <WebClubFrame groupId={typeof groupId === 'string' ? groupId : ''} active="plans"><GroupPlanFormScreen /></WebClubFrame>;
}
