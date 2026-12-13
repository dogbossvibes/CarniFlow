import { memo, useMemo } from 'react';
import { View } from 'react-native';
import Svg, { Circle, Polyline } from 'react-native-svg';
import { expandedPath, type LatLng, type RouteShape } from './model';

// Kleine Form-Vorschau einer Strecke (ohne Karte, ohne Netz).

export function thumbPoints(points: readonly LatLng[], shape: RouteShape, w: number, h: number, pad = 6): { x: number; y: number }[] {
  const path = expandedPath(points, shape);
  if (path.length < 2) return [];
  const lat0 = path.reduce((s, p) => s + p.latitude, 0) / path.length;
  const kx = Math.cos(lat0 * Math.PI / 180);
  const xs = path.map(p => p.longitude * kx), ys = path.map(p => -p.latitude);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const span = Math.max(maxX - minX, maxY - minY) || 1;
  const scale = Math.min((w - 2 * pad), (h - 2 * pad)) / span;
  const ox = (w - (maxX - minX) * scale) / 2, oy = (h - (maxY - minY) * scale) / 2;
  return xs.map((x, i) => ({ x: ox + (x - minX) * scale, y: oy + (ys[i] - minY) * scale }));
}

export const RoutePlanThumb = memo(function RoutePlanThumb({ points, shape, active = false, size = { w: 54, h: 44 } }: {
  points: readonly LatLng[]; shape: RouteShape; active?: boolean; size?: { w: number; h: number };
}) {
  const pts = useMemo(() => thumbPoints(points, shape, size.w, size.h), [points, shape, size.w, size.h]);
  const color = active ? '#00FFCC' : '#9fb3ad';
  return (
    <View style={{ width: size.w, height: size.h, borderRadius: 10, backgroundColor: '#1c2a24', overflow: 'hidden' }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg width={size.w} height={size.h}>
        {pts.length > 1 && <Polyline points={pts.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')} fill="none" stroke={color} strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />}
        {pts[0] && <Circle cx={pts[0].x} cy={pts[0].y} r={3} fill="#2ecc71" />}
      </Svg>
    </View>
  );
});
