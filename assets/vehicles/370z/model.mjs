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
const paint = mat('body_paint', '52535a', 0.66, 0.225),
  rub = mat('Sport rubber', '242328', 0.02, 0.72),
  black = mat('Intake shadow', '08090d', 0, 0.86),
  trim = mat('Graphite satin', '25262b', 0.42, 0.34),
  carbon = mat('Carbon splitter', '18191d', 0.46, 0.27),
  rim = mat('Forged gunmetal', '29292c', 0.85, 0.23),
  metal = mat('Brushed alloy', '787878', 0.86, 0.34),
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
  hood = mat('Carbon bonnet', '454548', 0.55, 0.29);
// Longitudinal stations: axle line, outer envelope, centre height, wing height.
const stations = [
  [-2.09, 0.798, 0.806, 0.795],
  [-1.98, 0.845, 0.894, 0.898],
  [-1.79, 0.891, 0.971, 0.971],
  [-1.48, 0.913, 1.034, 1.035],
  [-1.23, 0.914, 1.043, 1.081],
  [-0.92, 0.887, 1.012, 1.054],
  [-0.67, 0.857, 0.977, 0.986],
  [-0.32, 0.851, 0.96, 0.954],
  [0.36, 0.851, 0.954, 0.948],
  [0.73, 0.864, 0.958, 0.945],
  [1.06, 0.891, 0.933, 0.938],
  [1.32, 0.905, 0.901, 0.918],
  [1.55, 0.901, 0.852, 0.868],
  [1.79, 0.884, 0.778, 0.787],
  [1.97, 0.841, 0.692, 0.678],
  [2.09, 0.788, 0.58, 0.573],
];
function dims(z) {
  let i = 1;
  while (i < stations.length - 1 && stations[i][0] < z) i++;
  let a = stations[i - 1],
    b = stations[i],
    t = sat((z - a[0]) / (b[0] - a[0]));
  let l = stations[max(0, i - 2)],
    r = stations[min(i + 1, stations.length - 1)];
  return [1, 2, 3].map(
    (j) =>
      mix(a[j], b[j], t * t * (3 - 2 * t)) +
      (b[0] - a[0]) *
        t *
        (1 - t) *
        (((1 - t) * (b[j] - l[j])) / (b[0] - l[0]) -
          (t * (r[j] - a[j])) / (r[0] - a[0]))
  );
}
function deck(z, t) {
  let [w, h, l] = dims(z),
    a = A(t),
    q = sat((a - 0.34) / 0.5),
    front = sat((z - 0.64) / 0.36);
  let y =
    mix(h, l, q * q * (3 - 2 * q)) -
    (0.047 - 0.025 * ease(1.68, 2.09, A(z))) * a ** 14 +
    0.016 * gauss(a - 0.816, 0.109) -
    0.009 * gauss(a - 0.692, 0.065) +
    front * (0.006 * gauss(a - 0.305, 0.04) - 0.02 * a * a);
  return [
    0.967 * w * t,
    y,
    z - sign(z) * 0.167 * a ** 3 * sat((A(z) - 1.68) / 0.41) ** 2,
  ];
}
const sill = (z) => 0.112 + 0.049 * sat((-z - 1.6) / 0.49);
const arch = (z) => {
  let d = dist(z);
  return d > 0.390001
    ? sill(z)
    : 0.359 +
        0.389 * Q(max(0, 1 - (d / 0.39) ** 2)) -
        (0.36 - sill(z)) * sat((d - 0.381) / 0.009) ** 2;
};
function side(z, v, s) {
  let [x, y, q] = deck(z, 1),
    h = mix(y, arch(z), v),
    a = sat((y - h) / 0.128),
    fl = gauss(dist(z), 0.465);
  let radial = Math.hypot(dist(z), max(0, h - 0.36));
  let crease =
    0.007 * gauss(h - (0.705 - 0.03 * z), 0.051) -
    0.004 * gauss(h - 0.62, 0.082);
  let waist =
    crease -
    0.066 * sat((0.68 - h) / 0.58) ** 1.6 -
    0.015 * gauss(h - 0.34, 0.15);
  let roll =
    0.009 * gauss(radial - 0.415, 0.032) - 0.011 * gauss(radial - 0.507, 0.087);
  return [
    s *
      (x +
        a *
          (2 - a) *
          (0.028 +
            waist * (1 - fl) +
            roll +
            0.009 * fl * gauss(h - 0.39, 0.31))),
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
      tube(paint, lip, 0.005, n, 7, X);
      oval(black, [s * 0.57, 0.417, z(0.5)], [0.021, 0.349, 0.392], 0.69);
    }
  }
  oval(carbon, [s * 0.822, 0.109, 0], [0.067, 0.029, 0.877], 0.28, 32);
  tube(
    paint,
    [
      [s * 0.854, 0.136, 0.894],
      [s * 0.843, 0.204, 0.65],
      [s * 0.842, 0.217, -0.41],
      [s * 0.868, 0.261, -0.76],
      [s * 0.875, 0.33, -0.9],
    ],
    0.013,
    36
  );
}
oval(black, [0, 0.15, 0], [0.67, 0.04, 1.97], 0.22, 40);
// Roof crown, radiused cant rails and tapered greenhouse.
function roof(z, t) {
  let a = A(t),
    u = sat((z + 0.052) / 0.977),
    v = sat((-z - 0.052) / 1.77);
  let crown =
    1.335 -
    0.426 * (Math.sqrt(u * u + 0.016) - 0.126) * 1.13 -
    0.377 * v ** 1.74;
  let base = deck(z, 0.919)[1] - 0.016;
  let edge = 0.765 - 0.052 * v ** 2 + 0.019 * u;
  let k = sat((a - 0.7) / 0.3);
  let y =
    crown - 0.034 * min(a / 0.72, 1) ** 2 - (crown - 0.034 - base) * k ** 1.24;
  return [edge * t, y, z];
}
for (let s of sides)
  surface(paint, 94, 50, (u, v) => roof(mix(-1.83, 0.975, u), s * v), [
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
    let z = mix(-1.036 + 0.066 * (1 - v), 0.669 - 0.635 * v, u);
    let a = mix(
      0.992 - 0.105 * (1 - u) ** 6,
      0.762 + 0.055 * (1 - u) ** 6 + 0.008 * u ** 5,
      v
    );
    return add(roof(z, s * a), [s * 0.006, 0.004, 0]);
  };
  patch(glass, window, 52, 16, [s, 1, 0], 0.007);
  surface(
    carbon,
    6,
    16,
    (u, v) =>
      add(window((0.21 + 0.075 * u + 0.066 * v) / (1.639 - 0.569 * v), v), [
        s * 0.009,
        0.005,
        0,
      ]),
    [s, 1, 0]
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
    0.0033,
    88,
    6,
    X
  );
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
          ? mix(-0.032 - 0.012 * t * t, 0.831 - 0.121 * t * t, v)
          : mix(-0.775, -1.681 + 0.144 * t ** 6, v);
    return add(
      roof(z, t * mix(s > 0 ? 0.702 : 0.692, s > 0 ? 0.953 : 0.698, v)),
      [0, 0.0025, 0]
    );
  };
  patch(glass, screen, 48, 25, [0, 1, s], 0.0026);
  if (s > 0)
    for (let i of [0, 1])
      tube(
        trim,
        (t) => screen(0.05 + 0.4 * i + 0.414 * t, 0.92 + 0.04 * t),
        0.004,
        16,
        6,
        Y
      );
  else
    for (let j = 1; j < 12; j++)
      tube(trim, (t) => screen(0.045 + 0.91 * t, j / 12), 0.0014, 36, 5, Y);
}

