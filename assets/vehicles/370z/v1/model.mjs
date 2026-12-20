// Run from the repository root with node assets/vehicles/370z/model.mjs
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
process.chdir(fileURLToPath(new URL('.', import.meta.url)));
const { cos: C, sin: S, PI, abs: A, sqrt: Q, exp: E, sign, max, min } = Math,
  T = 2 * PI;
const seq = (n, f) => Array.from({ length: n + 1 }, (_, i) => f(i / n, i)),
  mix = (a, b, t) => a + (b - a) * t,
  sat = (t) => min(1, max(0, t)),
  pow = (t, p) => sign(t) * A(t) ** p;
const add = (a, b) => a.map((x, i) => x + b[i]),
  sub = (a, b) => a.map((x, i) => x - b[i]),
  mul = (a, k) => a.map((x) => x * k),
  blend = (a, b, t) => add(a, mul(sub(b, a), t)),
  dot = (a, b) => a.reduce((r, x, i) => r + x * b[i], 0),
  cross = ([a, b, c], [d, e, f]) => [
    b * f - c * e,
    c * d - a * f,
    a * e - b * d,
  ],
  unit = (a) => mul(a, 1 / (Math.hypot(...a) || 1));
const X = [1, 0, 0],
  Y = [0, 1, 0],
  Z = [0, 0, 1],
  O = [0, 0, 0],
  sides = [-1, 1];
function curve(p, t) {
  let u = sat(t) * (p.length - 1),
    i = min(p.length - 2, Math.floor(u)),
    f = u - i;
  return p[i].map((b, j) => {
    let a = p[max(0, i - 1)][j],
      c = p[i + 1][j],
      d = p[min(i + 2, p.length - 1)][j];
    return (
      b +
      0.5 *
        f *
        (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)))
    );
  });
}
const mats = [],
  nodes = [],
  meshes = [],
  parts = new Map();
function mat(
  name,
  color,
  metallicFactor,
  roughnessFactor,
  emissiveFactor,
  alpha = 1
) {
  const baseColorFactor = [
    ...color.match(/../g).map((h) => (parseInt(h, 16) / 255) ** 2.2),
    alpha,
  ];
  return (
    mats.push({
      name,
      pbrMetallicRoughness: {
        baseColorFactor,
        roughnessFactor,
        metallicFactor,
      },
      emissiveFactor,
      doubleSided: true,
      ...(alpha < 1 ? { alphaMode: 'BLEND' } : {}),
    }) - 1
  );
}
const paint = mat('body_paint', '555760', 0.66, 0.225),
  rub = mat('Sport rubber', '242328', 0.02, 0.72),
  black = mat('Intake shadow', '08090d', 0, 0.86),
  trim = mat('Graphite satin', '25262b', 0.42, 0.34),
  carbon = mat('Carbon splitter', '18191d', 0.46, 0.27),
  rim = mat('Forged gunmetal', '29292c', 0.85, 0.23),
  metal = mat('Brushed alloy', '999999', 0.86, 0.34),
  chrome = mat('Polished chrome', 'e6e9eb', 0.92, 0.14),
  red = mat('Caliper enamel', 'd11520', 0.4, 0.27),
  glass = mat('Laminated windshield', '18242b', 0.1, 0.12, undefined, 1),
  light = mat('headlights', 'd8f6ff', 0.3, 0.14, [0.54, 0.72, 0.92]),
  tail = mat('taillights', 'a30615', 0.3, 0.17, [0.34, 0.002, 0.006]),
  stop = mat('brake_lights', 'fc1127', 0.18, 0.18, [0.76, 0.006, 0.008]),
  lens = mat('Projector crystal', '71849a', 0.67, 0.09),
  amber = mat('Indicator', 'ff7921', 0.25, 0.25);
