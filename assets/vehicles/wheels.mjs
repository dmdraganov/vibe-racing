import { png } from './atlas.mjs';

const { abs, cos, sin, hypot, PI } = Math;
const tau = PI * 2;
function unit(...v) {
  const length = hypot(...v);
  return v.map((x) => x / length);
}
const cross = ([a, b, c], [x, y, z]) => [
  b * z - c * y,
  c * x - a * z,
  a * y - b * x,
];
const sub = (a, b) => a.map((x, i) => x - b[i]);
const clamp = (x) => Math.max(0, Math.min(1, x));

// Coordinates in the generators, before the final YZ scaling. The atlas
// contains the wheel face, a separate rotor below it and the tread at right.
const face = (y, z) => [0.35 + y, 0.35 + z];
const rotor = (y, z) => [0.15 + y * 0.84, 0.85 + z * 0.84];
const scale = (car) => (car === '370z' ? 1.06 : 0.349 / 0.341);
const count = (car) => (car === '370z' ? 8 : 10);

function spoke(car, i, v) {
  const bow = sin(v * PI);
  const r = 0.041 + 0.196 * v;
  if (car === '370z') {
    const w =
      0.028 - 0.008 * bow + 0.008 * Math.exp(-(((v - 0.17) / 0.13) ** 2));
    return [
      r,
      (i * tau) / 8 + 0.17 + 0.023 * bow,
      w,
      0.071 + 0.044 * clamp((v - 0.09) / 0.79) ** 0.57,
      0.011,
    ];
  }
  return [
    r,
    (i * tau) / 10 + 0.028 * bow,
    0.018 - 0.006 * bow,
    0.064 + 0.042 * sin(v * 2),
    0.014,
  ];
}

// Orthographic depth bake. Both sides use the same local +Y,+Z texture
// axes. Reject the rotor, barrel back and any stationary caliper.
function project(car, high, size) {
  const depth = new Float32Array(size * size);
  const samples = new Array(depth.length);
  const k = size / scale(car);
  const sign =
    Math.sign(high.flatMap(({ p }) => p).reduce((sum, [x]) => sum + x, 0)) || 1;
  for (const { name, p, norm, idx } of high) {
    if (/caliper|rotor|tread|shadow/i.test(name)) continue;
    const points = p.map(([x, y, z], i) => [
      sign * x,
      size * 0.35 + k * y - 0.5,
      size * 0.35 + k * z - 0.5,
      norm[i],
    ]);
    for (let i = 0; i < idx.length; i += 3) {
      const a = points[idx[i]],
        b = points[idx[i + 1]],
        c = points[idx[i + 2]];
      if (Math.max(a[0], b[0], c[0]) < 0.055) continue;
      const bx = b[1] - a[1],
        by = b[2] - a[2];
      const cx = c[1] - a[1],
        cy = c[2] - a[2];
      const det = bx * cy - by * cx;
      if (abs(det) < 1e-8) continue;
      const minX = Math.ceil(Math.min(a[1], b[1], c[1]));
      const maxX = Math.max(a[1], b[1], c[1]);
      const minY = Math.ceil(Math.min(a[2], b[2], c[2]));
      const maxY = Math.max(a[2], b[2], c[2]);
      for (let y = minY; y <= maxY; y++) {
        for (let x = minX; x <= maxX; x++) {
          const u = ((x - a[1]) * cy - (y - a[2]) * cx) / det;
          const v = ((y - a[2]) * bx - (x - a[1]) * by) / det;
          const w = 1 - u - v;
          if (Math.min(u, v, w) < -1e-6) continue;
          const d = a[0] * w + b[0] * u + c[0] * v;
          const j = y * size + x;
          if (d < 0.055 || d <= depth[j]) continue;
          depth[j] = d;
          const n = (axis) => w * a[3][axis] + u * b[3][axis] + v * c[3][axis];
          samples[j] = [name, n(1), n(2), abs(n(0))];
        }
      }
    }
  }
  return samples;
}

function tread(u, v) {
  const x = abs((u - 0.85) * 0.9);
  const phase = v * 56 - (x < 0.065 ? x * 4 : x * 7 - 0.12);
  const cut = abs(phase - Math.round(phase));
  const groove = Math.min(abs(x - 0.063), abs(x - 0.022));
  return Math.max(
    clamp((0.005 - groove) / 0.002),
    clamp((0.09 - cut) * 20) *
      clamp((x - 0.009) * 100) *
      clamp((0.117 - x) * 150)
  );
}

const rubber = [29, 28, 32, 184, 5];
const gunmetal = [41, 41, 44, 59, 217];
const alloy = [121, 121, 122, 87, 219];
const chrome = [230, 233, 235, 36, 235];
const barrel = [28, 29, 33, 108, 112];

