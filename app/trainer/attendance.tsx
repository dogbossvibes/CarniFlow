import { useLocalSearchParams } from 'expo-router';
import { AttendanceScreen } from '@/features/trainer-hub/AttendanceScreen';

// Kurs mit Anwesenheit für einen Trainingstag. Rechte prüft der Server (plan_attendance_list/_set).
export default function AttendanceRoute() {
  const { planId } = useLocalSearchParams<{ planId?: string }>();
  return <AttendanceScreen planId={typeof planId === 'string' ? planId : ''} />;
}