let current;
function node(name, translation = O, parent = -1) {
  current = nodes.push({ name, translation }) - 1;
  if (parent >= 0) (nodes[parent].children ??= []).push(current);
  parts.set(current, new Map());
  return current;
}
const body = node('body');
function surface(m, n, k, fn, hint, wrap = false, loop = false) {
  const set = parts.get(current);
  if (!set.has(m)) set.set(m, { p: [], norm: [], idx: [] });
  let { p, norm, idx } = set.get(m),
    base = p.length;
  for (let j = 0; j <= k; j++)
    for (let i = 0; i <= n; i++) {
      const u = i / n,
        v = j / k,
        pt = fn(u, v),
        d = 0.0001;
      const diff = (a, b) =>
        sub(
          fn(wrap ? u + a : sat(u + a), loop ? v + b : sat(v + b)),
          fn(wrap ? u - a : sat(u - a), loop ? v - b : sat(v - b))
        );
      let N = unit(cross(diff(d, 0), diff(0, d)));
      const H = typeof hint === 'function' ? hint(pt, u, v) : hint;
      if (!dot(N, N)) N = unit(H);
      if (dot(N, H) < 0) N = mul(N, -1);
      p.push(pt);
      norm.push(N);
    }
  function tri(a, b, c) {
    const normal = cross(sub(p[b], p[a]), sub(p[c], p[a]));
    if (dot(normal, normal) < 1e-22) return;
    if (dot(normal, add(norm[a], add(norm[b], norm[c]))) < 0) idx.push(a, c, b);
    else idx.push(a, b, c);
  }
  for (let j = 0; j < k; j++)
    for (let i = 0; i < n; i++) {
      let a = base + j * (n + 1) + i,
        b = a + n + 1;
      tri(a, a + 1, b);
      tri(b, a + 1, b + 1);
    }
}
function oval(m, o, r, e = 0.55, n = 16, k = 8, tilt = 0) {
  surface(
    m,
    n,
    k,
    (u, v) => {
      let a = T * u,
        b = (v - 0.5) * PI,
        y = r[1] * pow(S(b), e),
        z = r[2] * pow(S(a) * C(b), e);
      return add(o, [
        r[0] * pow(C(a) * C(b), e),
        y * C(tilt) - z * S(tilt),
        z * C(tilt) + y * S(tilt),
      ]);
    },
    (p) => sub(p, o),
    true
  );
}
function tube(m, path, r, k = 16, n = 7, axis = null, closed = false) {
  let f = typeof path === 'function' ? path : (t) => curve(path, t);
  let ref =
    axis ||
    [X, Y, Z].sort(
      (a, b) => A(dot(a, sub(f(1), f(0)))) - A(dot(b, sub(f(1), f(0))))
    )[0];
  surface(
    m,
    n,
    k,
    (u, v) => {
      let dir = unit(sub(f(sat(v + 0.0001)), f(sat(v - 0.0001)))),
        a = unit(cross(dir, ref)),
        b = cross(dir, a);
      return add(
        f(v),
        mul(
          blend(mul(a, 2 * C(u * T)), mul(b, 2 * S(u * T)), 0.5),
          typeof r === 'function' ? r(v) : r
        )
      );
    },
    (p, u, v) => sub(p, f(v)),
    true,
    closed
  );
}
const ring = (m, o, w, h, r, n = 32) =>
  tube(m, (t) => add(o, [w * C(T * t), h * S(T * t), 0]), r, n, 8, Z);
const rod = (m, a, b, r) => tube(m, (t) => blend(a, b, t), r, 1, 8);
const gauss = (z, w) => E(-((z / w) ** 2));

const end = 2.09,
  dist = (z) => A(A(z) - 1.275),
  hood = mat('Carbon bonnet', '313135', 0.55, 0.29);
function dims(z) {
  let f = gauss(z - 1.28, 0.53),
    b = gauss(z + 1.31, 0.54),
    n = sat((z - 1.31) / 0.78),
    r = sat((-z - 1.57) / 0.52);
  return [
    0.853 + 0.048 * f + 0.052 * b - 0.099 * n ** 3 - 0.09 * r ** 3,
    0.966 - 0.036 * z - 0.226 * n ** 2 - 0.128 * r ** 2,
    0.936 + 0.074 * f + 0.141 * b - 0.024 * z - 0.23 * n ** 2 - 0.174 * r ** 2,
  ];
}
function deck(z, t) {
  let [w, h, l] = dims(z),
    a = A(t);
  return [
    0.965 * w * t,
    mix(h, l, a * a * (3 - 2 * a)) +
      0.024 * gauss(a - 0.82, 0.13) -
      0.043 * a ** 16 +
      0.019 * gauss(a - 0.49, 0.09) * sat(z),
    z - sign(z) * 0.195 * a ** 3 * sat((A(z) - 1.68) / 0.41) ** 2,
  ];
}
const sill = (z) => 0.122 + 0.045 * sat(-z - 1),
  arch = (z) => {
    let d = dist(z);
    return d > 0.390001
      ? sill(z)
      : 0.343 +
          0.375 * Q(max(0, 1 - (d / 0.39) ** 2)) -
          (0.343 - sill(z)) * sat((d - 0.382) / 0.008) ** 2;
  };
