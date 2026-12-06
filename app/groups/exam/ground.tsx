import { useLocalSearchParams } from 'expo-router';
import GroupExamGroundScreen from '@/features/training-groups/exams/GroupExamGroundScreen';
import { WebExamFrame } from '@/features/web/WebExamFrame';

export default function GroupExamGroundRoute() {
  const { examId, groupId } = useLocalSearchParams<{ examId: string; groupId?: string }>();
  return <WebExamFrame examId={typeof examId === 'string' ? examId : ''} groupId={typeof groupId === 'string' ? groupId : null} active="ground"><GroupExamGroundScreen /></WebExamFrame>;
}
