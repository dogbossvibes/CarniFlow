import { useLocalSearchParams } from 'expo-router';
import GroupExamResultScreen from '@/features/training-groups/exams/GroupExamResultScreen';
import { WebExamFrame } from '@/features/web/WebExamFrame';

export default function GroupExamResultRoute() {
  const { examId, groupId } = useLocalSearchParams<{ examId: string; groupId?: string }>();
  return <WebExamFrame examId={typeof examId === 'string' ? examId : ''} groupId={typeof groupId === 'string' ? groupId : null} active="overview"><GroupExamResultScreen /></WebExamFrame>;
}