function side(z, v, s) {
  let [x, y, q] = deck(z, 1),
    h = mix(y, arch(z), v),
    a = sat((y - h) / 0.105),
    fl = gauss(dist(z), 0.45);
  return [
    s *
      (x +
        0.029 * a * (2 - a) -
        (0.061 - 0.059 * fl) * sat((0.68 - h) / 0.55) ** 2 +
        0.013 * gauss(h - 0.711, 0.064) -
        0.022 * gauss(h - 0.46, 0.14) * (1 - fl)),
    h,
    q,
  ];
}
for (let s of sides) {
  let zs = [-end, -1.665, -0.885, 0.885, 1.665, end];
  for (let i = 0; i < 5; i++) {
    let n = [24, 64, 48, 64, 24][i],
      z = (u) => mix(zs[i], zs[i + 1], i % 2 ? 0.5 - 0.5 * C(PI * u) : u);
    surface(paint, n, 23, (u, v) => deck(z(u), s * v), Y);
    surface(paint, n, 19, (u, v) => side(z(u), v, s), mul(X, s));
    if (i % 2) {
      let lip = (u) => side(z(u), 1, s);
      surface(
        trim,
        n,
        3,
        (u, v) => add(lip(u), [-s * 0.31 * v, 0, 0]),
        (p) => [0, 0.34 - p[1], sign(p[2]) * 1.275 - p[2]]
      );
      tube(paint, lip, 0.009, n, 7, X);
      oval(black, [s * 0.57, 0.417, z(0.5)], [0.021, 0.283, 0.388], 0.36);
    }
  }
  oval(carbon, [s * 0.822, 0.127, 0], [0.071, 0.029, 0.903], 0.28, 32);
  tube(
    paint,
    [
      [s * 0.854, 0.136, 0.894],
      [s * 0.843, 0.204, 0.65],
      [s * 0.842, 0.217, -0.41],
      [s * 0.868, 0.261, -0.76],
      [s * 0.875, 0.33, -0.9],
    ],
    0.022,
    36
  );
}
oval(black, [0, 0.15, 0], [0.67, 0.04, 1.97], 0.22, 40);
// Fastback shell. Stations run from the hatch to the cowl.
function roof(z, t) {
  let [w, h] = dims(z),
    a = A(t),
    b = sat((z + 0.39) / 1.34),
    r = sat((-z - 0.39) / 1.46);
  let top = 1.35 - 0.46 * b ** 1.62 - 0.35 * r ** 1.39;
  let foot = deck(z, 0.917)[1] - 0.025;
  let y = mix(top, foot, a ** 9) - 0.047 * a * a * (1 - a ** 8);
  return [w * 0.887 * t, y, z];
}
for (let s of sides)
  surface(paint, 88, 36, (u, v) => roof(mix(-1.83, 0.975, u), s * v), [
    s,
    1,
    0,
  ]);
