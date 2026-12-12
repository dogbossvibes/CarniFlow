const mockCreateSignedUrls = jest.fn();
const mockRpc = jest.fn();
jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (...a: unknown[]) => mockRpc(...a),
    auth: { getUser: jest.fn() },
    storage: { from: () => ({ createSignedUrls: (...a: unknown[]) => mockCreateSignedUrls(...a) }) },
  },
}));
jest.mock('@/services/storageUpload', () => ({ uploadFileToStorage: jest.fn() }));
jest.mock('expo-image-manipulator', () => ({ ImageManipulator: { manipulate: jest.fn() }, SaveFormat: { JPEG: 'jpeg' } }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'AAAAAAAA-BBBB-4CCC-8DDD-EEEEEEEEEEEE' }));

import {
  clearGroupChatImageCache, groupChatImagePath, groupChatImageSettings, sendGroupChatImages, signGroupChatImages, targetSize,
} from '../groupChatImages';
import { gridTiles, singleImageHeight, GRID_WIDTH } from '../GroupChatImageGrid';
import { parseGroupChatImages, parseGroupChatMessage, previewBody } from '../groupChatModel';

const G = '11111111-1111-4111-8111-111111111111';
const U = '22222222-2222-4222-8222-222222222222';
const P = (n: number) => `${G}/${U}/3333333${n}-3333-4333-8333-333333333333.jpg`;

describe('Gruppenchat-Bilder: Modell', () => {
  it('liest nur gültige Bilder, höchstens 4', () => {
    const raw = [
      { path: P(1), w: 1600, h: 1200 },
      { path: '../fremd/x.jpg', w: 10, h: 10 },
      { path: P(2), w: 0, h: 10 },
      { path: P(3), w: '800', h: '600', extra: 1 },
      { path: P(4), w: 1, h: 1 }, { path: P(5), w: 1, h: 1 }, { path: P(6), w: 1, h: 1 },
    ];
    expect(parseGroupChatImages(raw).map(i => i.path)).toEqual([P(1), P(3), P(4), P(5)]);
    expect(parseGroupChatImages(null)).toEqual([]);
  });

  it('Nachricht mit Bildern und ohne Text', () => {
    const m = parseGroupChatMessage({
      id: 'm1', sender_id: U, sender_name: 'Max', mine: false, body: '', state: 'visible',
      created_at: '2026-12-12T08:00:00Z', images: [{ path: P(1), w: 4, h: 3 }], has_images: true,
    });
    expect(m?.images).toHaveLength(1);
    expect(m?.hasImages).toBe(true);
    expect(previewBody(m!, 'Bild')).toBe('Bild');
    expect(previewBody({ body: 'Schaut mal', images: m!.images }, 'Bild')).toBe('Schaut mal');
    expect(previewBody({ body: null, images: [] }, 'Bild')).toBeNull();
  });

  it('ausgeblendete Nachricht zeigt keine Bilder', () => {
    const m = parseGroupChatMessage({
      id: 'm2', sender_id: U, sender_name: 'Max', mine: false, body: 'x', state: 'hidden',
      created_at: '2026-12-12T08:00:00Z', images: [{ path: P(1), w: 4, h: 3 }], has_images: true,
    });
    expect(m?.images).toEqual([]);
  });
});

describe('Gruppenchat-Bilder: Grösse und Raster', () => {
  it('verkleinert auf 1600 px, vergrössert nie', () => {
    expect(targetSize(4032, 3024)).toEqual({ width: 1600, height: 1200 });
    expect(targetSize(3024, 4032)).toEqual({ width: 1200, height: 1600 });
    expect(targetSize(800, 600)).toEqual({ width: 800, height: 600 });
  });

  it('Pfad ist Gruppe/Absender/uuid.jpg in Kleinbuchstaben', () => {
    expect(groupChatImagePath(G.toUpperCase(), U)).toBe(`${G}/${U}/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee.jpg`);
  });

  it('Kacheln für 1 bis 4 Bilder passen in die Breite', () => {
    const img = { w: 4, h: 3 };
    expect(gridTiles([])).toEqual([]);
    expect(gridTiles([img])).toEqual([{ w: GRID_WIDTH, h: 174 }]);
    for (const n of [2, 3, 4]) {
      const tiles = gridTiles(Array(n).fill(img));
      expect(tiles).toHaveLength(n);
      for (const t of tiles) expect(t.w).toBeLessThanOrEqual(GRID_WIDTH);
    }
    expect(gridTiles(Array(3).fill(img))[2].w).toBe(GRID_WIDTH);
  });

  it('einzelnes Bild nie extrem hoch oder flach', () => {
    expect(singleImageHeight({ w: 100, h: 1000 })).toBe(Math.round(GRID_WIDTH * 1.33));
    expect(singleImageHeight({ w: 1000, h: 100 })).toBe(GRID_WIDTH * 0.5);
  });
});

describe('Gruppenchat-Bilder: Server', () => {
  beforeEach(() => { mockRpc.mockReset(); mockCreateSignedUrls.mockReset(); clearGroupChatImageCache(); });

  it('Senden meldet «Bilder ausgeschaltet»', async () => {
    mockRpc.mockResolvedValue({ data: { error: 'images_off' }, error: null });
    expect(await sendGroupChatImages(G, '', [{ path: P(1), w: 4, h: 3 }])).toEqual({ message: null, error: 'images_off' });
    expect(mockRpc).toHaveBeenCalledWith('group_chat_send_images', { p_group: G, p_body: '', p_images: [{ path: P(1), w: 4, h: 3 }] });
  });

  it('Serverfehler beim Senden ergibt «failed»', async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: 'x' } });
    expect((await sendGroupChatImages(G, 'a', [])).error).toBe('failed');
  });

  it('Einstellung: ohne Server-Funktion kein Bild-Knopf (null)', async () => {
    mockRpc.mockResolvedValue({ data: null, error: { code: 'PGRST202' } });
    expect(await groupChatImageSettings(G)).toBeNull();
    mockRpc.mockResolvedValue({ data: { enabled: false, can_change: true }, error: null });
    expect(await groupChatImageSettings(G, false)).toEqual({ enabled: false, canChange: true });
  });

  it('signierte Links werden zwischengespeichert, fehlende bleiben weg', async () => {
    mockCreateSignedUrls.mockResolvedValue({
      data: [{ path: P(1), signedUrl: 'https://s/1', error: null }, { path: P(2), signedUrl: null, error: 'not found' }], error: null,
    });
    const first = await signGroupChatImages([P(1), P(2)], 1000);
    expect([...first.keys()]).toEqual([P(1)]);
    const again = await signGroupChatImages([P(1)], 2000);
    expect(again.get(P(1))).toBe('https://s/1');
    expect(mockCreateSignedUrls).toHaveBeenCalledTimes(1);
    // nach Ablauf neu holen
    await signGroupChatImages([P(1)], 1000 + 3600 * 1000);
    expect(mockCreateSignedUrls).toHaveBeenCalledTimes(2);
  });

  it('kein Netz: leere Map statt Absturz', async () => {
    mockCreateSignedUrls.mockRejectedValue(new Error('offline'));
    expect((await signGroupChatImages([P(1)])).size).toBe(0);
  });
});
