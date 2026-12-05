import type { HubEntry, HubRole } from './clubHubModel';
import type { ClubHubKey, useClubHubT } from './i18n';

export const ROLE_KEY: Record<HubRole, ClubHubKey> = { owner: 'roleOwner', organizer: 'roleOrganizer', member: 'roleMember' };

/** «Verein 6», «Verein Plus 12» (Leitung kennt die Plätze), sonst «Verein»; ohne Abo «noch nicht freigeschaltet». */
export function tierLabel(entry: HubEntry, t: ReturnType<typeof useClubHubT>): string {
  if (!entry.club) return t('notUnlocked');
  const plus = entry.club.tier === 'club_plus';
  return entry.club.seatLimit !== undefined
    ? t(plus ? 'tierClubPlus' : 'tierClub', { n: entry.club.seatLimit })
    : t(plus ? 'tierPlainPlus' : 'tierPlain');
}