function patch(m, fn, n, k, h, border = 0) {
  surface(m, n, k, fn, h);
  if (border)
    for (let a of [0, 1]) {
      tube(trim, (t) => fn(a, t), border, k, 6, X);
      tube(trim, (t) => fn(t, a), border, n, 6, Z);
    }
}
for (let s of sides) {
  let window = (u, v) => {
    let z = mix(-1.075 + 0.051 * v, 0.735 - 0.685 * v, u);
    let a = mix(
      0.975 - 0.093 * (1 - u) ** 5,
      0.753 + 0.109 * (1 - u) ** 4 + 0.017 * u ** 3,
      v
    );
    return add(roof(z, s * a), [s * 0.006, 0.006, 0]);
  };
  patch(glass, window, 46, 16, [s, 1, 0], 0.011);
  for (let q of [-0.78, -0.735])
    tube(
      carbon,
      (t) => window((q + 1.075 - 0.051 * t) / (1.81 - 0.736 * t), t),
      0.014,
      15,
      7,
      Z
    );
  let door = (z, h, d = 0.003) => {
    let y = deck(z, 1)[1];
    return add(side(z, (y - h) / (y - sill(z)), s), [s * d, 0, 0]);
  };
  tube(
    black,
    (t) =>
      door(
        ...curve(
          [
            [0.606, 0.932],
            [0.673, 0.73],
            [0.676, 0.454],
            [0.652, 0.242],
            [0.53, 0.223],
            [-0.32, 0.224],
            [-0.489, 0.254],
            [-0.654, 0.612],
            [-0.69, 0.776],
            [-0.699, 0.982],
          ],
          t
        )
      ),
    0.004,
    88,
    6,
    X
  );
  oval(
    chrome,
    door(-0.623, 0.814, 0.012),
    [0.019, 0.088, 0.039],
    0.39,
    16,
    8,
    -0.25
  );
  oval(
    trim,
    door(-0.622, 0.823, 0.029),
    [0.006, 0.058, 0.013],
    0.33,
    12,
    6,
    -0.25
  );
  tube(
    trim,
    [
      [s * 0.754, 0.96, 0.46],
      [s * 0.855, 1.005, 0.451],
      [s * 0.95, 1.021, 0.446],
    ],
    0.027
  );
  oval(carbon, [s * 0.954, 1.033, 0.456], [0.113, 0.065, 0.09], 0.65, 24, 12);
  oval(lens, [s * 0.953, 1.034, 0.381], [0.096, 0.05, 0.009], 0.6);
  let emblem = door(0.79, 0.643, 0.009);
  tube(
    chrome,
    (t) => add(emblem, [0, 0.036 * S(T * t), 0.036 * C(T * t)]),
    0.003,
    24,
    6,
    X
  );
  tube(
    chrome,
    [
      [0.019, 0.021],
      [0.019, -0.021],
      [-0.019, 0.021],
      [-0.019, -0.021],
    ].map(([y, z]) => add(emblem, [0.002 * s, y, z])),
    0.003,
    12,
    5,
    X
  );
}
for (let s of sides) {
  let screen = (u, v) => {
    let t = 2 * u - 1,
      z =
        s > 0
          ? mix(0.041 - 0.06 * t * t, 0.866 - 0.068 * t * t, v)
          : mix(-0.775, -1.72 + 0.144 * t ** 6, v);
    return add(
      roof(z, t * mix(s > 0 ? 0.686 : 0.692, s > 0 ? 0.907 : 0.658, v)),
      [0, 0.008, 0]
    );
  };
  patch(glass, screen, 48, 25, [0, 1, s], 0.009);
  if (s > 0)
    for (let i of [0, 1])
      tube(
        trim,
        (t) => screen(0.05 + 0.4 * i + 0.414 * t, 0.92 + 0.04 * t),
        0.006,
        16,
        6,
        Y
      );
  else
    for (let j = 1; j < 12; j++)
      tube(trim, (t) => screen(0.045 + 0.91 * t, j / 12), 0.0014, 36, 5, Y);
}

// Fascias. All appliques follow the curvature of the bumper.
function face(s, x, y, d = 0) {
  let w = dims(end * s)[0] * 0.965,
    t = A(x / w),
    h = deck(end * s, min(1, t))[1],
    v = sat((h - y) / (h - sill(end * s)));
  return [
    x,
    y,
    s *
      (end -
        0.195 * t ** 3 +
        0.017 * S(v * PI) -
        0.016 * v ** 5 +
        (s > 0
          ? (0.021 * gauss(y - 0.496, 0.054) -
              0.025 * gauss(y - 0.309, 0.093) +
              0.055 * gauss(y - 0.196, 0.041)) *
            gauss(t - 0.79, 0.27)
          : 0.017 * gauss(y - 0.541, 0.074) -
            0.016 * gauss(y - 0.43, 0.088) +
            0.019 * gauss(y - 0.797, 0.037)) *
          sat(v * 9) +
        d),
  ];
}
for (let s of sides) {
  let z = end * s;
  surface(
    paint,
    60,
    24,
    (u, v) => {
      let t = u * 2 - 1,
        [x, y] = deck(z, t),
        p = side(z, v, 1),
        pt = face(s, x, mix(y, sill(z), v));
      pt[0] += (p[0] - deck(z, 1)[0]) * t ** 5;
      pt[2] = mix(pt[2], p[2], A(t) ** 8);
      return pt;
    },
    mul(Z, s)
  );
  tube(
    carbon,
    (u) => face(s, 0.761 * (2 * u - 1), sill(z) - 0.018, 0.026),
    0.019,
    44,
    9,
    Y
  );
}
function panel(m, s, path, d, lip = 0, border = trim) {
  let points = [path.at(-1), ...path, path[0], path[1]];
  const p = (t) => curve(points, (1 + t * path.length) / (path.length + 2));
  let center = mul(path.reduce(add, [0, 0]), 1 / path.length);
  surface(
    m,
    path.length * 5,
    9,
    (u, v) => face(s, ...blend(center, p(u), v), d),
    mul(Z, s),
    true
  );
  if (lip)
    tube(
      border,
      (u) => face(s, ...p(u), d + 0.003),
      lip,
      path.length * 5,
      7,
      Z
    );
}

