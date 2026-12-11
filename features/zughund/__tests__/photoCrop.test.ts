import { isCentered, panCrop, PHOTO_CROP_CENTER, PHOTO_MAX_ZOOM, photoFrameFor, photoRect, zoomCrop } from '../share/photoCrop';

const frame = { x: 0, y: 0, w: 1080, h: 1920 };
const landscape = { w: 1080, h: 720 };

const covers = (r: { x: number; y: number; w: number; h: number }, f = frame) =>
  r.x <= f.x + 1e-6 && r.y <= f.y + 1e-6 && r.x + r.w >= f.x + f.w - 1e-6 && r.y + r.h >= f.y + f.h - 1e-6;

describe('photoCrop', () => {
  it('mittig entspricht dem bisherigen «slice»', () => {
    const r = photoRect(frame, landscape);
    expect(r.h).toBeCloseTo(1920);
    expect(r.w).toBeCloseTo(2880);
    expect(r.x).toBeCloseTo(-900);
    expect(r.y).toBeCloseTo(0);
  });

  it('verschieben bleibt im Foto und deckt den Rahmen immer ab', () => {
    let c = PHOTO_CROP_CENTER;
    c = panCrop(c, 5000, 5000, frame, landscape);
    expect(c.x).toBe(1);
    expect(c.y).toBe(0);           // kein Überstand in der Höhe
    const r = photoRect(frame, landscape, c);
    expect(r.x).toBeCloseTo(0);    // linker Fotorand am Rahmen
    expect(covers(r)).toBe(true);
    c = panCrop(c, -99999, 0, frame, landscape);
    expect(c.x).toBe(-1);
    expect(covers(photoRect(frame, landscape, c))).toBe(true);
  });

  it('Zoom ist begrenzt, Rahmen bleibt gedeckt', () => {
    expect(zoomCrop(PHOTO_CROP_CENTER, 99).zoom).toBe(PHOTO_MAX_ZOOM);
    expect(zoomCrop(PHOTO_CROP_CENTER, 0.2).zoom).toBe(1);
    expect(zoomCrop(PHOTO_CROP_CENTER, Number.NaN).zoom).toBe(1);
    const z = panCrop(zoomCrop(PHOTO_CROP_CENTER, 2), 0, -400, frame, landscape);
    expect(z.y).toBeLessThan(0);
    expect(covers(photoRect(frame, landscape, z))).toBe(true);
  });

  it('ohne Fotomasse: nur Zoom wirkt wie Rahmen', () => {
    const r = photoRect(frame, null, { zoom: 2, x: 1, y: -1 });
    expect(r).toEqual({ x: 0, y: -1920, w: 2160, h: 3840 });
    expect(covers(r)).toBe(true);
  });

  it('Ring-Rahmen bei «Hund»', () => {
    expect(photoFrameFor('dog', 1080, 1920)).toEqual({ x: 240, y: 220, w: 600, h: 600 });
    expect(photoFrameFor('photo', 1080, 1350)).toEqual({ x: 0, y: 0, w: 1080, h: 1350 });
    expect(isCentered(PHOTO_CROP_CENTER)).toBe(true);
    expect(isCentered({ zoom: 1, x: 0.3, y: 0 })).toBe(false);
  });
});
