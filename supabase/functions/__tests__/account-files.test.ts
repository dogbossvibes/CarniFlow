import { CHAT_IMAGE_BUCKET, OWN_FOLDER_BUCKETS, listFiles, purgeAccountFiles, type StorageLike } from '../_shared/account-files';
import { CHAT_IMAGE_BUCKET as EXPORT_CHAT, OWN_FOLDER_BUCKETS as EXPORT_BUCKETS } from '@/features/data-export/media';

/** Speicher-Attrappe: Ordner und Seiten wie bei Supabase (Ordner haben id null). */
function fakeStorage(files: Record<string, string[]>, fail: (op: 'list' | 'remove', bucket: string, call: number) => boolean = () => false) {
  const calls = { list: 0, remove: 0 };
  const storage: StorageLike = {
    from: bucket => ({
      async list(prefix, { limit, offset }) {
        if (fail('list', bucket, ++calls.list)) return { data: null, error: { message: 'list' } };
        const base = prefix ? `${prefix}/` : '';
        const entries = new Map<string, string | null>();
        for (const path of files[bucket] ?? []) {
          if (!path.startsWith(base)) continue;
          const [head, ...rest] = path.slice(base.length).split('/');
          entries.set(head, rest.length ? null : path);
        }
        const all = [...entries].map(([name, id]) => ({ name, id })).sort((a, b) => a.name.localeCompare(b.name));
        return { data: all.slice(offset, offset + limit), error: null };
      },
      async remove(paths) {
        if (fail('remove', bucket, ++calls.remove)) return { data: null, error: { message: 'remove' } };
        files[bucket] = (files[bucket] ?? []).filter(p => !paths.includes(p));
        return { data: null, error: null };
      },
    }),
  };
  return storage;
}

describe('purgeAccountFiles', () => {
  it('kennt dieselben Buckets wie der Daten-Export', () => {
    expect([...OWN_FOLDER_BUCKETS].sort()).toEqual([...EXPORT_BUCKETS].sort());
    expect(CHAT_IMAGE_BUCKET).toBe(EXPORT_CHAT);
  });

  it('löscht auch mehr als 1000 Dateien und Unterordner, fremde bleiben', async () => {
    const files = { 'media-audio': [...Array.from({ length: 2300 }, (_, i) => `me/n${i}.m4a`), 'me/sub/a.m4a', 'other/b.m4a'] };
    expect(await listFiles(fakeStorage(files), 'media-audio', 'me')).toHaveLength(2301);
    expect(await purgeAccountFiles(fakeStorage(files), 'me')).toEqual([]);
    expect(files['media-audio']).toEqual(['other/b.m4a']);
  });

  it('löscht eigene Chat-Bilder in allen Gruppen, gemeldete und fremde bleiben', async () => {
    const files = { [CHAT_IMAGE_BUCKET]: ['g1/me/1.jpg', 'g1/me/2.jpg', 'g1/other/3.jpg', 'g2/me/4.jpg'] };
    expect(await purgeAccountFiles(fakeStorage(files), 'me', new Set(['g1/me/2.jpg']))).toEqual([]);
    expect(files[CHAT_IMAGE_BUCKET]).toEqual(['g1/me/2.jpg', 'g1/other/3.jpg']);
  });

  it('wiederholt einen vorübergehenden Fehler', async () => {
    const files = { 'dog-avatars': ['me/a.jpg'] };
    expect(await purgeAccountFiles(fakeStorage(files, (op, _b, n) => op === 'remove' && n === 1), 'me')).toEqual([]);
    expect(files['dog-avatars']).toEqual([]);
  });

  it('meldet Buckets mit bleibendem Fehler und macht bei den übrigen weiter', async () => {
    const files = { 'dog-avatars': ['me/a.jpg'], 'profile-photos': ['me/p.jpg'] };
    expect(await purgeAccountFiles(fakeStorage(files, (_op, b) => b === 'dog-avatars'), 'me')).toEqual(['dog-avatars']);
    expect(files['profile-photos']).toEqual([]);
  });

  it('löscht ohne User-ID nie etwas', async () => {
    await expect(purgeAccountFiles(fakeStorage({}), '')).rejects.toThrow('USER_REQUIRED');
  });
});
