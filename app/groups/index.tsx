import { ActivityIndicator, View } from 'react-native';
import { Redirect, useLocalSearchParams } from 'expo-router';
import { C } from '@/constants/colors';
import GroupsOverviewScreen from '@/features/training-groups/GroupsOverviewScreen';
import { isLead } from '@/features/club-hub/clubHubModel';
import { useClubHub } from '@/features/club-hub/useClubHub';
import { useClubFrameActive } from '@/features/web/club/WebClubFrame';

// App und schmale Fenster: unverändert die Gruppenliste. Browser ab 1200 px: direkt in die
// Übersicht des (zuletzt gewählten) Vereins, den das Konto leitet. «?all=1» zeigt die Liste.
export default function GroupsRoute() {
  const { all } = useLocalSearchParams<{ all?: string }>();
  const wide = useClubFrameActive();
  if (!wide || all === '1') return <GroupsOverviewScreen />;
  return <ClubLanding />;
}

function ClubLanding() {
  const hub = useClubHub();
  if (hub.status === 'loading') {
    return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator size="large" color={C.trackPrimary} /></View>;
  }
  const target = hub.selected && hub.selected.club && isLead(hub.selected) ? hub.selected.groupId : null;
  if (!target) return <GroupsOverviewScreen />;
  return <Redirect href={{ pathname: '/groups/[id]', params: { id: target } } as never} />;
}
