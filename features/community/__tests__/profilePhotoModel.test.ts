import {
  buildPhotoMap, centerSquare, chunk, isOwnPhotoPath, normalizeIds, photoTimestamp, profilePhotoPath, staleFiles,
} from '../profilePhotoModel';

const ME = 'a1111111-1111-1111-1111-11111111d001';
const OTHER = 'b2222222-2222-2222-2222-22222222d002';

describe('profilePhotoModel', () => {
  it('Pfad passt zur Server-Regel <user_id>/<zeitstempel>.jpg', () => {
    const p = profilePhotoPath(ME, 1765000000001);
    expect(p).toBe(`${ME}/1765000000001.jpg`);
    expect(isOwnPhotoPath(ME, p)).toBe(true);
    expect(isOwnPhotoPath(OTHER, p)).toBe(false);
    expect(isOwnPhotoPath(ME, `${ME}/x.png`)).toBe(false);
    expect(isOwnPhotoPath(ME, null)).toBe(false);
    expect(photoTimestamp(p)).toBe(1765000000001);
    expect(photoTimestamp('kaputt')).toBeNaN();
  });

  it('IDs: eindeutig, sortiert, ohne Leerwerte', () => {
    expect(normalizeIds(['b', null, 'a', 'b', undefined, ''])).toEqual(['a', 'b']);
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
  });

  it('schneidet nur nicht quadratische Bilder mittig zu', () => {
    expect(centerSquare(512, 512)).toBeNull();
    expect(centerSquare(0, 100)).toBeNull();
    expect(centerSquare(1000, 600)).toEqual({ originX: 200, originY: 0, width: 600, height: 600 });
    expect(centerSquare(600, 1001)).toEqual({ originX: 0, originY: 200, width: 600, height: 600 });
  });

  it('räumt nur alte eigene Dateien auf, nie das aktuelle Bild oder einen neueren Upload', () => {
    const names = ['1765000000001.jpg', '1765000000002.jpg', '1765000000009.jpg', 'fremd.png'];
    const keep = `${ME}/1765000000002.jpg`;
    expect(staleFiles(ME, names, keep, 1765000000005)).toEqual([`${ME}/1765000000001.jpg`]);
    expect(staleFiles(ME, names, null, Number.POSITIVE_INFINITY))
      .toEqual([`${ME}/1765000000001.jpg`, `${ME}/1765000000002.jpg`, `${ME}/1765000000009.jpg`]);
  });

  it('baut die Karte nur aus erfolgreich signierten Links', () => {
    const rows = [
      { user_id: ME, path: `${ME}/1.jpg` },
      { user_id: OTHER, path: `${OTHER}/2.jpg` },
    ];
    const map = buildPhotoMap(rows, [
      { path: `${ME}/1.jpg`, signedUrl: 'https://x/1?token=a' },
      { path: `${OTHER}/2.jpg`, signedUrl: null, error: 'not found' },
    ]);
    expect([...map.keys()]).toEqual([ME]);
    expect(map.get(ME)).toEqual({ uri: 'https://x/1?token=a', cacheKey: `${ME}/1.jpg` });
  });
});
