import { zughundLiveContent } from '../liveStatus';


describe('zughundLiveContent', () => {
  it('Zahlen getrennt, Balken im laufenden Kilometer', () => {
    const c = zughundLiveContent({
      title: 'Canicross · Yam', distanceM: 2370, elapsedS: 739, paused: false, comma: true, side: '5:12 /km',
      pausedLabel: 'Pausiert', kmRunningLabel: n => `km ${n} läuft`,
    });
    expect(c).toMatchObject({ value: '2,37', unit: 'km', chip: '2,37 km', elapsedText: '12:19', detail: 'km 3 läuft', progressEnd: '3 km' });
    expect(c.progress).toBeCloseTo(0.37);
  });
  it('Punkt statt Komma, Start bei 0', () => {
    const c = zughundLiveContent({ title: 'x', distanceM: 0, elapsedS: 0, paused: true, comma: false, side: '', pausedLabel: 'Paused', kmRunningLabel: n => `km ${n}` });
    expect(c).toMatchObject({ value: '0.00', paused: true, progress: 0, detail: 'km 1' });
  });
});
