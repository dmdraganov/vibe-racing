import type { VehicleId } from '@game/content';
import type { Surface } from './roadster.ts';

type Coupe = Exclude<VehicleId, 'mx5'>;
type Point = [number, number, number];
const enamel = 0xffffff;
const carbon = 0x191927;

// Longitudinal stations in the common shell's coordinates, rear to front.
export const coupes = {
  'm3-g80': {
    rear: -1.32,
    roofBack: -0.83,
    roofFront: 0.22,
    front: 0.88,
    height: 1.41,
    halfRoof: 0.6,
    belt: 0.13,
    taper: 0.035,
    spokes: 12,
  },
  '370z': {
    rear: -1.76,
    roofBack: -0.46,
    roofFront: 0.03,
    front: 0.77,
    height: 1.3,
    halfRoof: 0.52,
    belt: 0.085,
    taper: 0.076,
    spokes: 6,
  },
  '911-gt3-rs-992': {
    rear: -1.6,
    roofBack: -0.73,
    roofFront: -0.12,
    front: 0.59,
    height: 1.26,
    halfRoof: 0.54,
    belt: 0.055,
    taper: 0.105,
    spokes: 5,
  },
  gtr: {
    rear: -1.45,
    roofBack: -0.62,
    roofFront: 0.18,
    front: 0.99,
    height: 1.37,
    halfRoof: 0.58,
    belt: 0.15,
    taper: 0.022,
    spokes: 8,
  },
} satisfies Record<Coupe, object>;

export function cabin(
  id: Coupe,
  paint: Surface,
  trim: Surface,
  glass: Surface
) {
  const { rear, roofBack, roofFront, front, height, halfRoof, belt } =
    coupes[id];
  const waist = 0.754 + belt;
  const roof = id === 'gtr' ? trim : paint;
  const tint = id === '370z' ? 0x394765 : 0x344961;
  // Each pair of adjacent stations shares its window and pillar edges.
  const profile = [
    [rear, waist - 0.05, 0.71],
    [roofBack, height - 0.06, halfRoof],
    [(roofBack + roofFront) / 2, height - 0.035, halfRoof + 0.012],
    [roofFront, height - 0.055, halfRoof],
    [front, waist - 0.053, 0.72],
  ] as const;
  for (let i = 0; i < profile.length - 1; i++) {
    const [z0, y0, x0] = profile[i]!;
    const [z1, y1, x1] = profile[i + 1]!;
    const window = i === 0 || i === 3;
    const edge = window ? (i === 0 ? 0.82 : 0.94) : 1;
    const top = (t: number, v: number): Point => {
      const crown =
        (1 - t * t) * (0.035 + (window ? 0.026 * Math.sin(Math.PI * v) : 0));
      return [
        t * (x0 + v * (x1 - x0)),
        y0 + v * (y1 - y0) + crown,
        z0 + v * (z1 - z0),
      ];
    };
    (window ? glass : roof).grid(
      16,
      6,
      window ? tint : roof === paint ? enamel : carbon,
      (u, v) => top((2 * u - 1) * edge, v)
    );
    for (const s of [-1, 1]) {
      if (window) {
        paint.grid(
          2,
          6,
          enamel,
          (u, v) => top(s * (edge + u * (1 - edge)), v),
          s < 0
        );
      }
      const side = (u: number, v: number): Point => {
        const [x, y, z] = top(s, v);
        return [x + u * (s * 0.736 - x), y + u * (waist - 0.07 - y), z];
      };
      // Wide sail panel on the fastbacks, slim rear quarter on the saloon.
      const pillar = i === 0 ? (id === 'm3-g80' ? 0.42 : 0.75) : 0;
      if (pillar)
        paint.grid(2, 2, enamel, (u, v) => side(u, v * pillar), s < 0);
      glass.grid(
        3,
        4,
        tint,
        (u, v) => side(u, pillar + v * (1 - pillar)),
        s < 0
      );
      if (i === 2)
        trim.bar(carbon, side(0, 0), side(1, 0), id === 'm3-g80' ? 0.042 : 0.022);
      trim.bar(carbon, side(0, 0), side(0, 1), 0.015);
    }
  }
  for (const s of [-1, 1]) {
    trim.bar(
      carbon,
      [s * 0.7, waist, front - 0.19],
      [s * 0.86, waist + 0.09, front - 0.26],
      0.026
    );
    paint.oval(
      enamel,
      [s * 0.86, waist + 0.09, front - 0.26],
      [0.102, 0.053, 0.077]
    );
    trim.oval(
      tint,
      [s * 0.86, waist + 0.09, front - 0.32],
      [0.086, 0.04, 0.02]
    );
  }
}

