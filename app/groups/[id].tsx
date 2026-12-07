import { useLocalSearchParams } from 'expo-router';
import GroupDetailScreen from '@/features/training-groups/GroupDetailScreen';
import { useClubFrameActive, WebClubFrame, type ClubNav } from '@/features/web/club/WebClubFrame';
import { WebClubOverview } from '@/features/web/club/WebClubOverview';

const FOCUS_NAV: Record<string, ClubNav> = { plans: 'plans', exams: 'exams', members: 'members', invite: 'invite', club: 'club' };

// App und schmale Fenster: unverändert die Gruppenseite. Browser ab 1200 px: Vereinsrahmen;
// ohne «focus» die Vereins-Übersicht, mit «focus» die Gruppenseite am gewählten Abschnitt.
export default function GroupRoute() {
  const { id, focus } = useLocalSearchParams<{ id: string; focus?: string }>();
  const groupId = typeof id === 'string' ? id : '';
  const wide = useClubFrameActive();
  if (!wide || !groupId) return <GroupDetailScreen />;
  const nav = typeof focus === 'string' ? FOCUS_NAV[focus] : undefined;
  return (
    <WebClubFrame groupId={groupId} active={nav ?? 'overview'}>
      {nav ? <GroupDetailScreen /> : <WebClubOverview groupId={groupId} />}
    </WebClubFrame>
  );
}
