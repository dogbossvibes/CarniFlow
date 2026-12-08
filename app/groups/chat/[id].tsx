import { useLocalSearchParams } from 'expo-router';
import { GroupChatScreen } from '@/features/community/GroupChatScreen';
import { WebClubFrame } from '@/features/web/club/WebClubFrame';

// Gruppenchat einer Trainingsgruppe (Community Stufe 3). Im Browser im Vereinsrahmen.
export default function GroupChatRoute() {
  const { id, title } = useLocalSearchParams<{ id: string; title?: string }>();
  const groupId = typeof id === 'string' ? id : '';
  return <WebClubFrame groupId={groupId} active="chat"><GroupChatScreen groupId={groupId} groupTitle={title} /></WebClubFrame>;
}