panel(
  black,
  1,
  [
    [-0.446, 0.454],
    [-0.385, 0.492],
    [0.385, 0.492],
    [0.446, 0.454],
    [0.371, 0.188],
    [0, 0.168],
    [-0.371, 0.188],
  ],
  0.013,
  0.012,
  carbon
);
for (let i = 0; i < 4; i++)
  tube(
    trim,
    (t) => face(1, (2 * t - 1) * (0.35 + i * 0.019), 0.228 + i * 0.062, 0.023),
    i === 3 ? 0.015 : 0.007,
    34,
    6,
    Y
  );
panel(
  trim,
  -1,
  [
    [-0.489, 0.395],
    [-0.356, 0.606],
    [0.356, 0.606],
    [0.489, 0.395],
  ],
  0.014,
  0.011,
  carbon
);
panel(
  paint,
  -1,
  [
    [-0.33, 0.428],
    [-0.274, 0.563],
    [0.274, 0.563],
    [0.33, 0.428],
  ],
  0.024,
  0.006
);
panel(
  carbon,
  -1,
  [
    [-0.59, 0.182],
    [-0.51, 0.326],
    [0, 0.349],
    [0.51, 0.326],
    [0.59, 0.182],
    [0, 0.12],
  ],
  0.023,
  0.014
);
for (let s of sides) {
  let mirror = (p) => p.map(([x, y]) => [x * s, y]);
  panel(
    black,
    1,
    mirror([
      [0.445, 0.383],
      [0.703, 0.439],
      [0.682, 0.209],
      [0.425, 0.181],
    ]),
    0.021,
    0.014,
    carbon
  );
  for (let i = 0; i < 10; i++)
    tube(
      trim,
      (t) => face(1, s * (0.467 + 0.021 * i), 0.214 + 0.162 * t, 0.025),
      0.003,
      5,
      4,
      X
    );
  for (let i = 0; i < 6; i++)
    oval(
      light,
      face(1, s * (0.665 + 0.019 * S((PI * i) / 5)), 0.228 + i * 0.036, 0.045),
      [0.008, 0.008, 0.008],
      1,
      8,
      5
    );
  tube(
    light,
    (t) => face(1, s * (0.477 + 0.16 * t), 0.161 + 0.013 * t, 0.026),
    0.006,
    11,
    6,
    Y
  );
  panel(
    black,
    -1,
    mirror([
      [0.594, 0.559],
      [0.744, 0.58],
      [0.721, 0.257],
      [0.617, 0.235],
    ]),
    0.024,
    0.014,
    carbon
  );
  tube(
    trim,
    (t) => face(-1, s * 0.685, 0.25 + 0.311 * t, 0.039),
    0.012,
    8,
    6,
    X
  );
  for (let x of [0.163, 0.288])
    oval(trim, [s * x, 0.215, -2.085], [0.012, 0.12, 0.044], 0.36);
  let exhaust = [s * 0.452, 0.212, -2.123];
  ring(chrome, exhaust, 0.062, 0.062, 0.006);
  oval(black, add(exhaust, [0, 0, 0.009]), [0.06, 0.06, 0.008], 1);
  surface(
    metal,
    36,
    1,
    (u, v) => add(exhaust, [0.062 * C(u * T), 0.062 * S(u * T), 0.16 * v]),
    (p) => [p[0] - exhaust[0], p[1] - 0.212, 0],
    true
  );
  panel(
    tail,
    -1,
    mirror([
      [0.425, 0.694],
      [0.618, 0.858],
      [0.69, 0.795],
      [0.757, 0.721],
      [0.692, 0.682],
    ]),
    0.023,
    0.008,
    carbon
  );
  panel(
    chrome,
    -1,
    mirror([
      [0.481, 0.72],
      [0.612, 0.846],
      [0.583, 0.726],
    ]),
    0.032
  );
  tube(
    stop,
    (t) => face(-1, s * (0.454 + 0.272 * t), 0.704 + 0.008 * t, 0.041),
    0.011,
    22,
    6,
    Y
  );
  for (let i = 0; i < 4; i++)
    oval(
      lens,
      face(-1, s * (0.551 + i * 0.016), 0.741 + 0.022 * i, 0.043),
      [0.014, 0.01, 0.009],
      0.8,
      8,
      6
    );
  // Swept lamps crossing the shoulder
  let lamp = (u, v) => {
    let z = mix(2.089, 1.476, u),
      a = mix(
        0.616 + 0.209 * u - 0.045 * gauss(u - 0.33, 0.09),
        0.942 - 0.112 * u + 0.051 * gauss(u - 0.31, 0.09),
        v
      );
    return add(deck(z, s * a), [0, 0.01, 0]);
  };
  patch(lens, lamp, 32, 12, Y, 0.006);
  tube(light, (t) => lamp(t, 0.035), 0.006, 30, 6, X);
  tube(chrome, (t) => lamp(t, 0.964), 0.006, 30, 6, X);
  tube(
    amber,
    (t) => add(lamp(0.32 + 0.49 * t, 0.812), [0, 0.005, 0]),
    0.009,
    20,
    7,
    X
  );
  let o = add(lamp(0.258, 0.49), [0, 0.006, 0]);
  oval(carbon, o, [0.058, 0.019, 0.052], 1, 20, 10, 0.61);
  oval(lens, add(o, [0, 0.011, 0.011]), [0.044, 0.022, 0.042], 1, 20, 10, 0.61);
  tube(
    chrome,
    (t) =>
      add(o, [
        0.048 * C(T * t),
        0.011 + 0.028 * S(T * t),
        0.012 - 0.039 * S(T * t),
      ]),
    0.006,
    30,
    7,
    Y
  );
  surface(
    tail,
    22,
    6,
    (u, v) => {
      let x = 0.526 + 0.187 * u;
      return blend(
        add(deck(-end, (s * x) / (0.965 * dims(-end)[0])), [0, 0.01, -0.006]),
        face(-1, s * x, 0.733 + 0.08 * S(PI * u), 0.031),
        v
      );
    },
    [0, 1, -1]
  );
  let rear = (u, v) =>
    add(
      deck(
        -2.089 + 0.456 * u,
        s * mix(0.635 + 0.305 * u, 0.994 - 0.049 * u, v)
      ),
      [0, 0.008, 0]
    );
  patch(tail, rear, 28, 10, Y);
  tube(stop, (t) => rear(t, 0.85), 0.008, 28, 6, X);
  let bonnet = (u, v, d = 0.005) =>
    add(deck(mix(0.864, 2.088, u), s * v * (0.881 - 0.274 * u)), [0, d, 0]);
  patch(hood, bonnet, 40, 22, Y);
  tube(black, (t) => bonnet(t, 1), 0.004, 40, 6, X);
  for (let i = 0; i < 3; i++) {
    let vent = (u, v) =>
      bonnet(0.154 + 0.112 * i + 0.096 * u, 0.513 + 0.313 * v, 0.014);
    patch(black, vent, 6, 9, Y, 0.004);
    tube(trim, (t) => add(vent(0, t), [0, 0.009, 0]), 0.009, 12, 6, Z);
  }
  let pin = bonnet(0.838, 0.828, 0.012);
  oval(metal, pin, [0.029, 0.008, 0.048], 0.72, 16, 6, 0.45);
  oval(trim, add(pin, [0, 0.007, 0]), [0.022, 0.008, 0.039], 0.72, 16, 6, 0.45);
  oval(
    carbon,
    [s * 0.481, 0.97, -1.908],
    [0.054, 0.081, 0.099],
    0.45,
    16,
    8,
    -0.25
  );
}
oval(tail, [0, 0.232, -2.12], [0.056, 0.054, 0.009], 0.36);
tube(stop, (t) => face(-1, (t - 0.5) * 0.394, 0.817, 0.003), 0.008, 24, 7, Y);
surface(
  carbon,
  44,
  18,
  (u, v) => {
    let a = 2 * u - 1;
    return [
      0.672 * a,
      1.048 - 0.048 * a * a + 0.014 * S(T * v) - 0.028 * C(T * v),
      -1.955 + 0.12 * a * a + 0.116 * C(T * v),
    ];
  },
  (p, u, v) => [0, S(T * v), C(T * v)],
  false,
  true
);
ring(rim, [0, 0.572, 2.108], 0.052, 0.043, 0.007);
oval(trim, [0, 0.572, 2.119], [0.062, 0.014, 0.006], 0.32);