function bake(car, level, high) {
  const size = [1024, 512, 512, 256][level];
  const samples = project(car, high, size);
  const color = Buffer.alloc(size * (4 * size + 1));
  const normal = Buffer.alloc(size * (3 * size + 1));
  const orm = Buffer.alloc(normal.length);
  const step = 0.001;
  for (let j = 0; j < size; j++) {
    const v = (j + 0.5) / size;
    for (let i = 0; i < size; i++) {
      const u = (i + 0.5) / size;
      let mat = barrel,
        light = 1,
        alpha = 255,
        nx = 0,
        ny = 0,
        nz = 1;
      if (u >= 0.7) {
        mat = rubber;
        light = 1 - 0.61 * tread(u, v);
        nx = tread(u + step, v) - tread(u - step, v);
        ny = (tread(u, v + step) - tread(u, v - step)) * 0.43;
      } else if (v >= 0.7 && u < 0.3) {
        const x = (u - 0.15) / 0.84,
          y = (v - 0.85) / 0.84;
        const r = hypot(x, y);
        if (r > 0.086) {
          mat = alloy;
          const a = (Math.round((Math.atan2(y, x) * 32) / tau) * tau) / 32;
          const dx = x - 0.147 * cos(a),
            dy = y - 0.147 * sin(a);
          const d = hypot(dx, dy);
          const lip = clamp((0.006 - d) * 500);
          if (d < 0.004) alpha = 0;
          light = (0.83 + 0.07 * sin(r * 1530)) * (1 - 0.75 * lip);
          nx = -dx * 180 * lip + x * 0.5 * cos(r * 1530);
          ny = -dy * 180 * lip + y * 0.5 * cos(r * 1530);
        }
      } else if (v < 0.7) {
        const y = u - 0.35,
          z = v - 0.35,
          r = hypot(y, z);
        const hit = samples[j * size + i];
        if (r > 0.252) {
          mat = rubber;
          const rib = (r - 0.285) / 0.012;
          if (abs(rib) < 1.4) {
            const slope =
              sin(tau * rib) * clamp(2 - 4 * abs(rib - Math.round(rib)));
            nx = y * slope;
            ny = z * slope;
            light += 0.07 * cos(tau * rib);
          }
        } else {
          mat = gunmetal;
          if (hit) {
            const [name, a, b, c] = hit;
            if (/chrome/i.test(name)) mat = chrome;
            else if (/alloy/i.test(name)) mat = alloy;
            else if (/graphite/i.test(name)) mat = barrel;
            nx = a;
            ny = b;
            nz = Math.max(0.35, c);
            light = 0.8 + 0.2 * c;
          } else if (level === 3 && r > 0.065 && r < 0.225) {
            const [, angle, width] = spoke(car, 0, (r - 0.041) / 0.196);
            const t = ((Math.atan2(z, y) - angle) * count(car)) / tau;
            if ((abs(t - Math.round(t)) * tau * r) / count(car) > width)
              alpha = 0;
          }
        }
      }
      const a = 1 + j + 4 * (j * size + i);
      const b = 1 + j + 3 * (j * size + i);
      const length = hypot(nx, ny, nz);
      for (let k = 0; k < 3; k++) color[a + k] = Math.round(mat[k] * light);
      color[a + 3] = alpha;
      normal[b] = Math.round(127.5 * (1 + nx / length));
      normal[b + 1] = Math.round(127.5 * (1 + ny / length));
      normal[b + 2] = Math.round(127.5 * (1 + nz / length));
      orm[b] = 255;
      orm[b + 1] = mat[3];
      orm[b + 2] = mat[4];
    }
  }
  return [
    png(size, color, 4, 6),
    png(size, normal, 3, 6),
    png(size, orm, 3, 6),
  ];
}

export function wheelMaterial(car, level, high, addTexture) {
  const name = `${car}-wheel-lod${level}`;
  const [baseColorTexture, normalTexture, metallicRoughnessTexture] = bake(
    car,
    level,
    high
  ).map((buffer, i) =>
    addTexture(`${name}-${['color', 'normal', 'orm'][i]}`, buffer)
  );
  return {
    name,
    doubleSided: true,
    alphaMode: 'MASK',
    alphaCutoff: 0.45,
    pbrMetallicRoughness: { baseColorTexture, metallicRoughnessTexture },
    normalTexture,
  };
}

