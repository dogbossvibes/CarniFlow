// Ausschnitt des Fotos im Teilen-Bild (Vorlage «Foto» und Ring bei «Hund»).
// Reine Rechnung, ohne React. Der Ausschnitt gilt nur für das Teilen-Bild;
// das Foto selbst wird nie verändert oder gespeichert.
//
// zoom: 1 = Foto füllt den Rahmen gerade (wie bisher «slice»), bis MAX_ZOOM.
// x/y: Lage im Überstand, -1 … 1 (0 = mittig wie bisher). +1 zeigt den linken
// bzw. oberen Rand des Fotos. Weil die Lage relativ zum Überstand ist, passt
// derselbe Ausschnitt in Vorschau, Export, Story und Post.

export interface PhotoCrop { zoom: number; x: number; y: number }
export interface Box { x: number; y: number; w: number; h: number }
export interface Size { w: number; h: number }

export const PHOTO_CROP_CENTER: PhotoCrop = { zoom: 1, x: 0, y: 0 };
export const PHOTO_MAX_ZOOM = 4;

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const ok = (s: Size | null | undefined): s is Size => !!s && s.w > 0 && s.h > 0 && Number.isFinite(s.w) && Number.isFinite(s.h);

/** Gezeichnete Grösse des Fotos im Rahmen (füllt ihn immer ganz). Ohne Fotomasse: Seitenverhältnis des Rahmens. */
function drawnSize(frame: Box, img: Size | null | undefined, zoom: number): Size {
  const z = clamp(zoom, 1, PHOTO_MAX_ZOOM);
  if (!ok(img)) return { w: frame.w * z, h: frame.h * z };
  const base = Math.max(frame.w / img.w, frame.h / img.h);
  return { w: img.w * base * z, h: img.h * base * z };
}

/** Rechteck, in das das Foto gezeichnet wird; deckt den Rahmen immer vollständig ab. */
export function photoRect(frame: Box, img: Size | null | undefined, crop: PhotoCrop = PHOTO_CROP_CENTER): Box {
  const d = drawnSize(frame, img, crop.zoom);
  const ox = d.w - frame.w, oy = d.h - frame.h;
  return {
    x: frame.x - ox / 2 + (clamp(crop.x, -1, 1) * ox) / 2,
    y: frame.y - oy / 2 + (clamp(crop.y, -1, 1) * oy) / 2,
    w: d.w,
    h: d.h,
  };
}

/** Verschieben um dx/dy (in Bildpixeln des Teilen-Bilds). */
export function panCrop(crop: PhotoCrop, dx: number, dy: number, frame: Box, img: Size | null | undefined): PhotoCrop {
  const d = drawnSize(frame, img, crop.zoom);
  const ox = d.w - frame.w, oy = d.h - frame.h;
  return {
    zoom: crop.zoom,
    x: ox > 0.5 ? clamp(crop.x + (2 * dx) / ox, -1, 1) : 0,
    y: oy > 0.5 ? clamp(crop.y + (2 * dy) / oy, -1, 1) : 0,
  };
}

/** Zoom setzen (1 … PHOTO_MAX_ZOOM); die Lage bleibt relativ gleich. */
export function zoomCrop(crop: PhotoCrop, zoom: number): PhotoCrop {
  return { ...crop, zoom: clamp(Number.isFinite(zoom) ? zoom : 1, 1, PHOTO_MAX_ZOOM) };
}

export function isCentered(crop: PhotoCrop): boolean {
  return Math.abs(crop.zoom - 1) < 0.01 && Math.abs(crop.x) < 0.01 && Math.abs(crop.y) < 0.01;
}

/** Rahmen des Fotos je Vorlage (in Bildpixeln): «Foto» ganze Fläche, «Hund» das Quadrat um den Ring. */
export function photoFrameFor(template: 'photo' | 'dog', width: number, height: number): Box {
  if (template === 'photo') return { x: 0, y: 0, w: width, h: height };
  const story = height > width;
  const r = story ? 300 : 210, cy = story ? 520 : 300, cx = width / 2;
  return { x: cx - r, y: cy - r, w: r * 2, h: r * 2 };
}
