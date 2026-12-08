import { useLocalSearchParams } from 'expo-router';
import GroupExamScreen from '@/features/training-groups/exams/GroupExamScreen';
import { WebExamFrame } from '@/features/web/WebExamFrame';

export default function GroupExamRoute() {
  const { id, groupId } = useLocalSearchParams<{ id: string; groupId?: string }>();
  return <WebExamFrame examId={typeof id === 'string' ? id : ''} groupId={typeof groupId === 'string' ? groupId : null} active="overview"><GroupExamScreen /></WebExamFrame>;
}