// The fascia is split around the ducts. Flanges turn back into the shell.
function face(s, x, y, d = 0) {
  const t = A(x / (dims(end * s)[0] * 0.967));
  return [x, y, s * (end - 0.167 * t ** 3 + d)];
}
const recess = mat('Black anodised radiator', '16171a', 0.51, 0.49);
function strip(m, fn, n = 28, k = 1, h = Z) {
  surface(m, n, k, fn, h);
}
function beam(m, s, a, b, r = 0.006) {
  tube(m, (t) => face(s, ...blend(a, b, t)), r, 18, 6, Y);
}
function duct(s, points, depth, lip, material = carbon) {
  let count = points.length;
  let middle = mul(points.reduce(add), 1 / count);
  const f = (i, u) => blend(points[i], points[(i + 1) % count], u);
  for (let i = 0; i < count; i++) {
    let n =
      Math.ceil(Math.hypot(...sub(points[i], points[(i + 1) % count])) * 42) +
      1;
    let section = (u, scale, d) => face(s, ...blend(middle, f(i, u), scale), d);
    for (let [m, a, b, c, d] of [
      [material, 1.055, 0, 1.018, lip],
      [rim, 1.018, lip, 0.99, lip + 0.003],
      [material, 0.99, lip + 0.003, 0.948, lip - 0.012],
      [trim, 0.948, lip - 0.012, 0.854, -depth],
      [black, 0.854, -depth, 0, -depth],
    ]) {
      strip(
        m,
        (u, v) => section(u, mix(a, c, v), mix(b, d, v)),
        n,
        1,
        mul(Z, s)
      );
    }
  }
}
for (let s of sides) {
  let z = s * end;
  for (let b of sides) {
    let pt = (t, v) => side(z, v, b);
    // Continuous upper bumper from headlight sill to the top of the grilles
    let base = (t) =>
      s === 1
        ? 0.451 +
          0.056 * sat((t - 0.615) / 0.385) -
          0.028 * gauss(t - 0.602, 0.045)
        : 0.608 - 0.044 * sat((t - 0.6) / 0.4);
    let outer = (t, y, d) => {
      let top = deck(z, b * t),
        v = sat((deck(z, 1)[1] - y) / (deck(z, 1)[1] - sill(z)));
      return blend(
        face(s, top[0], y, d),
        [pt(t, v)[0], y, pt(t, v)[2]],
        t ** 15
      );
    };
    strip(
      paint,
      (t, v) => {
        let p = deck(z, b * t);
        return outer(t, mix(p[1], base(t), v), 0.009 * S(PI * v) + 0.002 * v);
      },
      44,
      12,
      mul(Z, s)
    );
    // Radiator backing and side returns
    strip(
      paint,
      (u, v) =>
        outer(
          mix(0.84, 1, u),
          mix(base(mix(0.84, 1, u)) + 0.003, 0.395, v),
          -0.018
        ),
      12,
      4,
      mul(Z, s)
    );
    strip(
      black,
      (t, v) => outer(t, mix(base(t), sill(z), v), -0.111),
      36,
      4,
      mul(Z, s)
    );
    strip(
      paint,
      (u, v) =>
        outer(mix(0.933, 1, u), mix(base(mix(0.933, 1, u)), sill(z), v), 0.007),
      8,
      12,
      mul(Z, s)
    );
  }
}
// Central aperture, upper slot and paired radiator intakes.
duct(
  1,
  [
    [-0.46, 0.386],
    [-0.414, 0.453],
    [0.414, 0.453],
    [0.46, 0.386],
    [0.401, 0.359],
    [-0.401, 0.359],
  ],
  0.075,
  0.006
);
duct(
  1,
  [
    [-0.455, 0.361],
    [0.455, 0.361],
    [0.396, 0.151],
    [0.353, 0.131],
    [-0.353, 0.131],
    [-0.396, 0.151],
  ],
  0.094,
  0.019
);
for (let i = 0; i < 3; i++) {
  let y = 0.187 + i * 0.055,
    w = 0.334 + 0.019 * i;
  strip(
    trim,
    (u, v) => face(1, w * (2 * u - 1), y - 0.009 * v, -0.024 + 0.027 * v),
    28,
    2
  );
  beam(rim, 1, [-w, y - 0.009, 0.003], [w, y - 0.009, 0.003], 0.004);
}
for (let i = -21; i <= 21; i++) {
  let x = i * 0.016;
  rod(recess, face(1, x, 0.166, -0.077), face(1, x, 0.34, -0.077), 0.0014);
}
for (let s of sides) {
  const M = (points) => points.map(([x, y]) => [s * x, y]);
  let P = (x, y, d) => face(1, s * x, y, d);
  let line = (m, a, b, r) =>
    beam(m, 1, [s * a[0], ...a.slice(1)], [s * b[0], ...b.slice(1)], r);
  duct(
    1,
    M([
      [0.474, 0.354],
      [0.732, 0.412],
      [0.769, 0.381],
      [0.745, 0.179],
      [0.702, 0.151],
      [0.435, 0.13],
      [0.427, 0.16],
    ]),
    0.078,
    0.031
  );
  // Painted diagonal web and the wide upper ridge
  strip(
    paint,
    (u, v) =>
      P(
        0.384 + 0.074 * u + 0.047 * v,
        0.129 + 0.231 * u,
        0.02 + 0.017 * S(PI * v)
      ),
    12,
    5
  );
  strip(
    paint,
    (u, v) =>
      P(
        0.442 + 0.32 * u,
        0.352 + 0.065 * u + v * (0.11 - 0.004 * u),
        0.023 + 0.019 * S(PI * v)
      ),
    24,
    6
  );
  strip(
    trim,
    (u, v) =>
      P(0.46 + 0.291 * u, 0.357 + 0.065 * u - 0.014 * v, 0.039 + 0.006 * v),
    24,
    2
  );
  strip(
    paint,
    (u, v) =>
      P(
        0.74 + 0.038 * v - 0.032 * u,
        0.41 - 0.26 * u,
        0.024 + 0.012 * S(PI * v)
      ),
    20,
    5
  );
  for (let i = 0; i < 13; i++) {
    let x = 0.499 + i * 0.016;
    rod(
      recess,
      P(x, 0.178, -0.045),
      P(x, 0.315 + 0.18 * (x - 0.5), -0.045),
      0.0028
    );
  }
  for (let i = 0; i < 10; i++)
    line(
      recess,
      [0.501, 0.183 + i * 0.014, -0.044],
      [0.683, 0.187 + i * 0.014, -0.044],
      0.0018
    );
  tube(
    carbon,
    (t) => P(0.683 + 0.031 * S(PI * t), 0.17 + 0.212 * t, 0.034),
    0.018,
    22,
    8,
    X
  );
  for (let i = 0; i <= 6; i++) {
    let t = i / 6,
      o = P(0.683 + 0.031 * S(PI * t), 0.17 + 0.212 * t, 0.052);
    oval(chrome, o, [0.011, 0.011, 0.006], 1, 10, 6);
    oval(light, add(o, [0, 0, 0.005]), [0.007, 0.007, 0.004], 1, 10, 6);
  }
  line(light, [0.512, 0.127, 0.046], [0.688, 0.144, 0.046], 0.005);
  for (let i = 0; i < 9; i++)
    rod(
      trim,
      P(0.516 + i * 0.02, 0.118 + i * 0.002, 0.05),
      P(0.516 + i * 0.02, 0.135 + i * 0.002, 0.05),
      0.001
    );
  // Splitter with a raised outside fence and a stepped centre
  for (let [y, thick, d, m] of [
    [0.107, 0.023, 0.024, paint],
    [0.084, 0.018, 0.052, carbon],
    [0.066, 0.009, 0.057, rim],
  ]) {
    let lip = (u, v) =>
      P(
        0.853 * u,
        y + 0.019 * sat((u - 0.51) / 0.09) + 0.055 * u ** 18 - thick * v,
        d - 0.011 * v - 0.084 * u ** 9
      );
    strip(m, lip, 56, 2);
    strip(
      m,
      (u, v) => add(lip(u, 0), [0, 0.011 * v, -v * (0.121 + 0.28 * u ** 6)]),
      56,
      4,
      Y
    );
  }
  for (let j = 0; j < 2; j++)
    strip(
      carbon,
      (u, v) => [
        s * (0.735 + 0.126 * u),
        0.116 + 0.038 * u + j * 0.034 + 0.012 * v,
        2.018 - 0.174 * u - 0.126 * v,
      ],
      12,
      3,
      Y
    );
  // Rear diffuser with two exhaust recesses
  duct(
    -1,
    M([
      [0.663, 0.539],
      [0.77, 0.556],
      [0.755, 0.234],
      [0.706, 0.205],
      [0.651, 0.208],
    ]),
    0.072,
    0.013
  );
  strip(
    paint,
    (u, v) =>
      face(
        -1,
        s * mix(0.347 + 0.198 * v, 0.68 - 0.036 * v, u),
        0.605 - 0.398 * v,
        0.013 + 0.016 * S(PI * v) - 0.039 * gauss(u - 0.91, 0.11)
      ),
    26,
    14,
    [0, 0, -1]
  );
  strip(
    paint,
    (u, v) =>
      face(
        -1,
        s * (0.528 + 0.244 * u),
        0.213 + 0.019 * u - 0.055 * v,
        0.026 + 0.013 * S(v * PI)
      ),
    18,
    5,
    [0, 0, -1]
  );
  strip(
    paint,
    (u, v) =>
      face(
        -1,
        s * (0.385 + 0.395 * u),
        0.607 - 0.04 * u - 0.056 * v,
        0.024 * S(PI * v)
      ),
    22,
    4,
    [0, 0, -1]
  );
  for (let x of [0.123, 0.235, 0.339]) {
    let fin = (u, v) => [
      s * (x + 0.007 * v),
      0.119 + 0.18 * u,
      -2.116 + 0.029 * x - 0.016 * S(PI * u) + 0.014 * v,
    ];
    strip(trim, fin, 10, 1, [0, 0, -1]);
    strip(
      carbon,
      (u, v) => add(fin(u, 0), [0, 0.045 * v, 0.26 * v]),
      10,
      1,
      mul(X, s)
    );
  }
  let o = [s * 0.456, 0.191, -2.115];
  ring(metal, o, 0.072, 0.072, 0.006, 44);
  ring(chrome, add(o, [0, 0, -0.004]), 0.067, 0.067, 0.0028, 44);
  oval(black, add(o, [0, 0, 0.048]), [0.066, 0.066, 0.005], 1);
  strip(
    rim,
    (u, v) => add(o, [0.066 * C(u * T), 0.066 * S(u * T), 0.104 * v]),
    44,
    2,
    (p) => sub(o, p)
  );
}
duct(
  -1,
  [
    [-0.467, 0.36],
    [-0.37, 0.581],
    [-0.339, 0.598],
    [0.339, 0.598],
    [0.37, 0.581],
    [0.467, 0.36],
  ],
  0.065,
  0.016,
  paint
);
strip(
  paint,
  (u, v) =>
    face(-1, (u * 2 - 1) * (0.36 - 0.068 * v), 0.374 + 0.195 * v, -0.052),
  28,
  3,
  [0, 0, -1]
);
strip(
  paint,
  (u, v) =>
    face(
      -1,
      (u * 2 - 1) * (0.552 - 0.066 * v),
      0.314 + 0.048 * v,
      0.024 + 0.009 * S(PI * v)
    ),
  40,
  4,
  [0, 0, -1]
);
strip(
  carbon,
  (u, v) => face(-1, (u * 2 - 1) * 0.551, 0.123 + 0.19 * v, -0.024 + 0.038 * v),
  44,
  6,
  [0, 0, -1]
);
oval(trim, [0, 0.236, -2.11], [0.072, 0.072, 0.012], 0.27);
oval(tail, [0, 0.238, -2.124], [0.052, 0.052, 0.006], 0.27);
for (let j = 0; j < 5; j++)
  for (let i = 0; i < 5; i++)
    oval(
      red,
      [0.019 * (i - 2), 0.238 + 0.019 * (j - 2), -2.13],
      [0.006, 0.006, 0.003],
      1,
      6,
      3
    );
