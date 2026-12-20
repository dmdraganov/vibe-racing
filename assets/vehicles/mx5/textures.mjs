// Seamless material tiles. Height is converted to tangent-space normals.
import { deflateSync, crc32 } from 'node:zlib';
const { abs, min, max, cos, sin, PI, hypot, floor, exp } = Math,
  tau = 2 * PI;
const frac = (x) => x - floor(x),
  clamp = (x) => max(0, min(1, x));
const noise = (x, y) => {
  let i = Math.imul(x, 73856093) ^ Math.imul(y, 19349663);
  i = Math.imul(i ^ (i >>> 16), 0x45d9f3b);
  return ((i ^ (i >>> 16)) >>> 0) / 4294967296;
};
const ridge = (x, w) => clamp((w - abs(frac(x + 0.5) - 0.5)) * 110 + 0.5);
function hide(u, v) {
  let x = 32 * u,
    y = 32 * v,
    d = 2,
    e = 2;
  for (let i = floor(x) - 1; i <= floor(x) + 1; i++)
    for (let j = floor(y) - 1; j <= floor(y) + 1; j++) {
      let a = i & 31,
        b = j & 31,
        h = hypot(x - i - noise(a, b), y - j - noise(b, a + 53));
      if (h < d) {
        e = d;
        d = h;
      } else e = min(e, h);
    }
  return clamp((e - d) * 4);
}
export const tiles = {
  paint: [
    256,
    0.107,
    0.18,
    (u, v, n) => {
      const flake = n > 0.944 ? 1 : 0,
        grain = (n - 0.5) * 0.032;
      return [
        0.875 + grain + 0.048 * flake,
        0.231 + grain - 0.03 * flake,
        0.09 * flake + grain,
      ];
    },
  ],
  carbon: [
    256,
    0.112,
    0.245,
    (u, v) => {
      const x = 16 * (u + v),
        y = 16 * (v - u),
        warp = ((floor(x) - floor(y)) & 3) < 2;
      let a = warp ? x : y,
        b = warp ? y : x,
        h = sin(PI * frac(a)) ** 0.45,
        filament = cos(tau * 4 * a);
      return [
        0.47 +
          0.18 * h +
          0.15 * Number(warp) +
          0.061 * filament +
          0.045 * sin(PI * b),
        0.33 - 0.081 * h + 0.042 * filament,
        h * 0.69 + 0.045 * filament,
      ];
    },
  ],
  leather: [
    256,
    0.064,
    0.66,
    (u, v, n) => {
      let g = hide(u, v),
        p = hypot(frac(u * 12) - 0.5, frac(v * 12) - 0.5),
        hole = clamp((0.178 - p) * 26);
      return [
        0.665 + 0.16 * g + 0.044 * n - 0.52 * hole,
        0.61 - 0.081 * g + 0.057 * n + 0.18 * hole,
        0.28 * g + 0.042 * n - 0.74 * hole,
      ];
    },
  ],
  tread: [
    256,
    0.23,
    0.96,
    (u, v, n) => {
      const x = abs(v - 0.5) * 0.25,
        edge = clamp((x - 0.058) * 210);
      let slot = ridge(
        3 * u - 11 * x + 2.7 * sin(x * 17) + 0.18 * (v > 0.5),
        0.041
      );
      let cut = ridge(3 * u + 8 * x + 0.19, 0.027) * clamp((0.064 - x) * 240);
      let channel = max(slot, cut, ridge(3 * u + 9 * x, 0.019) * edge);
      return [
        0.77 + 0.095 * n - 0.54 * channel,
        0.68 + 0.073 * n + 0.14 * channel,
        0.079 * n - 0.89 * channel,
      ];
    },
  ],
  wall: [
    256,
    0.1,
    0.76,
    (u, v, n) => {
      let stripe = ridge(v * 8, 0.071) * clamp((v - 0.68) * 28);
      let rib =
        ridge(u * 36 + v * 2, 0.22) *
        clamp((0.19 - abs(v - 0.47)) * 33) *
        clamp((abs(frac(u * 3) - 0.5) - 0.1) * 34);
      return [
        0.74 + 0.062 * n + 0.13 * rib - 0.19 * stripe,
        0.731 + 0.025 * n - 0.088 * rib,
        0.035 * n + 0.27 * rib - 0.28 * stripe,
      ];
    },
  ],
  steel: [
    512,
    0.346,
    0.34,
    (u, v, n) => {
      let r = hypot(u - 0.5, v - 0.5),
        score = noise(floor(r * 710), 4),
        grain = 0.042 * n + 0.12 * score;
      return [
        0.68 + grain + 0.037 * cos(338 * r),
        0.26 + grain,
        0.22 * score + 0.04 * n,
      ];
    },
  ],
};
function int(x) {
  let b = Buffer.alloc(4);
  b.writeUInt32BE(x);
  return b;
}
function chunk(t, b) {
  let a = Buffer.concat([Buffer.from(t), b]);
  return Buffer.concat([int(b.length), a, int(crc32(a))]);
}
function png(n, raw) {
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk(
      'IHDR',
      Buffer.concat([int(n), int(n), Buffer.from([8, 2, 0, 0, 0])])
    ),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
export function generate(key) {
  let [n, , strength, fn] = tiles[key],
    maps = Array.from({ length: 3 }, () => Buffer.alloc(n * (3 * n + 1))),
    height = new Float32Array(n * n);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      let [a, r, h] = fn((x + 0.5) / n, (y + 0.5) / n, noise(x, y)),
        i = y * (3 * n + 1) + 1 + x * 3;
      maps[0].fill(Math.round(255 * clamp(a)), i, i + 3);
      maps[1][i + 1] = Math.round(255 * clamp(r));
      maps[1][i + 2] = 255;
      height[y * n + x] = h;
    }
  const H = (x, y) => height[((y + n) % n) * n + ((x + n) % n)];
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      let a = strength * (H(x - 1, y) - H(x + 1, y)),
        b = strength * (H(x, y - 1) - H(x, y + 1)),
        l = hypot(a, b, 1);
      maps[2].set(
        [a, b, 1].map((t) => Math.round(127.5 * (1 + t / l))),
        y * (3 * n + 1) + 1 + x * 3
      );
    }
  return maps.map((m) => png(n, m));
}
