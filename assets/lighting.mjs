// Offline linear HDR probes. One RGBD PNG per face and roughness level.
import { writeFileSync } from 'node:fs';
import { png } from './vehicles/atlas.mjs';

const { abs, sin, cos, sqrt, max, min, floor, PI } = Math;
const clamp = (x) => max(0, min(1, x));

function radiance(room, x, y, z) {
  if (room === 'bay') {
    // Keep this sky neutral: the time of day and local skyline are applied in game.
    const cloud =
      sin(x * 13 + z * 4) + sin(z * 21 - y * 14) + sin(x * 37 + y * 23) * 0.4;
    const skyline =
      0.025 + 0.07 * (0.5 + 0.5 * sin(floor(Math.atan2(z, x) * 31) * 12.7));
    const v =
      y < 0
        ? 0.045 + 0.11 * -y
        : y < skyline
          ? 0.085
          : 0.73 + 0.97 * (1 - y) + 0.8 * clamp(cloud * 0.7);
    return [v, v, v];
  }
  const garage = room === 'garage';
  const side = max(abs(x), abs(z));
  const h = y / max(side, 0.0001);
  const u = (abs(x) > abs(z) ? z : x) / max(side, 0.0001);
  // Softboxes, dark flags, skylights with mullions and a warm rim strip.
  const floorLight = 0.06 + 0.22 * max(-y, 0);
  let base = y < 0 ? floorLight : 0.065 + 0.38 * y;
  let cool = 0,
    warm = 0;
  if (h > 0.165 && h < 0.56 && abs(u) < 0.91) {
    const frame = abs(sin(u * 8.4)) < 0.18 || abs(h - 0.44) < 0.024;
    cool = garage && frame ? 0.06 : (x < 0 ? 3.2 : 2.1) * (0.42 + h);
  }
  if (y > 0.5) {
    const a = abs(x / y),
      b = abs(z / y);
    if (abs(a - 0.64) < 0.1 && b < 1.17) base += 4.2;
    if (
      a < 0.44 &&
      b < 0.9 &&
      (!garage || (abs(sin((z / y) * 12)) > 0.1 && a > 0.017))
    )
      cool += 1.35;
    if (abs(b - 1.08) < 0.052 && a < 0.86) warm += 5;
  }
  if (abs(h - 0.044) < 0.022 && z > 0) warm += 5.2;
  if (garage && abs(h - 0.87) < 0.035 && abs(u) < 0.85) {
    return [4.5, 0.62, 1.72];
  }
  return [
    base + cool * 0.82 + warm,
    base + cool * 0.92 + warm * 0.58,
    base * 1.1 + cool * 1.12 + warm * 0.34,
  ];
}

// Importance-sample the GGX reflected lobe with V = N. Stratify the
// half-vector elevation and rotate by the golden angle around the normal.
function samples(size, level) {
  const alpha = min(1, 2 ** (level / 0.8) / size);
  const count = level === 0 ? 1 : min(512, 8 * 2 ** level);
  const result = [];
  for (let i = 0; i < count; i++) {
    const t = i / count;
    const nz = (2 * (1 - t)) / (1 - t + alpha * alpha * t) - 1;
    if (nz <= 0) break;
    const r = sqrt(1 - nz * nz),
      a = i * PI * (3 - sqrt(5));
    result.push([r * cos(a), r * sin(a), nz]);
  }
  return result;
}

function integrate(room, directions, x, y, z) {
  const length = Math.hypot(x, y, z);
  x /= length;
  y /= length;
  z /= length;
  const side = Math.hypot(x, z);
  const tx = side ? z / side : 1,
    tz = side ? -x / side : 0;
  let r = 0,
    g = 0,
    b = 0,
    weight = 0;
  for (const [u, v, w] of directions) {
    const rgb = radiance(
      room,
      w * x + u * tx + v * y * tz,
      w * y + v * side,
      w * z + u * tz - v * y * tx
    );
    r += rgb[0] * w;
    g += rgb[1] * w;
    b += rgb[2] * w;
    weight += w;
  }
  const divisor = floor(255 / max(1, r / weight, g / weight, b / weight));
  const byte = (value) =>
    Math.round(255 * ((value * divisor) / (255 * weight)) ** (1 / 2.2));
  return [byte(r), byte(g), byte(b), divisor];
}

function bake(room, width) {
  const images = [],
    mipmaps = [];
  let position = 0;
  for (let size = width, level = 0; size >= 1; size /= 2, level++) {
    const directions = samples(width, level);
    for (const face of [
      (u, v) => [1, v, -u],
      (u, v) => [-1, v, u],
      (u, v) => [u, 1, -v],
      (u, v) => [u, -1, v],
      (u, v) => [u, v, 1],
      (u, v) => [-u, v, -1],
    ]) {
      const rows = Buffer.alloc(size * (4 * size + 1));
      for (let j = 0; j < size; j++)
        for (let i = 0; i < size; i++) {
          const ray = face((2 * i + 1) / size - 1, (2 * j + 1) / size - 1);
          rows.set(
            integrate(room, directions, ...ray),
            j * (4 * size + 1) + 1 + 4 * i
          );
        }
      const image = png(size, rows, 4);
      images.push(image);
      mipmaps.push({ position, length: image.length });
      position += image.length;
    }
  }
  // Diffuse fill is deliberately softer than the bright studio strips.
  const zero = [0, 0, 0],
    mean = [0.49, 0.51, 0.57];
  const manifest = {
    version: 2,
    width,
    imageType: 'image/png',
    irradiance: {
      x: zero,
      y: [0.31, 0.32, 0.36],
      z: zero,
      xx: mean,
      yy: mean,
      zz: mean,
      yz: zero,
      zx: zero,
      xy: zero,
    },
    specular: { lodGenerationScale: 0.8, mipmaps },
  };
  writeFileSync(
    `apps/client/public/assets/textures/${room}.env`,
    Buffer.concat([
      Buffer.from('86168796f6d69636', 'hex'),
      Buffer.from(JSON.stringify(manifest) + '\0'),
      ...images,
    ])
  );
}

bake('studio', 512);
bake('garage', 512);
bake('bay', 256);