// Flush reflector housings and boomerang light guides
for (let s of sides) {
  let top = (z, x, d) =>
    add(deck(z, (s * x) / (0.967 * dims(z)[0])), [0, d, 0]);
  let bonnet = (u, v, d = 0.004) =>
    top(mix(0.86, 2.079, u), v * (0.69 - 0.207 * u ** 1.69), d);
  strip(hood, bonnet, 60, 32, Y);
  tube(black, (t) => bonnet(t, 1, 0.005), 0.004, 55, 6, X);
  tube(black, (t) => bonnet(1, t, 0.005), 0.004, 30, 6, Z);
  for (let [x, w, z, n] of [
    [0.512, 0.19, 1.046, 3],
    [0.304, 0.063, 1.015, 1],
  ]) {
    let vent = (u, v, d) =>
      top(z + 0.387 * u, x - 0.081 * u + (v - 0.5) * w * (1 - 0.19 * u), d);
    strip(black, (u, v) => vent(u, v, 0.006), 16, 10, Y);
    for (let i of [0, 1]) tube(rim, (t) => vent(t, i, 0.01), 0.005, 14, 5, X);
    for (let i = 0; i < n; i++) {
      let fn = (u, v) =>
        vent(
          (i + 0.07 + 0.81 * u) / n,
          v,
          0.008 + 0.012 * u * S(PI * v) ** 0.36
        );
      strip(hood, fn, 6, 16, Y);
      tube(trim, (t) => fn(1, t), 0.004, 15, 5, Z);
    }
  }
  let pin = (u, v) => top(1.86 + 0.048 * u, 0.443 + 0.023 * v, 0.005);
  strip(rim, (u, v) => pin(2 * u - 1, 2 * v - 1), 8, 5, Y);
  tube(metal, (t) => pin(C(T * t), S(T * t)), 0.003, 22, 6, Y);
  tube(chrome, (t) => pin(0.3 * C(T * t), 0.55 * S(T * t)), 0.0025, 16, 6, Y);
  let outline = [
    [2.09, 0.5],
    [1.958, 0.569],
    [1.692, 0.675],
    [1.604, 0.716],
    [1.718, 0.746],
    [1.827, 0.737],
    [1.856, 0.789],
    [1.915, 0.81],
    [1.982, 0.76],
    [2.043, 0.651],
    [2.09, 0.5],
  ];
  let point = (t, d) => top(...curve(outline, t), d);
  strip(
    trim,
    (u, v) => top(...blend([1.888, 0.686], curve(outline, u), v), 0.007),
    64,
    12,
    Y
  );
  tube(chrome, (t) => point(t, 0.011), 0.005, 64, 7, Y);
  tube(light, (t) => point(0.931 + 0.069 * t, 0.014), 0.004, 10, 6, Y);
  tube(chrome, (t) => point(0.004 + 0.27 * t, 0.014), 0.008, 24, 7, Y);
  tube(amber, (t) => point(0.33 + 0.315 * t, 0.013), 0.008, 22, 7, Y);
  for (let k = 0; k < 8; k++)
    tube(
      metal,
      (t) => top(1.704 + 0.017 * k, 0.707 + 0.023 * t, 0.011),
      0.002,
      4,
      5,
      Z
    );
  // Projector lens, bezel and internal aperture share the wing curvature
  for (let [z, x, r] of [
    [1.933, 0.66, 0.062],
    [1.76, 0.7, 0.027],
  ]) {
    let p = (a, b, d) => top(z + 0.11 * r * b * C(a) * 10, x + r * b * S(a), d);
    for (let [m, r1, r2, d, e] of [
      [metal, 1, 0.88, 0.008, 0.013],
      [chrome, 0.88, 0.804, 0.013, 0.014],
      [black, 0.804, 0.68, 0.014, 0.011],
      [lens, 0.68, 0.49, 0.011, 0.015],
      [rim, 0.49, 0, 0.015, 0.019],
    ]) {
      strip(m, (u, v) => p(u * T, mix(r1, r2, v), mix(d, e, v)), 36, 3, Y);
    }
    tube(chrome, (t) => p(T * t, 0.69, 0.015), 0.0028, 32, 5, Y);
    tube(lens, (t) => p(PI * t, 0.395, 0.017), 0.003, 18, 6, Y);
  }

  // Rear lamps continue from the vertical hatch around each quarter panel
  let lamp = (u, v, d = 0.014) => {
    let x = mix(0.412, 0.759, u),
      y = mix(
        0.69 + 0.013 * u,
        0.696 + 0.118 * S(PI * u) ** 1.17 + 0.022 * u,
        v
      );
    return face(-1, s * x, y, d);
  };
  strip(tail, lamp, 32, 12, [0, 0, -1]);
  tube(carbon, (t) => lamp(t, 0, 0.016), 0.006, 28, 6, Z);
  tube(stop, (t) => lamp(t, 0.19, 0.021), 0.009, 30, 6, Y);
  for (let i = 0; i < 9; i++)
    tube(
      red,
      (t) => lamp(0.11 + i * 0.09, 0.23 + 0.68 * t, 0.019),
      0.0025,
      7,
      5,
      X
    );
  strip(
    chrome,
    (u, v) =>
      lamp(
        0.099 + 0.275 * v + 0.31 * u * (1 - 0.87 * v),
        0.3 + 0.64 * v,
        0.021
      ),
    18,
    8,
    [0, 0, -1]
  );
  for (let i = 0; i < 4; i++)
    oval(
      lens,
      lamp(0.296 + i * 0.031, 0.39 + 0.135 * i, 0.024),
      [0.011, 0.008, 0.004],
      0.5,
      8,
      4
    );
  let wrap = (u, v, d = 0.006) =>
    top(
      -end + 0.459 * u,
      mix(0.496 + 0.338 * u - 0.047 * u * u, 0.726 + 0.066 * u, v),
      d
    );
  strip(tail, wrap, 38, 12, Y);
  strip(
    tail,
    (u, v) => blend(lamp(0.24 + 0.66 * u, 1), wrap(0, u), v),
    38,
    5,
    [0, 1, -1]
  );
  tube(stop, (t) => wrap(t, 0.715, 0.008), 0.004, 34, 6, X);
  tube(red, (t) => wrap(t, 0.89, 0.008), 0.003, 34, 6, X);
  tube(black, (t) => wrap(t, 0, 0.014), 0.004, 34, 6, X);
  tube(
    trim,
    (t) => face(-1, 0.47 * s * t, 0.759 + 0.002 * t, 0.004),
    0.004,
    23,
    6,
    Y
  );
  // Ducktail and integrated mounts
  strip(
    paint,
    (u, v) => [
      s * (0.437 + 0.121 * u),
      0.878 + 0.126 * v + 0.009 * u,
      -1.871 - 0.103 * v + 0.055 * u,
    ],
    8,
    5,
    mul(X, s)
  );
}
strip(
  carbon,
  (u, v) => {
    let a = u * 2 - 1;
    return [
      0.625 * a,
      1.003 - 0.023 * a * a + 0.016 * S(v * T) - 0.018 * C(v * T),
      -1.917 + 0.114 * a * a + 0.104 * C(v * T),
    ];
  },
  56,
  22,
  (p, u, v) => [0, S(v * T), C(v * T)]
);
tube(stop, (t) => [(t - 0.5) * 0.436, 0.99, -2.006], 0.007, 26, 7, Y);
ring(rim, [0, 0.526, 2.098], 0.052, 0.042, 0.005);
oval(trim, [0, 0.526, 2.101], [0.062, 0.013, 0.008], 0.36);
tube(
  metal,
  [
    [-0.045, 0.535, 2.108],
    [0.045, 0.535, 2.108],
  ],
  0.0015,
  4,
  6
);

