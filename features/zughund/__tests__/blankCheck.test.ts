import { deflateSync } from 'zlib';
import { base64ToBytes, checkBlankPng, decodePng, imageStats, isBlankMap } from '../share/blankCheck';

function crc32(buf: Buffer): number {
  let c = ~0;
  for (const b of buf) { c ^= b; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); }
  return ~c >>> 0;
}
function chunk(type: string, data: Buffer) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
/** PNG (RGBA) mit wechselnden Zeilenfiltern, damit alle Filterarten geprüft werden. */
function png(w: number, h: number, px: (x: number, y: number) => [number, number, number]): string {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  const stride = w * 4;
  const rows: Buffer[] = [];
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < h; y++) {
    const cur = Buffer.alloc(stride);
    for (let x = 0; x < w; x++) { const [r, g, b] = px(x, y); cur.set([r, g, b, 255], x * 4); }
    const f = y % 5;
    const out = Buffer.alloc(stride + 1); out[0] = f;
    for (let i = 0; i < stride; i++) {
      const a = i >= 4 ? cur[i - 4] : 0, b = prev[i], c = i >= 4 ? prev[i - 4] : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      const pred = f === 0 ? 0 : f === 1 ? a : f === 2 ? b : f === 3 ? (a + b) >> 1 : pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      out[i + 1] = (cur[i] - pred) & 0xff;
    }
    rows.push(out); prev = cur;
  }
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))]).toString('base64');
}

describe('blankCheck', () => {
  it('liest base64 und PNG mit allen Filtern richtig', () => {
    expect(Array.from(base64ToBytes('data:image/png;base64,AAEC/w=='))).toEqual([0, 1, 2, 255]);
    const b64 = png(7, 6, (x, y) => [x * 30, y * 40, (x * y) % 256]);
    const px = decodePng(base64ToBytes(b64))!;
    expect(px.width).toBe(7);
    expect(px.channels).toBe(4);
    for (let y = 0; y < 6; y++) for (let x = 0; x < 7; x++) {
      const i = (y * 7 + x) * 4;
      expect([px.data[i], px.data[i + 1], px.data[i + 2]]).toEqual([x * 30, y * 40, (x * y) % 256]);
    }
  });

  it('gleichmässiges Dunkelblau mit kleiner Beschriftung gilt als leer (Feldbefund 11.12.)', () => {
    const b64 = png(36, 64, (x, y) => (x > 14 && x < 22 && y > 30 && y < 34 ? [230, 240, 230] : [32, 55, 123]));
    expect(checkBlankPng(b64)?.blank).toBe(true);
  });

  it('Karte mit Strassen und Feldern gilt nicht als leer, auch gedämpft hell', () => {
    const map = png(36, 64, (x, y) => ((x + y) % 9 === 0 ? [255, 255, 255] : y % 12 < 6 ? [228, 236, 205] : [200, 222, 190]));
    expect(checkBlankPng(map)?.blank).toBe(false);
    expect(isBlankMap({ modeShare: 0.863, lumaStd: 7.5 })).toBe(false); // mutedStandard hell (Mac 11.12.)
    expect(isBlankMap({ modeShare: 0.97, lumaStd: 9 })).toBe(true);
    // Luftbild strenger: Dunkelblau mit Beschriftung (≈ 90 %) ist leer, echtes Luftbild nicht.
    expect(isBlankMap({ modeShare: 0.9, lumaStd: 12 }, true)).toBe(true);
    expect(isBlankMap({ modeShare: 0.5, lumaStd: 6 }, true)).toBe(true);
    expect(isBlankMap({ modeShare: 0.3, lumaStd: 28 }, true)).toBe(false);
    expect(isBlankMap({ modeShare: 0.9, lumaStd: 12 })).toBe(false);
  });

  it('unlesbar → null, nie ein Fehler', () => {
    expect(checkBlankPng('kein-png')).toBeNull();
    expect(imageStats({ width: 1, height: 1, channels: 1, data: new Uint8Array([9]) }).modeShare).toBe(1);
  });
});
