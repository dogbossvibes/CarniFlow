import { inflate } from 'pako';

// Erkennt ein leeres Kartenbild: eine Fläche fast ganz in einer Farbe (Feldbefund
// 11.12.: iOS lieferte gleichmässiges Dunkelblau mit nur einer Beschriftung).
// Dafür macht MapSnapshot zusätzlich ein winziges PNG; hier wird es ohne natives
// Modul entpackt (pako ist schon über pdf-lib in der App). Reine Rechnung.

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function base64ToBytes(b64: string): Uint8Array {
  const s = b64.replace(/^data:[^,]*,/, '').replace(/[^A-Za-z0-9+/]/g, '');
  const out = new Uint8Array(Math.floor((s.length * 3) / 4));
  let o = 0, buf = 0, bits = 0;
  for (let i = 0; i < s.length; i++) {
    buf = (buf << 6) | B64.indexOf(s[i]);
    bits += 6;
    if (bits >= 8) { bits -= 8; out[o++] = (buf >> bits) & 0xff; }
  }
  return out.subarray(0, o);
}

export interface Pixels { width: number; height: number; channels: number; data: Uint8Array }

/** Entpackt ein 8-Bit-PNG (Graustufen, RGB, RGBA, ohne Interlace). null bei anderem Format. */
export function decodePng(bytes: Uint8Array): Pixels | null {
  if (bytes.length < 33 || bytes[0] !== 0x89 || bytes[1] !== 0x50) return null;
  const u32 = (i: number) => ((bytes[i] << 24) | (bytes[i + 1] << 16) | (bytes[i + 2] << 8) | bytes[i + 3]) >>> 0;
  let p = 8, width = 0, height = 0, channels = 0;
  const parts: Uint8Array[] = [];
  while (p + 8 <= bytes.length) {
    const len = u32(p);
    const type = String.fromCharCode(bytes[p + 4], bytes[p + 5], bytes[p + 6], bytes[p + 7]);
    const body = bytes.subarray(p + 8, p + 8 + len);
    if (type === 'IHDR') {
      width = u32(p + 8); height = u32(p + 12);
      const depth = body[8], color = body[9], interlace = body[12];
      if (depth !== 8 || interlace !== 0) return null;
      channels = color === 0 ? 1 : color === 2 ? 3 : color === 4 ? 2 : color === 6 ? 4 : 0;
      if (!channels) return null;
    } else if (type === 'IDAT') parts.push(body);
    else if (type === 'IEND') break;
    p += 12 + len;
  }
  if (!width || !height || !parts.length) return null;
  const total = parts.reduce((n, a) => n + a.length, 0);
  const z = new Uint8Array(total);
  let off = 0;
  for (const a of parts) { z.set(a, off); off += a.length; }
  let raw: Uint8Array;
  try { raw = inflate(z); } catch { return null; }
  const stride = width * channels;
  if (raw.length < height * (stride + 1)) return null;
  const data = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)];
    const src = y * (stride + 1) + 1, dst = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? data[dst + x - channels] : 0;
      const b = y > 0 ? data[dst - stride + x] : 0;
      const c = x >= channels && y > 0 ? data[dst - stride + x - channels] : 0;
      const v = raw[src + x];
      let r: number;
      if (f === 0) r = v;
      else if (f === 1) r = v + a;
      else if (f === 2) r = v + b;
      else if (f === 3) r = v + ((a + b) >> 1);
      else if (f === 4) { const pp = a + b - c, pa = Math.abs(pp - a), pb = Math.abs(pp - b), pc = Math.abs(pp - c); r = v + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c); }
      else return null;
      data[dst + x] = r & 0xff;
    }
  }
  return { width, height, channels, data };
}

export interface BlankStats { modeShare: number; lumaStd: number }

/** Anteil der Pixel nahe der häufigsten Farbe und Streuung der Helligkeit. */
export function imageStats(px: Pixels): BlankStats {
  const n = px.width * px.height, ch = px.channels;
  const rgb = (i: number): [number, number, number] => (ch < 3 ? [px.data[i * ch], px.data[i * ch], px.data[i * ch]] : [px.data[i * ch], px.data[i * ch + 1], px.data[i * ch + 2]]);
  const hist = new Map<number, number>();
  let sum = 0, sum2 = 0;
  for (let i = 0; i < n; i++) {
    const [r, g, b] = rgb(i);
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    hist.set(key, (hist.get(key) ?? 0) + 1);
    const l = 0.299 * r + 0.587 * g + 0.114 * b;
    sum += l; sum2 += l * l;
  }
  let best = 0, bestN = -1;
  hist.forEach((v, k) => { if (v > bestN) { bestN = v; best = k; } });
  const mr = ((best >> 10) << 3) + 4, mg = (((best >> 5) & 31) << 3) + 4, mb = ((best & 31) << 3) + 4;
  let near = 0;
  for (let i = 0; i < n; i++) {
    const [r, g, b] = rgb(i);
    if (Math.abs(r - mr) <= 10 && Math.abs(g - mg) <= 10 && Math.abs(b - mb) <= 10) near++;
  }
  const mean = sum / n;
  return { modeShare: n ? near / n : 1, lumaStd: Math.sqrt(Math.max(0, sum2 / n - mean * mean)) };
}

/**
 * Leer = fast alles eine Farbe. Echte Karten (auch «gedämpft hell») liegen deutlich darunter.
 * Luftbild (`imagery`) ist nie gleichmässig: dort gilt schon 85 % einer Farbe oder kaum
 * Helligkeitsunterschied als leer (Feldbefund: Dunkelblau mit einer Beschriftung kam
 * knapp unter 96 % und rutschte durch).
 */
export function isBlankMap(s: BlankStats, imagery = false): boolean {
  if (imagery) return s.modeShare >= 0.85 || s.lumaStd < 8;
  return s.modeShare >= 0.96 || s.lumaStd < 3;
}

/** Prüft ein PNG (base64). Unlesbar → null (dann wird das Bild nicht verworfen). */
export function checkBlankPng(b64: string, imagery = false): { blank: boolean; stats: BlankStats } | null {
  try {
    const px = decodePng(base64ToBytes(b64));
    if (!px) return null;
    const stats = imageStats(px);
    return { blank: isBlankMap(stats, imagery), stats };
  } catch {
    return null;
  }
}
