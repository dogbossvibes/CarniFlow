import { forwardRef } from 'react';
import Svg, { Circle, Defs, G, Image as SvgImage, LinearGradient, Polyline, RadialGradient, Rect, Stop, Text as SvgText, TSpan, ClipPath } from 'react-native-svg';
import type { ShareFormat, ShareRoute, ShareTemplate } from './model';
import { PHOTO_CROP_CENTER, photoFrameFor, photoRect, type PhotoCrop, type Size } from './photoCrop';

// ──────────────────────────────────────────────────────────────────────────
// Teilen-Bild eines Zughund-Laufs als SVG. Gezeichnet wird in Bildpixeln
// (1080 breit); die Vorschau skaliert nur. Das PNG entsteht über
// react-native-svg toDataURL (bereits in der App, kein neues natives Modul).
// Reine Darstellung: alle Texte und die Route (ohne Heimzone) kommen fertig an.
// Vorlagen «Route» und «Hund» können ein Kartenbild als Hintergrund bekommen (bei «Hund»
// ohne Route: sie lief quer über Ring und Werte, Feldbefund 11.12.); die
// Heimzonen darauf werden dunkel zugedeckt (fog), die Quelle steht klein unten.
// Hervorgehobene Textteile sind TSpan: ein Text im Text wird auf dem Gerät nicht
// gezeichnet (Feldbefund 09.12.). Die Marke ist eine waagrechte Zeile «GETRACKT MIT
// ANYVO · ANYVO.APP» direkt unter der km-Zahl (Auswahl H1, 11.12.; ersetzt den Stempel).
// ──────────────────────────────────────────────────────────────────────────

export const SHARE_ACCENT = '#00FFCC';

export interface ShareContent {
  discipline: string;           // «Canicross»
  dogsLine: string;             // «mit Yam und Malu»
  dogName: string;              // erster Hund, für die Vorlage «Hund»
  date: string;                 // «6. Dez. 2026»
  km: string;                   // «8,42»
  stats: readonly { label: string; value: string }[];
  weekLine: string | null;      // «Diese Woche 21,6 km»
  weekRatio: number;            // 0–1 für den Ring
  recordedWith: string;         // «Getrackt mit» (Markenzeile unter der km-Zahl)
  photoUri: string | null;      // eigenes Foto oder Profilbild
  photoSize?: Size | null;      // Fotomasse für den Ausschnitt (unbekannt: wie Rahmen)
  photoCrop?: PhotoCrop;        // Ausschnitt (verschoben/gezoomt), sonst mittig
}

export interface ShareCanvasProps {
  template: ShareTemplate;
  width: number;                // Bildgrösse in px
  height: number;
  previewWidth: number;         // Anzeigebreite
  content: ShareContent;
  route: ShareRoute;
  routeBox: { x: number; y: number; w: number; h: number };
  /** Kartenbild für die Vorlagen «Route» und «Hund» (data:-URI), Zudeckungen und Quellenangabe. */
  map?: { uri: string; fog: readonly { x: number; y: number; r: number }[]; credit: string } | null;
}

/** Feld, auf das die Karte die Route legt (Hund: ganze Fläche mit Rand, die Route liegt im Hintergrund). */
export function mapBoxFor(template: ShareTemplate, format: ShareFormat, width: number, height: number) {
  if (template === 'dog') return { x: 90, y: 160, w: width - 180, h: height - 320 };
  // Sticker: Route füllt die Kachel (STICKER_MAP_CARD) bis auf einen schmalen Rand.
  if (template === 'sticker') return { x: 210, y: 70, w: 660, h: 310 };
  return routeBoxFor(template, format, width, height);
}

/** Abgerundete Kartenkachel beim Sticker (der Rest bleibt durchsichtig). */
export const STICKER_MAP_CARD = { x: 150, y: 30, w: 780, h: 390, r: 56 };

/** Rechteck, in das die Route je Vorlage gezeichnet wird (in Bildpixeln). */
export function routeBoxFor(template: ShareTemplate, format: ShareFormat, width: number, height: number) {
  if (template === 'photo') return { x: width - 330, y: height - 560, w: 250, h: 190 };
  if (template === 'sticker') return { x: 300, y: 60, w: 480, h: 330 };
  if (template === 'dog') return { x: 0, y: 0, w: 0, h: 0 };
  return format === 'post' ? { x: 90, y: 150, w: 900, h: 420 } : { x: 90, y: 240, w: 900, h: 900 };
}