// Sculta machined rotor, local Z mapped to the axle
execFileSync(process.execPath, [
  '../../../../node_modules/sculta-3d/bin/sculta.mjs',
  'eval',
  '--strict',
  '--scene',
  '--out',
  'brake.obj',
  'brake.sculta',
]);
let verts = [null],
  faces = [];
for (let line of fs.readFileSync('brake.obj', 'utf8').split(/\r?\n/)) {
  let [kind, ...vals] = line.split(' ');
  if (kind === 'v') verts.push(vals.map(Number));
  if (kind === 'f') faces.push(vals.map(Number));
}
fs.unlinkSync('brake.obj');
for (let s of sides)
  for (let f of [1, -1]) {
    let o = [s * 0.79, 0.3416, f * 1.275];
    current = body;
    let steer = node(
      'steer_' + (f > 0 ? 'f' : 'r') + (s > 0 ? 'r' : 'l'),
      o,
      body
    );
    oval(red, [s * 0.064, 0, -0.139], [0.032, 0.111, 0.048], 0.49);
    node('wheel_' + (f > 0 ? 'f' : 'r') + (s > 0 ? 'r' : 'l'), O, steer);
    function wheel(m, profile, n = 56) {
      for (let i = 1; i < profile.length; i++) {
        let a = profile[i - 1],
          b = profile[i];
        surface(
          m,
          n,
          1,
          (u, v) => {
            let [x, r] = blend(a, b, v);
            return [s * x, r * C(u * T), r * S(u * T)];
          },
          (p, u) => [
            s * (b[1] - a[1]),
            (a[0] - b[0]) * C(u * T),
            (a[0] - b[0]) * S(u * T),
          ],
          true
        );
      }
    }
    let tire = [
      [0.096, 0.244],
      [0.119, 0.259],
      [0.124, 0.297],
      [0.118, 0.319],
      [0.103, 0.335],
      [0.084, 0.341],
    ];
    for (let x of [0.063, 0.022, -0.022, -0.063])
      tire.push(
        [x + 0.005, 0.341],
        [x + 0.003, 0.333],
        [x - 0.003, 0.333],
        [x - 0.005, 0.341]
      );
    wheel(rub, [
      ...tire,
      ...tire
        .slice(0, 6)
        .reverse()
        .map(([x, r]) => [-x, r]),
      [0.096, 0.244],
    ]);
    for (let i = 0; i < 56; i++) {
      for (let b of sides) {
        surface(
          black,
          4,
          1,
          (u, v) => {
            let a = ((i + 0.28 * u) / 56) * T + 0.008 * v;
            let x = b * (0.069 + 0.045 * u),
              r = 0.3416 - 0.017 * u ** 3;
            return [x, r * C(a), r * S(a)];
          },
          (p) => [0, p[1], p[2]]
        );
      }
    }
    wheel(rim, [
      [0.118, 0.226],
      [0.124, 0.235],
      [0.121, 0.248],
      [0.107, 0.253],
      [-0.101, 0.251],
      [-0.105, 0.229],
      [0.118, 0.226],
    ]);
    wheel(metal, [
      [0.122, 0.236],
      [0.124, 0.238],
      [0.122, 0.24],
    ]);
    wheel(
      trim,
      [
        [0.044, 0],
        [0.044, 0.086],
        [-0.055, 0.086],
        [-0.055, 0],
      ],
      28
    );
    wheel(
      rim,
      [
        [0.093, 0],
        [0.093, 0.064],
        [0.046, 0.075],
        [0.046, 0],
      ],
      32
    );
    wheel(
      chrome,
      [
        [0.095, 0.026],
        [0.097, 0.029],
        [0.092, 0.031],
      ],
      24
    );
    for (let i = 0; i < 8; i++) {
      let a = (T * i) / 8;
      surface(
        rim,
        10,
        7,
        (u, v) => {
          let r = 0.041 + 0.196 * v,
            w = 0.025 - 0.008 * S(v * PI),
            b = a + 0.045 * S(v * PI) + (w * pow(C(u * T), 0.48)) / r;
          return [
            s * (0.074 + 0.029 * S(v * 2) + 0.014 * pow(S(u * T), 0.52)),
            r * C(b),
            r * S(b),
          ];
        },
        (p, u, v) => [s * S(u * T), -S(a) * C(u * T), C(a) * C(u * T)],
        true
      );
      if (i < 5)
        oval(
          metal,
          [
            s * 0.095,
            0.046 * C((i * T) / 5 + 0.23),
            0.046 * S((i * T) / 5 + 0.23),
          ],
          [0.008, 0.007, 0.007],
          0.5,
          8,
          4
        );
    }
    for (let a of [0, 1, 2]) {
      let r = 0.273 + 0.012 * a;
      tube(
        rub,
        (t) => [s * (0.122 + (0.002 * a) / 2), r * C(T * t), r * S(T * t)],
        0.0024,
        52,
        5,
        X
      );
    }
    let g = parts.get(current).get(metal);
    for (let face of faces) {
      let P = face.map((i) => {
        let [y, z, x] = verts[i];
        return [s * (x + 0.036), y, z];
      });
      if (s < 0) P.reverse();
      let N = unit(cross(sub(P[1], P[0]), sub(P[2], P[0])));
      for (let p of P) {
        g.idx.push(g.p.length);
        g.p.push(p);
        g.norm.push(N);
      }
    }
  }

