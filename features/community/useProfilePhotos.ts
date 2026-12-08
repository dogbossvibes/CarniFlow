import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { queryClient } from '@/lib/queryClient';
import { fetchProfilePhotos } from '@/services/profilePhotoService';
import { normalizeIds, type ProfilePhoto, type ProfilePhotoMap } from './profilePhotoModel';

const EMPTY: ProfilePhotoMap = new Map();
export const PROFILE_PHOTOS_KEY = 'profile-photos';

/**
 * Profilbilder für mehrere Personen (eine Abfrage pro Liste). Signierte Links
 * gelten 1 h; nach 30 min wird neu geholt. Ohne Bild oder bei einem Fehler
 * fehlt der Eintrag, die Ansicht zeigt dann die Initialen wie bisher.
 */
export function useProfilePhotos(ids: readonly (string | null | undefined)[]): ProfilePhotoMap {
  const key = useMemo(() => normalizeIds(ids), [ids]);
  const { data } = useQuery({
    queryKey: [PROFILE_PHOTOS_KEY, key.join(',')],
    queryFn: () => fetchProfilePhotos(key),
    enabled: key.length > 0,
    staleTime: 30 * 60_000,
    gcTime: 50 * 60_000,
    retry: false,
  });
  return data ?? EMPTY;
}

export function useProfilePhoto(userId: string | null | undefined): ProfilePhoto | null {
  const ids = useMemo(() => (userId ? [userId] : []), [userId]);
  const map = useProfilePhotos(ids);
  return userId ? map.get(userId) ?? null : null;
}

/** Nach eigener Änderung alle Bild-Abfragen neu laden. */
export function invalidateProfilePhotos(): Promise<void> {
  return queryClient.invalidateQueries({ queryKey: [PROFILE_PHOTOS_KEY] });
}