function RouteLines({ route, width }: { route: ShareRoute; width: number }) {
  return (
    <G>
      {route.lines.map((l, i) => <Polyline key={`g${i}`} points={l.points} fill="none" stroke={l.color} strokeOpacity={0.18} strokeWidth={width * 3.2} strokeLinecap="round" strokeLinejoin="round" />)}
      {route.lines.map((l, i) => <Polyline key={`h${i}`} points={l.points} fill="none" stroke={l.color} strokeOpacity={0.35} strokeWidth={width * 1.9} strokeLinecap="round" strokeLinejoin="round" />)}
      {route.lines.map((l, i) => <Polyline key={`l${i}`} points={l.points} fill="none" stroke={l.color} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" />)}
      {route.start && <Circle cx={route.start.x} cy={route.start.y} r={width * 0.9} fill="none" stroke="#fff" strokeWidth={width * 0.35} />}
      {route.end && <Circle cx={route.end.x} cy={route.end.y} r={width * 0.9} fill="#fff" />}
    </G>
  );
}

/** Schriftgrösse und Zeichenabstand der Markenzeile (in Bildpixeln). */
export const BRAND_SIZE = 28;
export const BRAND_SPACING = 7;
export const BRAND_SITE = 'ANYVO.APP';

/** Geschätzte Breite der Markenzeile (für mittiges Setzen ohne textAnchor, siehe bigKmWidth). */
export function brandWidth(label: string, size = BRAND_SIZE, spacing = BRAND_SPACING): number {
  const text = `${label} ANYVO · ${BRAND_SITE}`;
  let em = 0;
  for (const ch of text) em += ch === ' ' ? 0.28 : ch === '·' || ch === '.' ? 0.3 : 0.68;
  return Math.round(size * em + spacing * text.length);
}

/** Linke Kante (bzw. Mitte) und Grundlinie der Markenzeile je Vorlage und Format, direkt unter der km-Zahl. */
export function brandSpot(template: ShareTemplate, W: number, H: number): { x: number; y: number; anchor: 'start' | 'middle' } {
  const story = H > W;
  if (template === 'photo') return { x: 98, y: H - 48 - 560 + 320, anchor: 'start' };
  if (template === 'route') { const base = H - (story ? 120 : 70); return { x: 60, y: base - (story ? 200 : 190) + (story ? 76 : 68), anchor: 'start' }; }
  if (template === 'dog') {
    const r = story ? 300 : 210, top = (story ? 520 : 300) + r + 110;
    return { x: W / 2, y: story ? top + 472 : top + 350, anchor: 'middle' };
  }
  return { x: W / 2, y: 778, anchor: 'middle' };
}

/** «GETRACKT MIT ANYVO · ANYVO.APP», ANYVO in Türkis. */
function BrandLine({ x, y, anchor, label }: { x: number; y: number; anchor: 'start' | 'middle'; label: string }) {
  const caps = label.toUpperCase();
  const x0 = anchor === 'middle' ? x - brandWidth(caps) / 2 : x;
  return (
    <SvgText testID="zughund-share-brand" x={x0} y={y} fontSize={BRAND_SIZE} fontWeight="800" fill="#ffffff" fillOpacity={0.78} letterSpacing={BRAND_SPACING}>
      {`${caps} `}
      <TSpan fill={SHARE_ACCENT} fillOpacity={1}>ANYVO</TSpan>
      {` · ${BRAND_SITE}`}
    </SvgText>
  );
}

function Stats({ x, y, stats, gap, valueSize, align = 'start', width }: {
  x: number; y: number; stats: ShareContent['stats']; gap: number; valueSize: number; align?: 'start' | 'middle'; width?: number;
}) {
  return (
    <G>
      {stats.map((st, i) => {
        const cx = align === 'middle' && width ? (width / (stats.length * 2)) * (i * 2 + 1) : x + i * gap;
        return (
          <G key={st.label}>
            <SvgText x={cx} y={y} fontSize={28} fontWeight="800" fill="#a9bbb6" letterSpacing={3} textAnchor={align}>{st.label.toUpperCase()}</SvgText>
            <SvgText x={cx} y={y + valueSize + 8} fontSize={valueSize} fontWeight="800" fill="#ffffff" textAnchor={align}>{st.value}</SvgText>
          </G>
        );
      })}
    </G>
  );
}

/** Geschätzte Breite von «8,42 km» (für mittiges Setzen; textAnchor «middle» mit TSpan rückt «km» auf iOS weit ab, Feldbefund 10.12.). */
export function bigKmWidth(km: string, size: number): number {
  let em = 0;
  for (const ch of km) em += ch === ',' || ch === '.' ? 0.3 : 0.62;
  em -= 0.03 * km.length;
  return Math.round(size * em + size * 0.32 * 1.75);
}

function BigKm({ x, y, km, size, anchor = 'start' }: { x: number; y: number; km: string; size: number; anchor?: 'start' | 'middle' }) {
  const x0 = anchor === 'middle' ? x - bigKmWidth(km, size) / 2 : x;
  return (
    <SvgText x={x0} y={y} fontSize={size} fontWeight="900" fill="#ffffff" letterSpacing={-size * 0.03}>
      {km}
      <TSpan fontSize={size * 0.32} fontWeight="700" fill="#a9bbb6" letterSpacing={0}>{' km'}</TSpan>
    </SvgText>
  );
}

function Pill({ x, y, label, anchor = 'start' }: { x: number; y: number; label: string; anchor?: 'start' | 'end' }) {
  const w = label.length * 21 + 56;
  const left = anchor === 'end' ? x - w : x;
  return (
    <G>
      <Rect x={left} y={y} width={w} height={64} rx={32} fill="rgba(0,255,204,0.16)" stroke="rgba(0,255,204,0.45)" strokeWidth={2} />
      <SvgText x={left + w / 2} y={y + 43} fontSize={28} fontWeight="900" fill={SHARE_ACCENT} letterSpacing={3} textAnchor="middle">{label.toUpperCase()}</SvgText>
    </G>
  );
}

export const ShareCanvas = forwardRef<Svg, ShareCanvasProps>(function ShareCanvas({ template, width: W, height: H, previewWidth, content: c, route, routeBox, map }, ref) {
  const previewHeight = Math.round(previewWidth * (H / W));
  const story = H > W;
  let body: React.ReactNode;

  if (template === 'photo') {
    const cardH = 560, cardY = H - cardH - 48;
    body = (
      <G>
        <Rect x={0} y={0} width={W} height={H} fill="url(#bgDeep)" />
        {c.photoUri ? (() => {
          const p = photoRect(photoFrameFor('photo', W, H), c.photoSize, c.photoCrop ?? PHOTO_CROP_CENTER);
          return <SvgImage href={{ uri: c.photoUri }} x={p.x} y={p.y} width={p.w} height={p.h} preserveAspectRatio="xMidYMid slice" />;
        })() : null}
        <Rect x={0} y={0} width={W} height={H} fill="url(#shade)" />
        <Pill x={W - 48} y={62} label={c.discipline} anchor="end" />
        <Rect x={48} y={cardY} width={W - 96} height={cardH} rx={56} fill="rgba(10,14,15,0.62)" stroke="rgba(255,255,255,0.18)" strokeWidth={2} />
        <SvgText x={96} y={cardY + 84} fontSize={28} fontWeight="800" fill="#a9bbb6" letterSpacing={3}>{`${c.dogsLine} · ${c.date}`.toUpperCase()}</SvgText>
        <BigKm x={90} y={cardY + 250} km={c.km} size={190} />
        <BrandLine {...brandSpot('photo', W, H)} label={c.recordedWith} />
        <RouteLines route={route} width={9} />
        <Stats x={96} y={cardY + 390} stats={c.stats} gap={300} valueSize={58} />
      </G>
    );
  } else if (template === 'route') {
    const base = H - (story ? 120 : 70);
    body = (
      <G>
        <Rect x={0} y={0} width={W} height={H} fill="url(#glow)" />
        {map ? (
          <G>
            <SvgImage href={{ uri: map.uri }} x={0} y={0} width={W} height={H} preserveAspectRatio="xMidYMid slice" />
            <Rect x={0} y={0} width={W} height={H} fill="#03080a" fillOpacity={0.2} />
            <Rect x={0} y={0} width={W} height={H} fill="url(#mapShade)" />
            {map.fog.map((f, i) => <Circle key={`fog${i}`} cx={f.x} cy={f.y} r={f.r} fill="url(#fog)" />)}
            <SvgText x={W - 28} y={H - 26} fontSize={22} fill="rgba(255,255,255,0.7)" textAnchor="end">{map.credit}</SvgText>
          </G>
        ) : null}
        <RouteLines route={route} width={story ? 16 : 12} />
        <Pill x={60} y={base - (story ? 460 : 425)} label={`${c.discipline} · ${c.dogsLine}`} />
        <BigKm x={52} y={base - (story ? 200 : 190)} km={c.km} size={story ? 250 : 210} />
        <BrandLine {...brandSpot('route', W, H)} label={c.recordedWith} />
        <Stats x={60} y={base - 50} stats={c.stats} gap={310} valueSize={64} />
      </G>
    );
  } else if (template === 'dog') {
    const r = story ? 300 : 210, cy = story ? 520 : 300, cx = W / 2;
    const circ = 2 * Math.PI * (r + 34);
    const top = cy + r + 110;
    body = (
      <G>
        <Defs>
          <ClipPath id="dogClip"><Circle cx={cx} cy={cy} r={r} /></ClipPath>
        </Defs>
        <Rect x={0} y={0} width={W} height={H} fill="url(#bgDog)" />
        {map ? (
          <G>
            <SvgImage href={{ uri: map.uri }} x={0} y={0} width={W} height={H} preserveAspectRatio="xMidYMid slice" />
            <Rect x={0} y={0} width={W} height={H} fill="#03080a" fillOpacity={0.45} />
            <Rect x={0} y={0} width={W} height={H} fill="url(#mapShade)" />
            {map.fog.map((f, i) => <Circle key={`fog${i}`} cx={f.x} cy={f.y} r={f.r} fill="url(#fog)" />)}
            <SvgText x={W - 28} y={H - 26} fontSize={22} fill="rgba(255,255,255,0.7)" textAnchor="end">{map.credit}</SvgText>
          </G>
        ) : null}
        <Circle cx={cx} cy={cy} r={r + 34} stroke="#1d3530" strokeWidth={26} fill="none" />
        <Circle cx={cx} cy={cy} r={r + 34} stroke={SHARE_ACCENT} strokeWidth={26} fill="none" strokeLinecap="round"
          strokeDasharray={`${circ} ${circ}`} strokeDashoffset={circ * (1 - Math.max(0.04, Math.min(1, c.weekRatio)))} transform={`rotate(-90 ${cx} ${cy})`} />
        <Circle cx={cx} cy={cy} r={r} fill="#13302a" />
        {c.photoUri
          ? (() => {
            const p = photoRect(photoFrameFor('dog', W, H), c.photoSize, c.photoCrop ?? PHOTO_CROP_CENTER);
            return <G clipPath="url(#dogClip)"><SvgImage href={{ uri: c.photoUri }} x={p.x} y={p.y} width={p.w} height={p.h} preserveAspectRatio="xMidYMid slice" /></G>;
          })()
          : <SvgText x={cx} y={cy + r * 0.32} fontSize={r * 0.9} fontWeight="900" fill={SHARE_ACCENT} textAnchor="middle">{c.dogName.slice(0, 1).toUpperCase()}</SvgText>}
        {c.weekLine ? <SvgText x={cx} y={top} fontSize={30} fontWeight="900" fill={SHARE_ACCENT} letterSpacing={4} textAnchor="middle">{c.weekLine.toUpperCase()}</SvgText> : null}
        <SvgText x={cx} y={top + (story ? 110 : 90)} fontSize={story ? 96 : 76} fontWeight="900" fill="#ffffff" textAnchor="middle">{c.dogName}</SvgText>
        <SvgText x={cx} y={top + (story ? 170 : 140)} fontSize={38} fill="#a9bbb6" textAnchor="middle">{`${c.discipline} · ${c.date}`}</SvgText>
        {story ? (
          <G>
            <BigKm x={cx} y={top + 400} km={c.km} size={200} anchor="middle" />
            <BrandLine {...brandSpot('dog', W, H)} label={c.recordedWith} />
            <Stats x={0} y={top + 540} stats={c.stats} gap={0} valueSize={60} align="middle" width={W} />
          </G>
        ) : (
          <G>
            <Stats x={0} y={top + 200} stats={[{ label: 'km', value: c.km }, ...c.stats.slice(0, 2)]} gap={0} valueSize={60} align="middle" width={W} />
            <BrandLine {...brandSpot('dog', W, H)} label={c.recordedWith} />
          </G>
        )}
      </G>
    );
  } else {
    // Sticker: durchsichtig, nur Route, Werte und Marke. Mit Karte liegt die Route auf
    // einer abgerundeten Kartenkachel; ausserhalb bleibt der Sticker durchsichtig.
    const k = STICKER_MAP_CARD;
    body = (
      <G>
        {map ? (
          <G>
            <Defs>
              <ClipPath id="stickerClip"><Rect x={k.x} y={k.y} width={k.w} height={k.h} rx={k.r} /></ClipPath>
            </Defs>
            <G clipPath="url(#stickerClip)">
              <SvgImage href={{ uri: map.uri }} x={0} y={0} width={W} height={H} preserveAspectRatio="xMidYMid slice" />
              <Rect x={0} y={0} width={W} height={H} fill="#03080a" fillOpacity={0.15} />
              {map.fog.map((f, i) => <Circle key={`fog${i}`} cx={f.x} cy={f.y} r={f.r} fill="url(#fog)" />)}
              <SvgText x={k.x + k.w - 24} y={k.y + k.h - 20} fontSize={20} fill="rgba(255,255,255,0.75)" textAnchor="end">{map.credit}</SvgText>
            </G>
            <Rect x={k.x} y={k.y} width={k.w} height={k.h} rx={k.r} fill="none" stroke="rgba(255,255,255,0.35)" strokeWidth={3} />
          </G>
        ) : null}
        <RouteLines route={route} width={12} />
        <SvgText x={W / 2} y={490} fontSize={32} fontWeight="900" fill="#ffffff" letterSpacing={4} textAnchor="middle">{`${c.discipline} · ${c.dogName}`.toUpperCase()}</SvgText>
        <BigKm x={W / 2} y={700} km={c.km} size={210} anchor="middle" />
        <BrandLine {...brandSpot('sticker', W, H)} label={c.recordedWith} />
        <SvgText x={W / 2} y={856} fontSize={60} fontWeight="800" fill="#ffffff" textAnchor="middle">{c.stats.slice(0, 2).map(s => s.value).join('   ')}</SvgText>
      </G>
    );
  }

  return (
    <Svg ref={ref} width={previewWidth} height={previewHeight} viewBox={`0 0 ${W} ${H}`} testID={`zughund-share-canvas-${template}`}>
      <Defs>
        <LinearGradient id="bgDeep" x1="0" y1="0" x2="0.4" y2="1">
          <Stop offset="0" stopColor="#0f2a24" /><Stop offset="0.65" stopColor="#05090b" />
        </LinearGradient>
        <LinearGradient id="shade" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#000" stopOpacity={0.45} /><Stop offset="0.3" stopColor="#000" stopOpacity={0} />
          <Stop offset="0.55" stopColor="#000" stopOpacity={0} /><Stop offset="1" stopColor="#000" stopOpacity={0.6} />
        </LinearGradient>
        <RadialGradient id="glow" cx="0.5" cy="0.3" r="0.9">
          <Stop offset="0" stopColor="#0f2a24" /><Stop offset="0.7" stopColor="#05090b" />
        </RadialGradient>
        <LinearGradient id="mapShade" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#03080a" stopOpacity={0.6} /><Stop offset="0.16" stopColor="#03080a" stopOpacity={0} />
          <Stop offset={story ? '0.55' : '0.5'} stopColor="#03080a" stopOpacity={0} /><Stop offset={story ? '0.74' : '0.72'} stopColor="#03080a" stopOpacity={0.88} />
          <Stop offset="1" stopColor="#03080a" stopOpacity={0.96} />
        </LinearGradient>
        <RadialGradient id="fog" cx="0.5" cy="0.5" r="0.5">
          <Stop offset="0" stopColor="#05100e" stopOpacity={0.97} /><Stop offset="0.72" stopColor="#05100e" stopOpacity={0.95} />
          <Stop offset="1" stopColor="#05100e" stopOpacity={0} />
        </RadialGradient>
        <LinearGradient id="bgDog" x1="0" y1="0" x2="0.3" y2="1">
          <Stop offset="0" stopColor="#12302a" /><Stop offset="0.65" stopColor="#06100e" />
        </LinearGradient>
      </Defs>
      {body}
    </Svg>
  );
});
