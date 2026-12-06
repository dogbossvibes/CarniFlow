const mockRpc = jest.fn();
const mockList = jest.fn();
const mockRemove = jest.fn();
const mockSign = jest.fn();
const mockMaybeSingle = jest.fn();
const mockUpload = jest.fn();

jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (...a: unknown[]) => mockRpc(...a),
    storage: { from: () => ({ list: mockList, remove: mockRemove, createSignedUrls: mockSign }) },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: mockMaybeSingle }) }) }),
  },
}));
jest.mock('@/services/storageUpload', () => ({ uploadFileToStorage: (...a: unknown[]) => mockUpload(...a) }));
jest.mock('expo-image-manipulator', () => {
  const ctx = { crop: jest.fn(), resize: jest.fn(), renderAsync: async () => ({ saveAsync: async () => ({ uri: 'file:///klein.jpg' }) }) };
  ctx.crop.mockReturnValue(ctx); ctx.resize.mockReturnValue(ctx);
  return { ImageManipulator: { manipulate: () => ctx }, SaveFormat: { JPEG: 'jpeg' } };
});

import { cleanupOwnPhotoFiles, clearOwnProfilePhoto, fetchProfilePhotos, reportProfilePhoto, setOwnProfilePhoto } from '../profilePhotoService';

const ME = 'a1111111-1111-1111-1111-11111111d001';

beforeEach(() => { jest.clearAllMocks(); mockRemove.mockResolvedValue({ data: [], error: null }); });

describe('profilePhotoService', () => {
  it('Server ohne Migration: keine Bilder, kein Absturz', async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: 'function does not exist' } });
    await expect(fetchProfilePhotos([ME])).resolves.toEqual(new Map());
    expect(mockSign).not.toHaveBeenCalled();
  });

  it('holt Pfade und signiert sie mit 1 h Gültigkeit', async () => {
    mockRpc.mockResolvedValue({ data: [{ user_id: ME, path: `${ME}/1765000000001.jpg` }], error: null });
    mockSign.mockResolvedValue({ data: [{ path: `${ME}/1765000000001.jpg`, signedUrl: 'https://s/1', error: null }] });
    const map = await fetchProfilePhotos([ME, ME, null]);
    expect(mockRpc).toHaveBeenCalledWith('profile_photo_paths', { p_users: [ME] });
    expect(mockSign).toHaveBeenCalledWith([`${ME}/1765000000001.jpg`], 3600);
    expect(map.get(ME)?.uri).toBe('https://s/1');
  });

  it('löscht nichts, wenn das aktuelle Bild nicht gelesen werden kann', async () => {
    mockMaybeSingle.mockResolvedValue({ data: null, error: { message: 'offline' } });
    await cleanupOwnPhotoFiles(ME);
    expect(mockList).not.toHaveBeenCalled();
    expect(mockRemove).not.toHaveBeenCalled();
  });

  it('Aufräumen beim Öffnen behält das aktuelle Bild', async () => {
    mockMaybeSingle.mockResolvedValue({ data: { path: `${ME}/1000000000002.jpg` }, error: null });
    mockList.mockResolvedValue({ data: [{ name: '1000000000001.jpg' }, { name: '1000000000002.jpg' }] });
    await cleanupOwnPhotoFiles(ME);
    expect(mockRemove).toHaveBeenCalledWith([`${ME}/1000000000001.jpg`]);
  });

  it('neues Bild: hochladen, setzen, ältere Dateien entfernen', async () => {
    mockUpload.mockResolvedValue(undefined);
    mockRpc.mockResolvedValue({ data: `${ME}/1000000000001.jpg`, error: null });
    mockList.mockResolvedValue({ data: [{ name: '1000000000001.jpg' }] });
    await setOwnProfilePhoto(ME, { uri: 'file:///gross.heic', width: 3000, height: 4000 });
    const [bucket, path, uri, mime, opts] = mockUpload.mock.calls[0];
    expect([bucket, uri, mime, opts]).toEqual(['profile-photos', 'file:///klein.jpg', 'image/jpeg', { upsert: false }]);
    expect(path).toMatch(new RegExp(`^${ME}/[0-9]{13}\\.jpg$`));
    expect(mockRpc).toHaveBeenCalledWith('profile_photo_set', { p_path: path });
    expect(mockRemove).toHaveBeenCalledWith([`${ME}/1000000000001.jpg`]);
  });

  it('Setzen scheitert: hochgeladene Datei wird wieder entfernt, Fehler geht weiter', async () => {
    mockUpload.mockResolvedValue(undefined);
    mockRpc.mockResolvedValue({ data: null, error: { message: 'x' } });
    await expect(setOwnProfilePhoto(ME, { uri: 'file:///a.jpg' })).rejects.toThrow();
    const path = mockUpload.mock.calls[0][1];
    expect(mockRemove).toHaveBeenCalledWith([path]);
  });

  it('Entfernen löscht alle eigenen Dateien (gemeldete schützt der Server)', async () => {
    mockRpc.mockResolvedValue({ data: `${ME}/1000000000001.jpg`, error: null });
    mockList.mockResolvedValue({ data: [{ name: '1000000000001.jpg' }] });
    await clearOwnProfilePhoto(ME);
    expect(mockRpc).toHaveBeenCalledWith('profile_photo_clear');
    expect(mockRemove).toHaveBeenCalledWith([`${ME}/1000000000001.jpg`]);
  });

  it('Melden ruft den eigenen Server-Weg auf', async () => {
    mockRpc.mockResolvedValue({ data: 'ok', error: null });
    await expect(reportProfilePhoto({ userId: ME, note: '  ', alsoBlock: true })).resolves.toBe('ok');
    expect(mockRpc).toHaveBeenCalledWith('profile_photo_report', { p_user: ME, p_note: null, p_also_block: true });
  });
});
