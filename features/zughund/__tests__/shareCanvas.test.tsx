import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { bigKmWidth, brandSpot, brandWidth, ShareCanvas, routeBoxFor, type ShareContent } from '../share/ShareCanvas';
import { SHARE_TEMPLATES, shareSize } from '../share/model';

// Rendert jede Vorlage mit dem echten react-native-svg (Rauchtest, kein Pixelvergleich).
const content: ShareContent = {
  discipline: 'Canicross', dogsLine: 'mit Yam und Malu', dogName: 'Yam', date: '6. Dez. 2026', km: '8,42',
  stats: [{ label: 'Zeit', value: '42:10' }, { label: 'Ø Tempo', value: '5:01' }, { label: 'Ø km/h', value: '12,0' }],
  weekLine: 'Diese Woche 21,6 km', weekRatio: 0.7, recordedWith: 'Getrackt mit', photoUri: null,
};
const route = { lines: [{ color: '#0fc', band: 'fast' as const, points: '100,100 200,150 300,120' }], start: { x: 100, y: 100 }, end: { x: 300, y: 120 } };

it.each(SHARE_TEMPLATES.flatMap(t => (['story', 'post'] as const).map(f => [t, f] as const)))('Vorlage %s (%s) rendert mit Marke ANYVO', (template, format) => {
  const { width, height } = shareSize(template, format);
  let r!: ReactTestRenderer;
  act(() => { r = TestRenderer.create(<ShareCanvas template={template} width={width} height={height} previewWidth={300} content={{ ...content, photoUri: template === 'dog' ? 'file:///x.jpg' : null }} route={route} routeBox={routeBoxFor(template, format, width, height)} />); });
  const json = JSON.stringify(r.toJSON());
  expect(json).toContain('ANYVO');
  expect(json).toContain('8,42');
  act(() => r.unmount());
});

it('Vorlage Route mit Karte zeichnet Kartenbild, Zudeckung und Quelle', () => {
  const { width, height } = shareSize('route', 'story');
  let r!: ReactTestRenderer;
  act(() => { r = TestRenderer.create(<ShareCanvas template="route" width={width} height={height} previewWidth={300} content={content} route={route}
    routeBox={routeBoxFor('route', 'story', width, height)} map={{ uri: 'data:image/jpeg;base64,AAAA', fog: [{ x: 500, y: 600, r: 200 }], credit: 'Apple Karten' }} />); });
  const json = JSON.stringify(r.toJSON());
  expect(json).toContain('Apple Karten');
  expect(json).toContain('ANYVO');
  act(() => r.unmount());
});

it('Vorlage Hund mit Karte zeichnet Kartenbild und Route im Hintergrund', () => {
  const { width, height } = shareSize('dog', 'story');
  let r!: ReactTestRenderer;
  act(() => { r = TestRenderer.create(<ShareCanvas template="dog" width={width} height={height} previewWidth={300} content={{ ...content, photoUri: 'data:image/jpeg;base64,AAAA' }} route={route}
    routeBox={routeBoxFor('dog', 'story', width, height)} map={{ uri: 'data:image/jpeg;base64,BBBB', fog: [], credit: 'Google' }} />); });
  const json = JSON.stringify(r.toJSON());
  expect(json).toContain('Google');
  expect(json).toContain('BBBB');
  expect(json).toContain('AAAA');
  act(() => r.unmount());
});

it('mittige Distanz wird links angesetzt, damit «km» direkt an der Zahl steht', () => {
  const w = bigKmWidth('2,14', 200);
  expect(w).toBeGreaterThan(400);
  expect(w).toBeLessThan(560);
  expect(bigKmWidth('12,40', 200)).toBeGreaterThan(w);
});

it('Vorlage Foto zeichnet das Foto im gewählten Ausschnitt', () => {
  const { width, height } = shareSize('photo', 'story');
  let r!: ReactTestRenderer;
  const photoOf = (crop?: { zoom: number; x: number; y: number }) => {
    act(() => { r = TestRenderer.create(<ShareCanvas template="photo" width={width} height={height} previewWidth={300}
      content={{ ...content, photoUri: 'data:image/jpeg;base64,CCCC', photoSize: { w: 1080, h: 720 }, photoCrop: crop }} route={route}
      routeBox={routeBoxFor('photo', 'story', width, height)} />); });
    const img = r.root.findAll(n => (n.props as { href?: { uri?: string } }).href?.uri === 'data:image/jpeg;base64,CCCC')[0];
    const p = img.props as { x: number; width: number };
    act(() => r.unmount());
    return p;
  };
  expect(photoOf().x).toBeCloseTo(-900);
  expect(photoOf({ zoom: 1, x: 1, y: 0 }).x).toBeCloseTo(0);
  expect(photoOf({ zoom: 2, x: 0, y: 0 }).width).toBeCloseTo(5760);
});

it('Sticker mit Karte legt die Karte auf eine Kachel, ohne Karte bleibt er durchsichtig', () => {
  const { width, height } = shareSize('sticker', 'post');
  let r!: ReactTestRenderer;
  act(() => { r = TestRenderer.create(<ShareCanvas template="sticker" width={width} height={height} previewWidth={300} content={content} route={route}
    routeBox={routeBoxFor('sticker', 'post', width, height)} map={{ uri: 'data:image/jpeg;base64,DDDD', fog: [], credit: 'Apple Karten' }} />); });
  expect(JSON.stringify(r.toJSON())).toContain('DDDD');
  act(() => r.unmount());
  act(() => { r = TestRenderer.create(<ShareCanvas template="sticker" width={width} height={height} previewWidth={300} content={content} route={route}
    routeBox={routeBoxFor('sticker', 'post', width, height)} />); });
  expect(JSON.stringify(r.toJSON())).not.toContain('Apple Karten');
  act(() => r.unmount());
});

it.each(SHARE_TEMPLATES.flatMap(t => (['story', 'post'] as const).map(f => [t, f] as const)))('Markenzeile «GETRACKT MIT ANYVO · ANYVO.APP» liegt ganz im Bild, unter der km-Zahl (%s, %s)', (template, format) => {
  const { width, height } = shareSize(template, format);
  const b = brandSpot(template, width, height);
  const w = brandWidth('GETRACKT MIT');
  const left = b.anchor === 'middle' ? b.x - w / 2 : b.x;
  expect(left).toBeGreaterThanOrEqual(40);
  expect(left + w).toBeLessThanOrEqual(width - 40);
  expect(b.y).toBeLessThanOrEqual(height - 40);
  let r!: ReactTestRenderer;
  act(() => { r = TestRenderer.create(<ShareCanvas template={template} width={width} height={height} previewWidth={300} content={content} route={route} routeBox={routeBoxFor(template, format, width, height)} />); });
  const json = JSON.stringify(r.toJSON());
  expect(json).toContain('GETRACKT MIT');
  expect(json).toContain('ANYVO.APP');
  expect(json).not.toContain('8,42 KM');   // kein Stempel mehr
  // Die Zeile liegt unter der grossen Zahl (die grösste Schrift im Bild).
  const texts = r.root.findAll(n => typeof (n.props as { fontSize?: unknown }).fontSize === 'number' && typeof (n.props as { y?: unknown }).y === 'number');
  const big = texts.reduce((m, n) => ((n.props as { fontSize: number }).fontSize > (m.props as { fontSize: number }).fontSize ? n : m));
  if (!(template === 'dog' && format === 'post')) expect(b.y).toBeGreaterThan((big.props as { y: number }).y);
  act(() => r.unmount());
});
