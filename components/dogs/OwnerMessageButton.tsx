import { useEffect, useState } from 'react';
import { useRouter } from 'expo-router';
import { AnyvoButton } from '@/components/ui/AnyvoButton';
import { useT } from '@/i18n';
import { loadGrantConnectionId } from '@/services/sharedHealthDogs';
import type { SharedDog } from '@/features/dogs/sharing/model';

// Betreuung (11.12.2026): Rückfrage an die Besitzerin mit einem Tipp.
// Öffnet den bestehenden Kontakt-Chat; ohne gefundene Verbindung bleibt der Knopf weg.
export function OwnerMessageButton({ dog }: { dog: SharedDog }) {
  const { t } = useT();
  const router = useRouter();
  const grantKey = dog.grants.map(g => g.grant_id).join(',');
  // Ergebnis gehört zu genau einem Satz Freigaben; wechselt der Hund, gilt das alte nicht mehr.
  const [found, setFound] = useState<{ key: string; id: string | null } | null>(null);
  useEffect(() => {
    let alive = true;
    loadGrantConnectionId(grantKey ? grantKey.split(',') : []).then(id => { if (alive) setFound({ key: grantKey, id }); }, () => undefined);
    return () => { alive = false; };
  }, [grantKey]);
  const connectionId = found?.key === grantKey ? found.id : null;
  if (!connectionId) return null;
  const name = dog.ownerName ?? '';
  return (
    <AnyvoButton variant="secondary" icon="chatbubble-ellipses-outline" label={t('careHub.writeOwner')}
      onPress={() => router.push(`/chat/${connectionId}?name=${encodeURIComponent(name)}` as never)} />
  );
}
