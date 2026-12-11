import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { PhotoCropOverlay } from '../share/PhotoCropOverlay';
import { PHOTO_CROP_CENTER, type PhotoCrop } from '../share/photoCrop';

const ev = (touches: { pageX: number; pageY: number }[]) => ({ nativeEvent: { touches, pageX: touches[0]?.pageX ?? 0, pageY: touches[0]?.pageY ?? 0 } });

it('ein Finger verschiebt, zwei Finger zoomen', () => {
  const seen: PhotoCrop[] = [];
  let r!: ReactTestRenderer;
  act(() => { r = TestRenderer.create(<PhotoCropOverlay testID="area" frame={{ x: 0, y: 0, w: 1080, h: 1920 }} scale={0.25}
    img={{ w: 1080, h: 720 }} crop={PHOTO_CROP_CENTER} onChange={c => seen.push(c)} hint="Ziehen" />); });
  const area = r.root.findAll(n => n.props.testID === 'area' && typeof n.props.onResponderGrant === 'function')[0];
  act(() => { area.props.onResponderGrant(ev([{ pageX: 100, pageY: 100 }])); });
  act(() => { area.props.onResponderMove(ev([{ pageX: 150, pageY: 100 }])); });
  expect(seen.at(-1)!.x).toBeGreaterThan(0);          // nach rechts gezogen → linker Teil sichtbar
  expect(seen.at(-1)!.zoom).toBe(1);
  act(() => { area.props.onResponderMove(ev([{ pageX: 100, pageY: 100 }, { pageX: 200, pageY: 100 }])); }); // zweiter Finger: neu ansetzen
  act(() => { area.props.onResponderMove(ev([{ pageX: 50, pageY: 100 }, { pageX: 250, pageY: 100 }])); });
  expect(seen.at(-1)!.zoom).toBeCloseTo(2);
  act(() => { area.props.onResponderRelease(); });
  act(() => r.unmount());
});