export function coupeTrim(
  id: Coupe,
  paint: Surface,
  trim: Surface,
  lights: Surface,
  brakes: Surface
) {
  const y = 0.674 + coupes[id].belt;
  if (id === '911-gt3-rs-992' || id === 'gtr') {
    const high = id === '911-gt3-rs-992';
    const wing = high ? paint : trim;
    const color = high ? enamel : carbon;
    const top = high ? 1.155 : 1.095;
    for (const s of [-1, 1]) {
      const x = s * (high ? 0.63 : 0.41);
      wing.oval(
        color,
        [x, top - 0.14, -1.79],
        [0.036, 0.154, 0.092],
        0.35,
        -0.36
      );
      if (!high)
        trim.oval(carbon, [s * 0.78, top, -1.85], [0.014, 0.061, 0.135]);
    }
    wing.oval(
      color,
      [0, top, -1.85],
      [high ? 0.69 : 0.79, 0.031, 0.115],
      0.36,
      0.11
    );
  }
  for (const s of [-1, 1]) {
    const x = s * 0.49;
    if (id === 'gtr') {
      for (const offset of [0.37, 0.598]) {
        const r = offset > 0.5 ? 0.099 : 0.075;
        trim.oval(
          carbon,
          [s * offset, y, -1.988],
          [r + 0.02, r + 0.02, 0.032],
          1
        );
        brakes.oval(enamel, [s * offset, y, -2.02], [r, r, 0.017], 1);
        trim.oval(
          0x430f25,
          [s * offset, y, -2.034],
          [r * 0.57, r * 0.57, 0.009],
          1
        );
      }
    } else if (id === '370z') {
      for (const offset of [0, 0.063]) {
        brakes.bar(
          enamel,
          [s * (0.34 + offset), y - 0.105, -2],
          [s * (0.612 + offset), y + 0.096, -2],
          0.025
        );
      }
    } else if (id === 'm3-g80') {
      trim.oval(carbon, [x, y, -1.984], [0.218, 0.077, 0.029], 0.28);
      for (const dy of [-0.032, 0.032]) {
        brakes.oval(enamel, [x, y + dy, -2.014], [0.199, 0.018, 0.012], 0.28);
      }
      brakes.bar(
        enamel,
        [s * 0.67, y - 0.036, -2.014],
        [s * 0.67, y + 0.036, -2.014],
        0.018
      );
    } else {
      trim.oval(carbon, [x, y, -1.988], [0.207, 0.094, 0.03], 0.65);
      for (const dx of [-0.12, 0, 0.12]) {
        brakes.oval(enamel, [x + dx, y, -2.018], [0.046, 0.062, 0.016], 0.75);
      }
    }
    const rise = id === '370z' ? 0.095 : id === 'm3-g80' ? 0 : 0.04;
    const h = 0.51 + coupes[id].belt;
    lights.bar(
      0xffefd2,
      [s * 0.35, h - rise, 1.999],
      [s * 0.66, h, 1.999],
      0.027
    );
    trim.oval(carbon, [s * 0.595, 0.33, 1.978], [0.103, 0.104, 0.033], 0.35);
  }
}
