import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { ShareCanvas, routeBoxFor, type ShareContent } from '../share/ShareCanvas';
import { SHARE_TEMPLATES, shareSize } from '../share/model';

// Rendert jede Vorlage mit dem echten react-native-svg (Rauchtest, kein Pixelvergleich).
const content: ShareContent = {
  discipline: 'Canicross', dogsLine: 'mit Yam und Malu', dogName: 'Yam', date: '6. Dez. 2026', km: '8,42',
  stats: [{ label: 'Zeit', value: '42:10' }, { label: 'Ø Tempo', value: '5:01' }, { label: 'Ø km/h', value: '12,0' }],
  weekLine: 'Diese Woche 21,6 km', weekRatio: 0.7, recordedWith: 'Aufgezeichnet mit', photoUri: null,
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
