import { expect, test } from 'vitest';
import { placeRivalDot, radarPoint } from '../../apps/client/src/ui/hud/minimap.ts';

test('далёкие отметки остаются на ободе в направлении цели', () => {
  expect(radarPoint(0, 0)).toEqual({ x: 120, y: 120 });
  expect(radarPoint(0, 200)).toEqual({ x: 120, y: 66 });
  expect(radarPoint(0, 1300)).toEqual({ x: 120, y: 12 });
  expect(radarPoint(-900, -900)).toEqual(radarPoint(-450, -450));
});

test('четыре машины в одной точке видны на мини-карте, в том числе у края', () => {
  for (const car of [
    { x: 120, y: 120 },
    radarPoint(-1500, 1500),
    radarPoint(1500, -1500),
    radarPoint(0, 1500),
  ]) {
    const occupied = [car];
    for (let i = 0; i < 3; i++) {
      const dot = placeRivalDot(car, occupied);
      for (const p of occupied)
        expect(Math.hypot(dot.x - p.x, dot.y - p.y)).toBeGreaterThanOrEqual(12);
      expect(Math.hypot(dot.x - 120, dot.y - 120)).toBeLessThanOrEqual(111);
      occupied.push(dot);
    }
    const far = { x: 50, y: 175 };
    expect(placeRivalDot(far, occupied)).toEqual(far);
  }
});