// Decorative plate backing and diffuser channels
for (let s of sides) {
  let P = (x, y, d) => face(-1, s * x, y, d);
  strip(
    trim,
    (u, v) =>
      P(0.702 + 0.013 * v, 0.217 + 0.328 * u, 0.019 + 0.009 * S(PI * v)),
    12,
    4,
    [0, 0, -1]
  );
  strip(
    carbon,
    (u, v) => P(0.392 + 0.166 * u, 0.315 - 0.131 * u ** 4 - 0.017 * v, 0.035),
    18,
    2,
    [0, 0, -1]
  );
  strip(
    rim,
    (u, v) => P(0.541 + 0.229 * u, 0.175 + 0.03 * u - 0.012 * v, 0.029),
    16,
    2,
    [0, 0, -1]
  );
  strip(
    rim,
    (u, v) => P(0.344 + 0.095 * u + 0.014 * v, 0.561 - 0.183 * u, -0.011),
    10,
    2,
    [0, 0, -1]
  );
  for (let i = 0; i < 5; i++)
    tube(
      trim,
      (t) => P(0.346 + 0.08 * t + 0.008 * i, 0.561 - 0.179 * t, -0.031),
      0.0025,
      10,
      5,
      X
    );
  // Wheelhouse closing sheets and bumper return at the splitter
  for (let f of sides) {
    let z = f * 1.275;
    strip(
      black,
      (u, v) => [s * 0.627, 0.128 + 0.277 * v, z + 0.39 * (2 * u - 1)],
      6,
      1,
      mul(X, s)
    );
  }
  strip(
    paint,
    (u, v) => [
      s * (0.829 + 0.034 * S(PI * u) - 0.062 * u),
      0.106 + 0.048 * v + 0.028 * u,
      1.668 + 0.278 * u,
    ],
    20,
    3,
    mul(X, s)
  );
  strip(
    carbon,
    (u, v) => [
      s * (0.871 + 0.017 * v - 0.063 * u),
      0.095 + 0.019 * u,
      1.664 + 0.277 * u,
    ],
    15,
    3,
    Y
  );
  // Outer edge of the headlamp and side marker
  let g = (z, x, d) => add(deck(z, (s * x) / (0.967 * dims(z)[0])), [0, d, 0]);
  tube(
    chrome,
    (t) => g(2.07 - 0.14 * t, 0.533 + 0.204 * t, 0.011),
    0.003,
    20,
    6,
    Y
  );
  tube(
    light,
    (t) => g(2.06 - 0.078 * t, 0.556 + 0.123 * t, 0.013),
    0.003,
    20,
    6,
    Y
  );
  // Tapered seams into the A pillar and rear hatch
  tube(
    black,
    (t) => add(deck(0.863 - 0.074 * t, s * (0.785 + 0.21 * t)), [0, 0.004, 0]),
    0.003,
    16,
    6,
    Z
  );
  tube(
    black,
    (t) => add(roof(-0.748, s * 0.715 * t), [0, 0.004, 0]),
    0.0028,
    22,
    6,
    Z
  );
}
oval(trim, [0, 0.526, 2.086], [0.057, 0.042, 0.016], 0.7);
oval(carbon, [0, 0.996, -1.98], [0.249, 0.02, 0.027], 0.35);