export function buildWheel(car, level, side, material) {
  const p = [],
    norm = [],
    uv = [],
    tan = [],
    idx = [];
  const k = scale(car);
  const segments = [36, 24, 16, 16][level];

  function vertex(x, r, a, axial, radial, map = face) {
    const c = cos(a),
      s = sin(a);
    const y = r * c,
      z = r * s;
    const n = unit(side * axial, radial * c, radial * s);
    p.push([side * x, y * k, z * k]);
    norm.push(n);
    if (map === face || map === rotor) {
      uv.push(map(y, z));
      tan.push([
        ...unit(-n[0] * n[1], 1 - n[1] ** 2, -n[2] * n[1]),
        side * Math.sign(axial),
      ]);
    } else {
      uv.push([
        map === 'tread' ? 0.85 - x / 0.9 : 0.5 - x,
        map === 'tread' ? a / tau : 0.75 + (0.2 * a) / tau,
      ]);
      tan.push([...unit(-side * radial, axial * c, axial * s), side]);
    }
    return p.length - 1;
  }

  function tri(a, b, c) {
    if (side > 0) idx.push(a, b, c);
    else idx.push(a, c, b);
  }

  function strip(rows) {
    for (let i = 1; i < rows.length; i++) {
      const a = rows[i - 1],
        b = rows[i];
      for (let j = 1; j < a.length; j++) {
        tri(a[j - 1], b[j - 1], b[j]);
        tri(a[j - 1], b[j], a[j]);
      }
    }
  }

  function band(profile, map, n = segments) {
    strip(
      profile.map(([x, r, axial, radial], i) => {
        const prev = profile[Math.max(0, i - 1)];
        const next = profile[Math.min(profile.length - 1, i + 1)];
        const [dx, dr] = unit(next[1] - prev[1], prev[0] - next[0]);
        return Array.from({ length: n + 1 }, (_, j) =>
          vertex(x, r, (j * tau) / n, axial ?? dx, radial ?? dr, map)
        );
      })
    );
  }

  function disc(x, r, n, map = face, dir = 1) {
    const center = vertex(x, 0, 0, dir, 0, map);
    for (let i = 0; i < n; i++) vertex(x, r, (i * tau) / n, dir, 0, map);
    for (let i = 0; i < n; i++)
      tri(center, center + 1 + i, center + 1 + ((i + dir + n) % n));
  }

  const shoulder = [0.103, 0.118, 0.124, 0.124][level];
  const radius = [0.335, 0.328, 0.341, 0.341][level];
  const front = [shoulder, radius],
    rear = [-shoulder, radius];
  band(
    level < 2 ? [front, [0.084, 0.341], [-0.084, 0.341], rear] : [front, rear],
    'tread'
  );
  disc(0.0475, 0.167, [32, 24, 16, 12][level], rotor);
  if (level === 3) {
    disc(shoulder, radius, segments);
    disc(-shoulder, radius, segments, face, -1);
  } else {
    const lip = [0.118, 0.226],
      back = [-0.105, 0.229];
    band(
      [
        lip,
        ...(level === 0
          ? [
              [0.124, 0.235],
              [0.121, 0.248],
            ]
          : []),
        ...(level < 2 ? [[0.119, 0.259]] : []),
        [0.124, 0.297],
        ...(level === 0 ? [[0.118, 0.319]] : []),
        front,
      ],
      face
    );
    band(
      [
        rear,
        ...(level < 2 ? [[-0.124, 0.297]] : []),
        ...(level === 0 ? [[-0.119, 0.259]] : []),
        back,
      ],
      face
    );
    band([back, lip], 'barrel');
    const hub = [20, 12, 12][level];
    disc(0.093, 0.064, hub);
    if (level < 2)
      band(
        [
          [0.093, 0.064],
          [0.046, 0.075],
        ],
        'barrel',
        hub
      );
    if (level === 0)
      band(
        [
          [0.0475, 0.167],
          [0.0245, 0.167],
        ],
        'barrel',
        32
      );

    const steps = [4, 3, 2][level];
    const section =
      level === 0
        ? [
            [-1, -0.5],
            [-1, 0.5],
            [-0.8, 1],
            [0.8, 1],
            [1, 0.5],
            [1, -0.5],
            [0.8, -1],
            [-0.8, -1],
            [-1, -0.5],
          ]
        : level === 1
          ? [
              [-1, -1],
              [-1, 1],
              [1, 1],
              [1, -1],
              [-1, -1],
            ]
          : [
              [-1, 1],
              [1, 1],
            ];
    for (let i = 0; i < count(car); i++) {
      for (let h = 1; h < section.length; h++) {
        const edge = section.slice(h - 1, h + 1);
        const visible = edge.every(([, height]) => height === 1);
        const rows = Array.from({ length: steps + 1 }, (_, j) => {
          const [r, a, width, x, depth] = spoke(
            car,
            i,
            0.09 + (0.91 * j) / steps
          );
          return edge.map(([across, height]) =>
            vertex(x + depth * height, r, a + (across * width) / r, 1, 0)
          );
        });
        // Only the outward face is projected. Give the returns their own
        // tangent frames and a dark, opaque patch in the barrel island.
        if (!visible)
          rows.forEach((row, j) => {
            const across = sub(p[row[1]], p[row[0]]);
            row.forEach((id, l) => {
              const along = sub(
                p[rows[Math.min(steps, j + 1)][l]],
                p[rows[Math.max(0, j - 1)][l]]
              );
              norm[id] = unit(...cross(along, across)).map((x) => x * side);
              tan[id] = [...unit(...along), side];
              uv[id] = [0.4 + (0.2 * j) / steps, 0.8 + 0.1 * l];
            });
          });
        strip(rows);
      }
    }
  }
  return { p, norm, uv, tan, idx, material };
}