for (let [name, materials] of [
  ['headlights', [light]],
  ['taillights', [tail]],
  ['brake_lights', [stop]],
]) {
  let id = node(name, O, body);
  for (let m of materials) {
    parts.get(id).set(m, parts.get(body).get(m));
    parts.get(body).delete(m);
  }
}
// Center the full body at ground level, including the diffuser.
let lo = Infinity,
  hi = -Infinity;
for (let [id, map] of parts)
  if (id === body || nodes[id].name.endsWith('lights')) {
    for (let { p } of map.values())
      for (let v of p) {
        lo = min(lo, v[2]);
        hi = max(hi, v[2]);
      }
  }
let center = (hi + lo) / 2;
const fit = 4.265 / (hi - lo);
for (let [id, map] of parts) {
  if (nodes[id].name.startsWith('steer_'))
    nodes[id].translation[2] = nodes[id].translation[2] - center * fit;
  if (id === body || nodes[id].name.endsWith('lights'))
    for (let { p } of map.values())
      for (let v of p) {
        v[2] = (v[2] - center) * fit;
        v[1] = max(v[1], 0);
      }
}
mats[paint].extensions = {
  KHR_materials_clearcoat: {
    clearcoatFactor: 0.92,
    clearcoatRoughnessFactor: 0.12,
  },
};
// Pack indexed primitives by material
let chunks = [],
  size = 0,
  accessors = [],
  bufferViews = [];