// Filler cap and recessed pull handles
for (let s of sides) {
  let pt = (z, h, d) => {
    let y = deck(z, 1)[1];
    return add(side(z, (y - h) / (y - arch(z)), s), [s * d, 0, 0]);
  };
  if (s === 1) {
    let cap = (t) =>
      pt(
        -1.61 + 0.106 * C(t * T) + 0.033 * S(t * T),
        0.826 + 0.058 * S(t * T),
        0.003
      );
    tube(black, cap, 0.003, 48, 6, X);
  }
  strip(
    metal,
    (u, v) =>
      pt(
        -0.691 + 0.115 * u + 0.052 * (1 - v),
        0.729 + 0.157 * v + 0.028 * (1 - u),
        0.014
      ),
    8,
    12,
    mul(X, s)
  );
  strip(
    chrome,
    (u, v) =>
      pt(
        -0.671 + 0.041 * u + 0.047 * (1 - v),
        0.751 + 0.125 * v,
        0.025 + 0.007 * S(PI * u)
      ),
    7,
    8,
    mul(X, s)
  );
  tube(
    trim,
    (t) => pt(-0.682 + 0.045 * t, 0.884 - 0.147 * t, 0.022),
    0.004,
    10,
    5,
    X
  );
  // Sill blade and swept rear corner
  strip(
    paint,
    (u, v) => [
      s * (0.842 + 0.044 * v + 0.023 * u ** 7),
      0.206 - 0.062 * v + 0.067 * u ** 8,
      0.884 - 1.771 * u,
    ],
    32,
    4,
    mul(X, s)
  );
  strip(
    carbon,
    (u, v) => [
      s * (0.869 + 0.044 * v),
      0.134 + 0.018 * v + 0.025 * u ** 6,
      0.887 - u * 1.78,
    ],
    32,
    3,
    Y
  );
  strip(
    carbon,
    (u, v) => [
      s * (0.871 - 0.082 * u + 0.018 * v),
      0.099 + 0.039 * u + 0.021 * v,
      1.66 + 0.306 * u,
    ],
    14,
    3,
    mul(X, s)
  );
  strip(
    paint,
    (u, v) => [
      s * (0.871 - 0.075 * u + 0.006 * v),
      0.151 + 0.032 * u + 0.023 * v,
      -1.661 - 0.311 * u,
    ],
    12,
    3,
    mul(X, s)
  );
  // Mirror housing and stem
  oval(trim, [s * 0.792, 0.966, 0.433], [0.094, 0.029, 0.052], 0.46, 18, 8);
  tube(
    trim,
    [
      [s * 0.708, 0.96, 0.44],
      [s * 0.821, 0.978, 0.438],
      [s * 0.941, 1.01, 0.429],
    ],
    0.023,
    13,
    9,
    Y
  );
  oval(
    carbon,
    [s * 0.923, 1.025, 0.439],
    [0.102, 0.067, 0.098],
    0.74,
    28,
    12,
    -0.17
  );
  oval(
    lens,
    [s * 0.924, 1.016, 0.356],
    [0.085, 0.052, 0.009],
    0.63,
    20,
    10,
    -0.17
  );
  tube(
    rim,
    (t) => [
      s * (0.827 + 0.189 * t),
      1.015 + 0.01 * t,
      0.475 + 0.049 * S(PI * t),
    ],
    0.004,
    18,
    6,
    Y
  );
}
// Sculta machined rotor, local Z mapped to the axle
execFileSync(process.execPath, [
  '../../../node_modules/sculta-3d/bin/sculta.mjs',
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
    let o = [s * 0.79, 0.362096, f * 1.275];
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
      let a = (T * i) / 8 + 0.17;
      surface(
        rim,
        10,
        7,
        (u, v) => {
          let r = 0.041 + 0.196 * v,
            w = 0.028 - 0.008 * S(v * PI) + 0.008 * gauss(v - 0.17, 0.13),
            b = a + 0.023 * S(v * PI) + (w * pow(C(u * T), 0.48)) / r;
          return [
            s *
              (0.071 +
                0.044 * sat((v - 0.09) / 0.79) ** 0.57 +
                0.011 * pow(S(u * T), 0.39)),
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
            0.049 * C((i * T) / 5 + 0.23),
            0.049 * S((i * T) / 5 + 0.23),
          ],
          [0.011, 0.009, 0.009],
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
// Match the front overhang and liftback in side elevation. All trim follows
// the same profile. The axle centres and wheel openings remain fixed.
function ease(lo, hi, x) {
  const t = sat((x - lo) / (hi - lo));
  return t * t * (3 - 2 * t);
}
function profile(y, z) {
  const rear = ease(0.55, 1.96, -z);
  const upper = ease(0.32, 0.92, y);
  const archMask = ease(0.72, 1.06, y);
  const clear = ease(1.61, 1.92, -z);
  const drop =
    rear * (0.086 * mix(archMask, upper, clear) + 0.016 * ease(0.76, 1.11, y));
  const nose = ease(1.65, 2.1, z);
  const tail = ease(1.66, 2.1, -z);
  const frontSweep =
    0.044 * ease(0.415, 0.694, y) - 0.014 * ease(0.19, 0.438, y);
  const backSweep = 0.116 * ease(0.59, 0.955, y) - 0.018 * ease(0.21, 0.57, y);
  return [y - drop, z - nose * frontSweep + tail * backSweep];
}
for (const [id, map] of parts) {
  if (id !== body && !nodes[id].name.endsWith('lights')) continue;
  for (const { p, norm } of map.values()) {
    for (let i = 0; i < p.length; i++) {
      const [x, y, z] = p[i],
        [nx, ny, nz] = norm[i];
      const d = 0.00001;
      const [h, l] = profile(y, z);
      const [a, c] = mul(sub(profile(y + d, z), profile(y - d, z)), 0.5 / d);
      const [b, e] = mul(sub(profile(y, z + d), profile(y, z - d)), 0.5 / d);
      const det = a * e - b * c;
      if (det <= 0) throw Error('Profile folds back on itself');
      p[i] = [x, h, l];
      norm[i] = unit([nx * det, e * ny - c * nz, a * nz - b * ny]);
    }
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
for (let [id, map] of parts)
  if (
    nodes[id].name.startsWith('wheel_') ||
    nodes[id].name.startsWith('steer_')
  ) {
    for (let { p } of map.values())
      for (let v of p) {
        v[1] *= 1.06;
        v[2] *= 1.06;
      }
  }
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
    meta.min = data[0].map(() => Infinity);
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
      type: index ? 'SCALAR' : data[0].length === 2 ? 'VEC2' : 'VEC3',
      componentType: index ? 5125 : 5126,
      count: data.length,
      ...meta,
    }) - 1
  );
}
// Periodic, embedded material maps. Each tile covers a known area in metres.
import { deflateSync, crc32 } from 'node:zlib';
const images = [],
  textures = [],
  uvs = new Map();
function tile(material, period, pixel) {
  let N = 256,
    base = Buffer.alloc(N * (N * 3 + 1)),
    mr = Buffer.alloc(base.length);
  let seed = 38127;
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      let index = (N * 3 + 1) * y + x * 3 + 1;
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      let [l, r] = pixel(x, y, seed / 4294967296 - 0.5);
      for (let i = 0; i < 3; i++) {
        base[index + i] = min(255, max(0, l));
        mr[index + i] = i === 1 ? r : 255;
      }
    }

  function png(buf, label) {
    const num = (x) => {
      let b = Buffer.alloc(4);
      b.writeUInt32BE(x);
      return b;
    };
    const chunk = (s, data) => {
      let b = Buffer.concat([Buffer.from(s), data]);
      return Buffer.concat([num(data.length), b, num(crc32(b))]);
    };
    let bytes = Buffer.concat([
      Buffer.from('89504e470d0a1a0a', 'hex'),
      chunk(
        'IHDR',
        Buffer.concat([num(N), num(N), Buffer.from([8, 2, 0, 0, 0])])
      ),
      chunk('IDAT', deflateSync(buf)),
      chunk('IEND', Buffer.alloc(0)),
    ]);
    let bufferView =
      bufferViews.push({
        buffer: 0,
        byteOffset: size,
        byteLength: bytes.length,
      }) - 1;
    let pad = (4 - (bytes.length % 4)) % 4;
    chunks.push(bytes, Buffer.alloc(pad));
    size += bytes.length + pad;
    let source =
      images.push({
        name: mats[material].name + ' ' + label,
        mimeType: 'image/png',
        bufferView,
      }) - 1;
    return { index: textures.push({ source }) - 1 };
  }
  let m = mats[material].pbrMetallicRoughness;
  m.baseColorTexture = png(base, 'albedo');
  m.metallicRoughnessTexture = png(mr, 'roughness');
  m.roughnessFactor *= 1.24;
  uvs.set(material, ([x, y, z]) =>
    material === hood
      ? [x / period, z / period]
      : [(y + 0.54 * x) / period, (z + 0.27 * x) / period]
  );
}
tile(hood, 0.072, (x, y, n) => {
  let a = (x + y + 256) / 2,
    b = (x - y + 256) / 2;
  let warp = (Math.floor(a / 8) - Math.floor(b / 8) + 256) % 4 < 2;
  let f = warp ? a : b,
    g = warp ? b : a;
  let sheen = S((PI * (f % 8)) / 8) ** 0.55;
  return [
    107 +
      sheen * (warp ? 117 : 71) +
      17 * C((f * T) / 2) +
      11 * n +
      11 * S((g * T) / 16),
    214 - 44 * sheen + 21 * n,
  ];
});
tile(rub, 0.116, (x, y, n) => [
  204 + 49 * n + 7 * S((T * x) / 4),
  206 + 46 * n,
]);
tile(metal, 0.145, (x, y, n) => {
  let r = Math.hypot(x - 128, y - 128);
  return [
    205 + 31 * n + 18 * S(T * r * 0.38),
    190 + 41 * n + 22 * C(T * r * 0.38),
  ];
});
tile(rim, 0.091, (x, y, n) => [
  225 + 39 * n + 8 * S((T * y) / 4),
  201 + 45 * n,
]);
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
    if (uvs.has(material))
      attributes.TEXCOORD_0 = pack(p.map(uvs.get(material)));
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
  images,
  textures,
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
