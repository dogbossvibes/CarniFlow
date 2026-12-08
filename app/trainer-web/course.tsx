import { useLocalSearchParams } from 'expo-router';
import { TrainerWebCourse } from '@/features/trainer-hub/web/TrainerWebCourse';

/** Kurs mit Anwesenheit als Tabelle im Browser. */
export default function TrainerWebCoursePage() {
  const { groupId } = useLocalSearchParams<{ groupId?: string }>();
  return <TrainerWebCourse groupId={typeof groupId === 'string' ? groupId : null} />;
}
