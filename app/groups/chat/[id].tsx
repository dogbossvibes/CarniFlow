import { useLocalSearchParams } from 'expo-router';
import { GroupChatScreen } from '@/features/community/GroupChatScreen';

// Gruppenchat einer Trainingsgruppe (Community Stufe 3).
export default function GroupChatRoute() {
  const { id, title } = useLocalSearchParams<{ id: string; title?: string }>();
  return <GroupChatScreen groupId={typeof id === 'string' ? id : ''} groupTitle={title} />;
}