function pack(data, index = false) {
  let b = Buffer.from(
    (index ? new Uint32Array(data) : new Float32Array(data.flat())).buffer
  );
  let bufferView =
    bufferViews.push({
      buffer: 0,
      byteOffset: size,
      byteLength: b.length,
      target: index ? 34963 : 34962,
    }) - 1;
  size += b.length;
  chunks.push(b);
  let meta = {};
  if (!index) {
    meta.min = [Infinity, Infinity, Infinity];
    meta.max = mul(meta.min, -1);
    for (let p of data)
      p.forEach((v, i) => {
        if (!Number.isFinite(v)) throw Error('nonfinite');
        meta.min[i] = min(meta.min[i], v);
        meta.max[i] = max(meta.max[i], v);
      });
  }
  return (
    accessors.push({
      bufferView,
      type: index ? 'SCALAR' : 'VEC3',
      componentType: index ? 5125 : 5126,
      count: data.length,
      ...meta,
    }) - 1
  );
}
for (let [id, map] of parts) {
  if (!map.size) continue;
  if (nodes[id].name.startsWith('wheel_r')) {
    nodes[id].mesh = nodes.find(
      (x) => x.name === 'wheel_f' + nodes[id].name.at(-1)
    ).mesh;
    continue;
  }
  let primitives = [];
  for (let [material, { p, norm, idx }] of map) {
    let attributes = { POSITION: pack(p), NORMAL: pack(norm) };
    primitives.push({ material, attributes, indices: pack(idx, true) });
  }
  nodes[id].mesh = meshes.push({ name: nodes[id].name, primitives }) - 1;
}
let doc = {
  extensionsUsed: ['KHR_materials_clearcoat'],
  asset: { version: '2.0', generator: 'AFTERLIGHT / 370Z Z34' },
  scenes: [{ name: '370Z Z34', nodes: [0] }],
  scene: 0,
  nodes,
  meshes,
  materials: mats,
  buffers: [{ byteLength: size }],
  bufferViews,
  accessors,
};
let json = Buffer.from(JSON.stringify(doc));
json = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 32)]);
let words = (...a) => Buffer.from(new Uint32Array(a).buffer);
fs.writeFileSync(
  'Nissan-370Z.glb',
  Buffer.concat([
    words(0x46546c67, 2, 28 + json.length + size, json.length, 0x4e4f534a),
    json,
    words(size, 0x004e4942),
    ...chunks,
  ])
);

