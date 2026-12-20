// Run from the repository root with node assets/vehicles/mx5/model.mjs
import { generate, tiles } from './textures.mjs';
import { bake } from './cavities.mjs';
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
const paint = mat('body_paint', '78142a', 0.66, 0.225),
  rub = mat('Sport rubber', '242328', 0.02, 0.72),
  black = mat('Intake shadow', '08090d', 0, 0.86),
  trim = mat('Graphite satin', '25262b', 0.42, 0.34),
  carbon = mat('Carbon splitter', '18191d', 0.46, 0.27),
  rim = mat('Forged gunmetal', '29292c', 0.85, 0.23),
  metal = mat('Brushed alloy', '797979', 0.86, 0.34),
  chrome = mat('Polished chrome', 'e6e9eb', 0.92, 0.14),
  leather = mat('Anthracite hide', '303035', 0, 0.56),
  red = mat('Caliper enamel', 'd11520', 0.4, 0.27),
  glass = mat('Laminated windshield', '7795a2', 0.1, 0.12, undefined, 0.31),
  light = mat('headlights', 'd8f6ff', 0.3, 0.14, [0.54, 0.72, 0.92]),
  tail = mat('taillights', 'a30615', 0.3, 0.17, [0.34, 0.002, 0.006]),
  stop = mat('brake_lights', 'fc1127', 0.18, 0.18, [0.76, 0.006, 0.008]),
  lens = mat('Projector crystal', '44515d', 0.67, 0.09),
  amber = mat('Indicator', 'ff7921', 0.25, 0.25);
const tread = mat('Directional tread', '242328', 0.02, 0.72),
  wall = mat('Ribbed sidewall', '242328', 0.02, 0.72),
  steel = mat('Machined rotor', '797979', 0.86, 0.34);
const textured = new Map([
  [paint, 'paint'],
  [carbon, 'carbon'],
  [leather, 'leather'],
  [tread, 'tread'],
  [wall, 'wall'],
  [steel, 'steel'],
]);
function tangent(N, U, V) {
  let t = sub(U, mul(N, dot(U, N)));
  if (Math.hypot(...t) < 1e-10) t = cross(N, A(N[1]) < 0.9 ? Y : X);
  t = unit(t);
  return [...t, dot(cross(N, t), V) < 0 ? -1 : 1];
}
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
  if (!set.has(m)) set.set(m, { p: [], norm: [], idx: [], uv: [], tan: [] });
  let { p, norm, idx } = set.get(m),
    base = p.length;
  const key = textured.get(m),
    mesh = set.get(m);
  // Preserve physical texel density independently on each parametric patch.
  function length(axis) {
    let total = 0;
    for (let row of [0.25, 0.5, 0.75]) {
      let point = (t) => (axis ? fn(row, t) : fn(t, row));
      for (let i = 1; i <= 16; i++)
        total += Math.hypot(...sub(point(i / 16), point((i - 1) / 16)));
    }
    return total / 3 / tiles[key][1];
  }
  let su = key ? length(0) : 1,
    sv = key ? length(1) : 1;
  if (wrap) su = max(1, Math.round(su));
  if (loop) sv = max(1, Math.round(sv));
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
      if (key) {
        let U = diff(d, 0),
          V = diff(0, d),
          coord = [u * su, v * sv];
        if (m === tread || m === wall) {
          let radius = Math.hypot(pt[1], pt[2]),
            dir = nodes[current].name.endsWith('r') ? 1 : -1;
          coord =
            m === tread
              ? [14 * u, 0.5 - (dir * pt[0]) / 0.25]
              : [16 * u, (radius - 0.244) / 0.091];
          let flip = m === tread ? -dir * V[0] : pt[1] * V[1] + pt[2] * V[2];
          if (flip < 0) V = mul(V, -1);
        }
        mesh.uv.push(coord);
        mesh.tan.push(tangent(N, U, V));
      }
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
const axle = (z) => (z > 0 ? 1.155 : -1.155);
const dist = (z) => A(z - axle(z)),
  end = 1.95;
function dims(z) {
  const f = gauss(z - 1.18, 0.49),
    b = gauss(z + 1.23, 0.52),
    nose = sat((z - 1.4) / 0.55),
    rear = sat((-z - 1.48) / 0.47);
  return [
    0.795 + 0.082 * f + 0.099 * b - 0.038 * nose ** 2 - 0.026 * rear ** 2,
    0.822 - 0.038 * z - 0.153 * nose ** 2 - 0.052 * rear ** 2,
    0.81 +
      0.061 * f +
      0.079 * b -
      0.019 * z -
      0.191 * nose ** 2 -
      0.071 * rear ** 2,
  ];
}
function deck(z, t) {
  const [w, h, l] = dims(z),
    a = A(t);
  return [
    w * t * 0.96,
    mix(h, l, a * a * (3 - 2 * a)) +
      0.023 * gauss(a - 0.845, 0.13) +
      0.022 *
        gauss(a - 0.69 + 0.13 * sat(z - 1), 0.072) *
        gauss(z - 1.18, 0.54) -
      0.031 * a ** 10 -
      0.031 * gauss(a - 0.55, 0.19) * gauss(z - 1.11, 0.63) -
      0.068 * gauss(a - 0.924, 0.35) * gauss(z - 1.637, 0.194) -
      0.038 * gauss(a - 0.589, 0.3) * gauss(z - 1.834, 0.139),
    z - sign(z) * 0.225 * a ** 3 * sat((A(z) - 1.51) / 0.44) ** 1.32,
  ];
}
const sill = (z) =>
  0.137 + 0.063 * sat((-z - 1.48) / 0.47) + 0.014 * sat((z - 1.5) / 0.45);
const arch = (z) => {
  let d = dist(z);
  return d > 0.38201
    ? sill(z)
    : 0.329 +
        0.38 * Q(max(0, 1 - (d / 0.382) ** 2)) -
        (0.329 - sill(z)) * sat((d - 0.371) / 0.011) ** 2;
};
function side(z, v, s) {
  let [w] = dims(z),
    [x, y, q] = deck(z, 1),
    h = mix(y, arch(z), v);
  let flare = gauss(dist(z), 0.43);
  return [
    s *
      (x +
        (w - x) * sat(v * 5) * (2 - sat(v * 5)) +
        0.012 * S(PI * v) +
        (1 - flare) *
          gauss(z, 0.855) *
          (0.015 * gauss(v - 0.21, 0.052) -
            0.033 * gauss(v - 0.612 - 0.09 * z, 0.224) +
            0.014 * gauss(v - 0.82 + 0.036 * z, 0.062)) -
        (0.055 - 0.049 * flare) * v ** 2 -
        0.012 * gauss(v - 0.67, 0.22) * (1 - flare)),
    h,
    q,
  ];
}
const rimZ = [-1.95, -1.537, -0.773, -0.6, 0.36, 0.773, 1.537, 1.95];
for (let i = 0; i < rimZ.length - 1; i++) {
  let a = rimZ[i],
    b = rimZ[i + 1],
    n = [18, 56, 10, 26, 15, 56, 18][i];
  const z = (u) => mix(a, b, i === 1 || i === 5 ? 0.5 - 0.5 * C(PI * u) : u);
  for (let s of sides) {
    // Open cockpit bounded by front cowl and rear tonneau
    let opening = (u) => 0.834 - 0.127 * sat((-z(u) - 0.573) / 0.2) ** 2;
    let inside = i >= 2 && i <= 3;
    surface(
      paint,
      n,
      18,
      (u, v) => deck(z(u), s * mix(inside ? opening(u) : 0, 1, v)),
      Y
    );
    surface(paint, n, 26, (u, v) => side(z(u), v, s), mul(X, s));
    if (inside) {
      let f = (u) => deck(z(u), s * opening(u));
      tube(trim, f, 0.016, n, 8, X);
      surface(
        leather,
        n,
        4,
        (u, v) => blend(f(u), [s * 0.49, 0.29, z(u)], v),
        mul(X, -s)
      );
    }
  }
}

// Fascias. All appliques follow the curvature of the bumper.
function face(s, x, y, d = 0) {
  let w = dims(end * s)[0] * 0.96,
    t = A(x / w),
    h = deck(end * s, min(1, t))[1],
    v = sat((h - y) / (h - sill(end * s)));
  return [
    x,
    y,
    s *
      (end -
        0.225 * t ** 3 +
        0.022 * S(v * PI) -
        0.042 * v ** 5 +
        (s > 0
          ? (0.021 * gauss(y - 0.496, 0.056) -
              0.031 * gauss(y - 0.309, 0.093) +
              0.033 * gauss(y - 0.196, 0.041)) *
            gauss(t - 0.79, 0.3)
          : 0.039 * gauss(y - 0.534, 0.074) -
            0.024 * gauss(y - 0.428, 0.083) +
            0.024 * gauss(y - 0.797, 0.037)) *
          (1 - gauss(v, 0.112)) +
        d),
  ];
}

function fascia(s, t, v) {
  let z = end * s,
    [x, y] = deck(z, t),
    p = side(z, v, 1),
    pt = face(s, x, mix(y, sill(z), v));
  pt[0] += (p[0] - deck(z, 1)[0]) * t ** 5;
  if (s > 0) pt[2] = face(1, pt[0], pt[1])[2];
  pt[2] = mix(pt[2], p[2], sat((A(t) - 0.77) / 0.23) ** 2);
  return pt;
}
surface(paint, 80, 32, (u, v) => fascia(-1, 2 * u - 1, v), mul(Z, -1));
tube(
  carbon,
  (t) => face(-1, 0.777 * (2 * t - 1), 0.18, 0.032),
  0.014,
  54,
  8,
  Y
);
// Each duct replaces a section of the bumper skin. The return walls
// connect the rolled painted edge to a smaller, recessed opening.
const split = 0.695;
function duct(s, outer, inner, origin, depth) {
  for (let j = 0; j < inner.length; j++) {
    const edge = (t) => curve(inner[j], t);
    const rimAt = (t, k) => {
      const [x, y] = blend(edge(t), origin, k);
      const z = face(1, ...edge(t))[2];
      return [s * x, y, z - 0.002 - (depth * k) / 0.105];
    };
    const boundary = (t) =>
      fascia(
        1,
        s * mix(outer[j][0], outer[j][2], t),
        mix(outer[j][1], outer[j][3], t)
      );
    const n = j % 2 === 0 ? 24 : 16;
    surface(
      paint,
      n,
      10,
      (u, v) => {
        const p = blend(rimAt(u, 0), boundary(u), v);
        const q = boundary(u);
        p[2] =
          face(1, p[0], p[1])[2] +
          v ** 3 * (q[2] - face(1, q[0], q[1])[2]) -
          0.002 * (1 - v) ** 3;
        return p;
      },
      Z
    );
    surface(
      black,
      n,
      4,
      (u, v) => rimAt(u, 0.105 * v),
      (p) => [s * origin[0] - p[0], origin[1] - p[1], 0.032]
    );
    surface(
      black,
      n,
      5,
      (u, v) => blend(rimAt(u, 0.105), [s * origin[0], origin[1], 1.763], v),
      Z
    );
    tube(paint, (t) => rimAt(t, 0), 0.005, n, 7, Z);
  }
}
for (let s of sides) {
  duct(
    s,
    [
      [0, 0, split, 0],
      [split, 0, split, 1],
      [split, 1, 0, 1],
    ],
    [
      [
        [0, 0.493],
        [0.18, 0.491],
        [0.35, 0.482],
        [0.457, 0.467],
        [0.489, 0.445],
      ],
      [
        [0.489, 0.445],
        [0.481, 0.393],
        [0.447, 0.307],
        [0.401, 0.238],
        [0.353, 0.209],
      ],
      [
        [0.353, 0.209],
        [0.26, 0.196],
        [0.13, 0.19],
        [0, 0.189],
      ],
    ],
    [0, 0.34],
    0.113
  );
  duct(
    s,
    [
      [split, 0, 1, 0],
      [1, 0, 1, 1],
      [1, 1, split, 1],
      [split, 1, split, 0],
    ],
    [
      [
        [0.565, 0.399],
        [0.602, 0.389],
        [0.651, 0.348],
        [0.687, 0.297],
      ],
      [
        [0.687, 0.297],
        [0.703, 0.258],
        [0.704, 0.236],
        [0.697, 0.227],
      ],
      [
        [0.697, 0.227],
        [0.654, 0.238],
        [0.615, 0.26],
        [0.596, 0.293],
      ],
      [
        [0.596, 0.293],
        [0.585, 0.343],
        [0.557, 0.385],
        [0.565, 0.399],
      ],
    ],
    [0.631, 0.315],
    0.063
  );
  for (let i = 0; i < 3; i++) {
    const y = 0.271 + i * 0.031,
      x = 0.654 - i * 0.021;
    surface(
      carbon,
      8,
      2,
      (u, v) =>
        face(
          1,
          s * (x + 0.066 * (u - 0.5)),
          y + 0.009 * u + 0.011 * v,
          -0.029 - 0.017 * v
        ),
      Y
    );
  }
  // Corner winglets and the rising leading edge of each sill
  surface(
    carbon,
    18,
    4,
    (u, v) => [
      s * (0.776 + 0.046 * u + 0.004 * v),
      0.116 + (0.014 + 0.077 * u ** 3) * v,
      1.747 - 0.181 * u,
    ],
    mul(X, s)
  );
}

// Wrap lower front skirt back into the outer bumper corners
const lip = (t) => [0.812 * t, 0.117 + 0.006 * t ** 4, 2.004 - 0.282 * t ** 4];
surface(
  paint,
  72,
  5,
  (u, v) => {
    const t = 2 * u - 1,
      p = blend(fascia(1, t, 1), lip(t), 0.953 * v);
    p[1] += 0.023 * S(PI * v) * gauss(A(t) - 0.72, 0.16);
    return p;
  },
  [0, -1, 1]
);
surface(
  carbon,
  72,
  6,
  (u, v) => blend(lip(2 * u - 1), [0.833 * (2 * u - 1), 0.124, 1.558], v),
  Y
);
surface(
  carbon,
  72,
  3,
  (u, v) => add(lip(2 * u - 1), [0, -0.021 * v, -0.005 * v]),
  Z
);
tube(rim, (t) => lip(2 * t - 1), 0.003, 72, 6, Y);

for (let s of sides) {
  surface(
    paint,
    32,
    8,
    (u, v) => {
      const t = 0.522 + 0.449 * u;
      const p = blend(
        fascia(1, s * t, 0.968 - 0.249 * S(PI * u)),
        fascia(1, s * t, 1),
        v
      );
      p[2] += S(PI * u) * (0.03 * S(PI * v) + 0.009);
      return p;
    },
    Z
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
// Three aero blades, radiator fins, a dark crossbar and recessed grille.
function blade(m, y, w, d, h) {
  surface(
    m,
    42,
    6,
    (u, v) => {
      let t = 2 * u - 1;
      return [
        w * t,
        y + h * pow(S(T * v), 0.35),
        d - 0.047 * t * t + 0.012 * pow(C(T * v), 0.35),
      ];
    },
    (p, u, v) => [0, S(T * v), C(T * v)],
    false,
    true
  );
}
blade(trim, 0.437, 0.464, 1.912, 0.029);
for (let i = 0; i < 3; i++)
  blade(trim, 0.245 + 0.059 * i, 0.375 + 0.034 * i, 1.891, 0.0055);
for (let i = -14; i <= 14; i++) {
  const x = 0.028 * i;
  rod(
    trim,
    [x, 0.224 + 0.059 * (x / 0.41) ** 8, 1.86 - 0.061 * (x / 0.41) ** 2],
    [x, 0.424, 1.858 - 0.061 * (x / 0.41) ** 2],
    0.002
  );
}
for (let i = 0; i < 12; i++)
  blade(black, 0.222 + 0.016 * i, 0.336 + 0.009 * i, 1.852, 0.002);
panel(
  carbon,
  -1,
  [
    [-0.59, 0.188],
    [-0.46, 0.356],
    [0, 0.374],
    [0.46, 0.356],
    [0.59, 0.188],
    [0, 0.142],
  ],
  0.014,
  0.01,
  rim
);
for (let x of [-0.26, -0.135, 0, 0.135, 0.26])
  oval(trim, [x, 0.221, -1.945], [0.008, 0.086, 0.055], 0.31, 10, 6, 0.22);
for (let s of sides) {
  const mirror = (p) => p.map(([x, y]) => [s * x, y]);
  panel(
    tail,
    -1,
    mirror([
      [0.575, 0.317],
      [0.641, 0.31],
      [0.676, 0.26],
      [0.629, 0.26],
    ]),
    0.013,
    0.008
  );

  // Tapered daytime light, chrome reflector and a round, recessed projector.

  // Both lamp contours run from a pointed inner tip to the wing.
  // The lower edge wraps over the nose and the outer corner sweeps back.
  const brow = [
    [0.507, 1.851],
    [0.62, 1.799],
    [0.72, 1.74],
    [0.825, 1.674],
    [0.93, 1.597],
    [0.989, 1.554],
  ];
  const lower = [
    [0.507, 1.851],
    [0.636, 1.874],
    [0.75, 1.89],
    [0.869, 1.874],
    [0.962, 1.819],
    [0.989, 1.554],
  ];
  const head = (u, v, h = 0) => {
    const [a, z] = blend(curve(lower, u), curve(brow, u), v);
    const p = deck(min(end, z), a * s);
    if (z > end) p[1] -= (z - end) * 1.1;
    const lift = 0.004 + h + 0.004 * S(PI * u) * S(PI * v);
    return add(p, [
      s * lift * 0.52 * u,
      lift,
      lift * 0.96 + max(0, z - end) * 0.31,
    ]);
  };
  surface(black, 52, 14, head, Y);
  for (const v of [0, 1]) tube(trim, (u) => head(u, v), 0.0037, 52, 7, Y);
  surface(
    lens,
    38,
    4,
    (u, v) => head(0.057 + 0.892 * u, 0.055 + 0.126 * v, 0.002),
    Y
  );
  tube(
    light,
    (t) => head(0.024 + 0.45 * t, 0.308 - 0.15 * t, 0.005),
    (t) => 0.0015 + 0.003 * S(PI * t),
    26,
    6,
    Y
  );
  tube(chrome, (t) => head(0.046 + 0.924 * t, 0.922, 0.003), 0.0023, 44, 6, Y);

  // Mount the lens flush against the local plane of the headlamp.
  const o = head(0.573, 0.51, 0.001);
  const du = sub(head(0.575, 0.51), head(0.571, 0.51));
  const dv = sub(head(0.573, 0.512), head(0.573, 0.508));
  const axis = mul(unit(cross(du, dv)), s);
  const horizontal = unit(cross(Y, axis)),
    vertical = unit(cross(axis, horizontal));
  const projector = (a, r, h) =>
    add(
      o,
      add(
        mul(axis, h * 0.55),
        add(mul(horizontal, r * C(a)), mul(vertical, r * S(a)))
      )
    );
  surface(
    trim,
    36,
    4,
    (u, v) => projector(T * u, 0.046 - 0.01 * v, 0.007 * v),
    [0, 1, 1],
    true
  );
  tube(chrome, (t) => projector(t * T, 0.037, 0.008), 0.0025, 32, 7, Z);
  surface(
    lens,
    36,
    9,
    (u, v) => projector(T * u, 0.036 * v, 0.009 + 0.011 * (1 - v * v)),
    [0, 1, 1],
    true
  );
  tube(
    light,
    (t) => projector(PI * (0.02 + 0.96 * t), 0.035, 0.011),
    0.0017,
    18,
    6,
    Z
  );

  surface(
    metal,
    18,
    6,
    (u, v) => head(0.726 + 0.205 * u, 0.16 + v * 0.63, 0.004),
    Y
  );
  for (let j = 0; j < 6; j++)
    tube(
      j === 4 ? amber : chrome,
      (t) => head(0.747 + j * 0.034 - 0.022 * t, 0.184 + 0.562 * t, 0.007),
      j === 4 ? 0.0035 : 0.0016,
      10,
      6,
      X
    );
  panel(
    trim,
    -1,
    mirror([
      [0.427, 0.695],
      [0.598, 0.735],
      [0.689, 0.683],
      [0.673, 0.636],
      [0.46, 0.614],
    ]),
    0.012,
    0.007
  );
  panel(
    lens,
    -1,
    mirror([
      [0.556, 0.702],
      [0.633, 0.706],
      [0.682, 0.675],
      [0.662, 0.653],
      [0.56, 0.652],
    ]),
    0.02
  );
  tube(
    tail,
    (t) => face(-1, s * (0.555 + 0.116 * t), 0.662 + 0.012 * t, 0.024),
    0.007,
    14,
    7,
    Y
  );
  let rear = face(-1, s * 0.497, 0.676, 0.012);
  oval(carbon, rear, [0.088, 0.088, 0.049], 1, 24, 14);
  ring(tail, add(rear, [0, 0, -0.033]), 0.066, 0.066, 0.013);
  oval(red, add(rear, [0, 0, -0.041]), [0.051, 0.051, 0.012], 1);
  ring(stop, add(rear, [0, 0, -0.047]), 0.054, 0.054, 0.004);
  let exhaust = [s * 0.365, 0.182, -1.997];
  ring(chrome, exhaust, 0.054, 0.054, 0.005);
  oval(black, add(exhaust, [0, 0, 0.011]), [0.052, 0.052, 0.009], 1);
  surface(
    metal,
    32,
    1,
    (u, v) => add(exhaust, [0.054 * C(u * T), 0.054 * S(u * T), 0.17 * v]),
    (p) => [p[0] - exhaust[0], p[1] - 0.215, 0],
    true
  );
}
tube(stop, (t) => face(-1, (t - 0.5) * 0.37, 0.811, 0.012), 0.009, 24, 8, Y);
function badge(o, w, s, tilt) {
  let place = ([x, y]) => add(o, mul([x, y * C(tilt), -s * y * S(tilt)], w));
  tube(chrome, (t) => place([C(t * T), 0.66 * S(t * T)]), w * 0.071, 32, 7, Z);
  tube(
    chrome,
    [
      [-0.94, 0.27],
      [-0.41, 0.138],
      [0, -0.28],
      [0.41, 0.138],
      [0.94, 0.27],
    ].map(place),
    w * 0.072,
    20,
    7,
    Z
  );
}
badge([0, 0.628, 1.902], 0.054, 1, 0.91);
badge([0, 0.766, -1.982], 0.052, -1, 0);
// Wheel arches with rolled edges, liners and fasteners
for (let s of sides) {
  for (let a of [-1.155, 1.155]) {
    let arc = (u, v) => {
      let b = -0.51 + u * (PI + 1.02),
        r = 0.376 + 0.082 * v,
        z = a + r * C(b),
        h = 0.327 + r * S(b),
        f = sat((deck(z, 1)[1] - h) / (deck(z, 1)[1] - arch(z)));
      return [s * (side(z, f, 1)[0] - 0.001 + 0.045 * (1 - v ** 1.65)), h, z];
    };
    surface(paint, 56, 9, arc, mul(X, s));
    tube(paint, (t) => arc(t, 0), 0.008, 52, 7, X);
    surface(
      black,
      56,
      3,
      (u, v) => add(arc(u, 0), [-s * 0.29 * v, 0, 0]),
      (p, u) => [0, 0.328 - p[1], a - p[2]]
    );
    surface(
      black,
      52,
      1,
      (u, v) =>
        blend(add(arc(u, 0), [-s * 0.29, 0, 0]), [s * 0.57, 0.208, a], v),
      mul(X, s)
    );
    for (let j = 0; j < 9; j++)
      oval(metal, arc((j + 0.45) / 9, 0.75), [0.005, 0.006, 0.006], 1, 8, 4);
  }

  // Stepped carbon rocker with a blade running up into the rear arch.
  const skirt = (u, v) => {
    const z = mix(-0.781, 0.781, u),
      kick = 0.092 * sat((0.24 - u) / 0.24) ** 1.5;
    const outline = [
      [0.691, 0.181],
      [0.771, 0.188],
      [0.803, 0.164],
      [0.826, 0.134 + kick],
      [0.852, 0.125 + kick],
      [0.863, 0.105],
      [0.863, 0.093],
      [0.68, 0.093],
      [0.691, 0.181],
    ];
    const f = sat(v) * 8,
      j = min(7, Math.floor(f)),
      [x, y] = blend(outline[j], outline[j + 1], f - j);
    return [s * (x + 0.011 * (2 * u - 1) ** 4), y, z];
  };
  for (let i = 0; i < 8; i++)
    surface(i < 2 ? paint : carbon, 26, 2, (u, v) => skirt(u, (i + v) / 8), [
      s,
      i < 5 ? 1 : -1,
      0,
    ]);
  tube(rim, (t) => skirt(t, 0.5), 0.004, 34, 6, X);
  for (let i of [0, 1])
    surface(
      carbon,
      16,
      1,
      (u, v) => blend(skirt(i, u), [s * 0.775, 0.14, 1.562 * i - 0.781], v),
      mul(Z, 2 * i - 1)
    );
  const seam = (z, v) => add(side(z, v, s), [s * 0.003, 0, 0]);
  tube(
    black,
    (t) =>
      seam(
        ...curve(
          [
            [0.402, 0],
            [0.453, 0.32],
            [0.44, 0.8],
            [0.37, 0.896],
            [-0.48, 0.898],
            [-0.62, 0.805],
            [-0.719, 0.46],
            [-0.768, 0],
          ],
          t
        )
      ),
    0.004,
    63,
    6,
    X
  );
  oval(black, seam(-0.566, 0.159), [0.012, 0.034, 0.108], 0.8);
  oval(
    paint,
    add(seam(-0.566, 0.159), [s * 0.011, 0.004, 0]),
    [0.018, 0.014, 0.099]
  );
  oval(chrome, seam(0.666, 0.258), [0.012, 0.014, 0.052]);
  tube(
    black,
    (u) => add(deck(0.374 + 1.245 * u, s * (0.792 - 0.05 * u)), [0, 0.002, 0]),
    0.0036,
    35,
    6,
    Y
  );
  tube(
    trim,
    [
      [s * 0.688, 0.826, 0.104],
      [s * 0.776, 0.919, 0.117],
      [s * 0.891, 0.946, 0.119],
    ],
    0.021,
    12
  );
  oval(carbon, [s * 0.897, 0.967, 0.128], [0.102, 0.058, 0.072], 0.72);
  oval(chrome, [s * 0.897, 0.969, 0.065], [0.081, 0.04, 0.011], 0.62);
}
oval(black, [0, 0.21, 0], [0.719, 0.078, 1.807], 0.26, 32, 8);

// Cockpit and screen
oval(black, [0, 0.385, -0.22], [0.683, 0.111, 0.641], 0.26);
oval(leather, [0, 0.726, 0.267], [0.695, 0.128, 0.169], 0.32);
tube(
  trim,
  (t) => add(deck(-0.773, (2 * t - 1) * 0.707), [0, 0.01, 0]),
  0.017,
  32,
  8,
  Y
);
oval(trim, [0, 0.786, -0.791], [0.652, 0.105, 0.109], 0.42);
oval(carbon, [0, 0.581, -0.232], [0.102, 0.14, 0.552], 0.28);
oval(leather, [0, 0.713, -0.399], [0.099, 0.044, 0.211], 0.47);
rod(metal, [0, 0.665, -0.068], [0, 0.792, -0.08], 0.013);
oval(rim, [0, 0.793, -0.08], [0.032, 0.035, 0.032], 0.94);
oval(trim, [0, 0.897, 0.23], [0.132, 0.083, 0.023], 0.21);
oval(black, [0, 0.897, 0.209], [0.117, 0.067, 0.006], 0.23);
for (let i = -1; i <= 1; i++)
  ring(metal, [i * 0.069, 0.768, 0.095], 0.024, 0.024, 0.004, 16);
for (let s of sides) {
  let x = 0.357 * s;
  oval(leather, [x, 0.525, -0.316], [0.217, 0.071, 0.292], 0.37);
  oval(leather, [x, 0.744, -0.573], [0.212, 0.247, 0.067], 0.52, 20, 12, 0.213);
  oval(trim, [x, 1.028, -0.647], [0.118, 0.143, 0.071], 0.56, 20, 12, 0.203);
  oval(leather, [x, 1.036, -0.59], [0.092, 0.106, 0.022], 0.57, 16, 8, 0.203);
  for (let b of sides) {
    oval(
      trim,
      [x + b * 0.168, 0.762, -0.505],
      [0.052, 0.224, 0.082],
      0.59,
      14,
      10,
      0.23
    );
    oval(trim, [x + b * 0.171, 0.586, -0.301], [0.049, 0.066, 0.235], 0.52);
    tube(
      red,
      [
        [x + b * 0.128, 0.615, -0.107],
        [x + b * 0.13, 0.617, -0.4],
        [x + b * 0.13, 0.76, -0.453],
        [x + b * 0.123, 0.912, -0.507],
      ],
      0.0027,
      20,
      5,
      X
    );
  }
  for (let i = 0; i < 4; i++)
    oval(
      leather,
      [x, 0.653 + 0.067 * i, -0.481 - 0.015 * i],
      [0.126, 0.034, 0.033],
      0.55,
      12,
      6,
      0.22
    );
  tube(
    carbon,
    [
      [-0.151, 0.841],
      [-0.133, 1.098],
      [-0.086, 1.158],
      [0.086, 1.158],
      [0.133, 1.098],
      [0.151, 0.841],
    ].map(([u, y]) => [x + u, y, -0.747]),
    0.032,
    30,
    10,
    Z
  );
  ring(rim, [s * 0.561, 0.788, 0.117], 0.047, 0.047, 0.009);
}
let hub = [-0.352, 0.836, -0.03];
tube(
  trim,
  (t) => add(hub, [0.161 * C(t * T), 0.149 * S(t * T), 0.057 * S(t * T)]),
  0.016,
  44,
  9,
  Z
);
for (let a of [0, PI, 1.5 * PI])
  rod(rim, hub, add(hub, [0.16 * C(a), 0.149 * S(a), 0.057 * S(a)]), 0.019);
oval(carbon, hub, [0.069, 0.061, 0.041]);
badge([-0.352, 0.836, -0.072], 0.023, -1, 0);
const screen = (u, v) => {
  let t = u * 2 - 1;
  return [
    t * mix(0.697, 0.509, v),
    0.848 + 0.364 * v - 0.036 * t * t,
    0.422 - 0.457 * v - 0.109 * t * t,
  ];
};
surface(glass, 32, 14, screen, [0, 1, 1]);
for (let i of [0, 1]) {
  tube(trim, (t) => screen(t, i), i ? 0.027 : 0.023, 32, 10, Y);
  tube(carbon, (t) => screen(i, t), 0.031, 15, 12, X);
  tube(rim, (t) => add(screen(i, t), [0, 0.014, 0.025]), 0.006, 15, 6, X);
}
rod(trim, screen(0.5, 1), [0, 1.121, -0.057], 0.009);
oval(trim, [0, 1.124, -0.063], [0.111, 0.036, 0.021], 0.41);
for (let i of [0, 1])
  tube(
    carbon,
    (t) =>
      add(
        screen(0.05 + i * 0.409 + 0.38 * t, 0.051 + 0.06 * t),
        [0, 0.006, 0.008]
      ),
    0.006,
    22,
    6,
    Y
  );
// Shut lines, rear deck, lip extensions and lamp bezels
for (let s of sides) {
  tube(
    black,
    (t) =>
      add(
        deck(-0.816 - 1.134 * t, s * (0.791 - 0.114 * t ** 3)),
        [0, 0.002, 0]
      ),
    0.0037,
    28,
    6,
    Y
  );
  tube(
    black,
    (t) => face(-1, s * 0.489 * t, 0.612 + 0.013 * (1 - t * t), 0.003),
    0.0038,
    22,
    6,
    Y
  );
  tube(
    paint,
    (t) => face(-1, s * 0.393 * t, 0.609 + 0.011 * (1 - t * t), 0.004),
    0.006,
    18,
    6,
    Y
  );

  tube(
    black,
    (t) =>
      add(
        deck(
          1.619 + 0.105 * (1 - t ** 4) + 0.022 * gauss(t - 0.73, 0.18),
          s * 0.742 * t
        ),
        [0, 0.002, 0]
      ),
    0.0028,
    34,
    6,
    Y
  );
  // Trailing lip on the arch and a narrow highlight along the sill
  for (let a of [-1.155, 1.155]) {
    tube(
      trim,
      (t) => {
        let b = -0.43 + t * (PI + 0.86),
          z = a + 0.373 * C(b),
          h = 0.327 + 0.373 * S(b);
        let f = sat((deck(z, 1)[1] - h) / (deck(z, 1)[1] - arch(z)));
        return [s * (side(z, f, 1)[0] + 0.039), h, z];
      },
      0.005,
      50,
      6,
      X
    );
  }
}
// MX-5 script on trunk, viewed from the rear
for (let p of [
  [
    [0, 0],
    [0.008, 0.024],
    [0.021, 0.008],
    [0.04, 0.024],
    [0.036, 0],
  ],
  [
    [0.05, 0.024],
    [0.078, 0],
  ],
  [
    [0.047, 0],
    [0.082, 0.024],
  ],
  [
    [0.089, 0.012],
    [0.107, 0.012],
  ],
  [
    [0.157, 0.024],
    [0.122, 0.024],
    [0.119, 0.014],
    [0.15, 0.014],
    [0.147, 0.002],
    [0.114, 0],
  ],
]) {
  for (let i = 1; i < p.length; i++)
    rod(
      chrome,
      ...p
        .slice(i - 1, i + 1)
        .map(([x, y]) => face(-1, 0.394 - x, 0.637 + y, 0.006)),
      0.0027
    );
}
// Rear aerofoil
for (let s of sides) {
  for (let b of sides) {
    const mount = (u, v) => [
      s * (0.481 + 0.02 * v),
      0.844 + 0.18 * v,
      -1.659 - 0.115 * v + b * (0.051 - 0.018 * v) + 0.023 * (u - 0.5),
    ];
    surface(carbon, 3, 6, mount, mul(X, s));
    tube(trim, (t) => mount(0.5, t), 0.008, 10, 7, X);
    oval(metal, mount(0.5, 0.91), [0.013, 0.007, 0.007], 1, 8, 4);
  }
  oval(trim, [s * 0.484, 0.865, -1.659], [0.034, 0.024, 0.104], 0.25);
  oval(
    carbon,
    [s * 0.703, 1.028, -1.741],
    [0.006, 0.044, 0.115],
    0.44,
    16,
    8,
    0.18
  );
}
surface(
  carbon,
  36,
  22,
  (u, v) => {
    let t = 2 * u - 1;
    return [
      0.706 * t,
      1.016 + 0.01 * t * t + 0.011 * S(T * v) - 0.017 * C(T * v),
      -1.785 + 0.061 * t * t + 0.106 * C(T * v),
    ];
  },
  (p, u, v) => [0, S(T * v), C(T * v)],
  false,
  true
);
tube(
  rub,
  [
    [0.662, 0.919, -1.429],
    [0.662, 1.192, -1.51],
  ],
  (t) => 0.009 - 0.007 * t,
  6
);
oval(trim, [0.662, 0.91, -1.429], [0.024, 0.031, 0.033], 0.55);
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
    let o = [s * 0.803, 0.349, f * 1.155];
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
          m === rub
            ? min(a[1], b[1]) >= 0.333
              ? tread
              : max(a[1], b[1]) > 0.244
                ? wall
                : m
            : m,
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
              r = 0.341 - 0.017 * u ** 3;
            return [x, r * C(a), r * S(a)];
          },
          (p) => [0, p[1], p[2]]
        );
      }
    }
    // Machined inner barrel, raised centre cap and six-sided wheel nuts
    wheel(trim, [
      [0.089, 0.217],
      [0.103, 0.218],
      [0.111, 0.225],
      [0.096, 0.227],
    ]);
    wheel(
      rim,
      [
        [0.094, 0],
        [0.101, 0.019],
        [0.099, 0.025],
        [0.092, 0.027],
      ],
      28
    );
    tube(
      chrome,
      (t) => [s * 0.101, 0.014 * S(T * t), 0.019 * C(T * t)],
      0.0018,
      20,
      5,
      X
    );
    tube(
      chrome,
      [
        [s * 0.101, 0.006, -0.017],
        [s * 0.101, -0.005, 0],
        [s * 0.101, 0.006, 0.017],
      ],
      0.0019,
      8,
      5,
      X
    );
    for (let i = 0; i < 5; i++) {
      let a = (T * (i + 0.25)) / 5;
      const hub = (u, v) => [
        s * (0.093 + 0.011 * v),
        0.047 * C(a) + 0.008 * C(T * u),
        0.047 * S(a) + 0.008 * S(T * u),
      ];
      surface(metal, 6, 1, hub, (p, u) => [0, C(T * u), S(T * u)], true);
      surface(
        trim,
        6,
        1,
        (u, v) => blend(hub(u, 1), [s * 0.105, 0.047 * C(a), 0.047 * S(a)], v),
        mul(X, s),
        true
      );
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
    for (let i = 0; i < 10; i++) {
      let a = (T * i) / 10;
      surface(
        rim,
        10,
        7,
        (u, v) => {
          let r = 0.041 + 0.196 * v,
            w = 0.018 - 0.006 * S(v * PI),
            b = a + 0.028 * S(v * PI) + (w * pow(C(u * T), 0.48)) / r;
          return [
            s * (0.064 + 0.042 * S(v * 2) + 0.014 * pow(S(u * T), 0.52)),
            r * C(b),
            r * S(b),
          ];
        },
        (p, u, v) => [s * S(u * T), -S(a) * C(u * T), C(a) * C(u * T)],
        true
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
    let g = { p: [], norm: [], idx: [], uv: [], tan: [] };
    parts.get(current).set(steel, g);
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
        const axes = A(N[0]) > 0.5 ? [1, 2] : A(N[1]) > 0.5 ? [0, 2] : [0, 1];
        g.uv.push(axes.map((i) => 0.5 + p[i] / tiles.steel[1]));
        g.tan.push(tangent(N, ...axes.map((i) => [X, Y, Z][i])));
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
// Shift the wheel centres and arches together. Keep the nose and tail fixed.
for (let [id, map] of parts) {
  const node = nodes[id];
  if (node.name.startsWith('steer_'))
    node.translation[2] += sign(node.translation[2]) * 0.067;
  if (node.name.startsWith('wheel_') || node.name.startsWith('steer_')) {
    for (let { p } of map.values())
      for (let v of p) {
        v[1] *= 0.349 / 0.341;
        v[2] *= 0.349 / 0.341;
      }
    continue;
  }
  for (let { p, norm, tan } of map.values())
    for (let i = 0; i < p.length; i++) {
      const v = p[i],
        z = A(v[2]),
        a = sat(z / 0.77),
        b = sat((z - 1.54) / 0.41);

      // Add 55 mm ahead of the front wheel opening with a smooth transition.
      const extra = v[2] > 0 ? 0.055 : 0;
      const scale =
        1 +
        (0.067 * 6 * a * (1 - a)) / 0.77 +
        ((extra - 0.067) * 6 * b * (1 - b)) / 0.41;
      v[2] +=
        sign(v[2]) *
        (0.067 * a * a * (3 - 2 * a) + (extra - 0.067) * b * b * (3 - 2 * b));
      norm[i] = unit([norm[i][0], norm[i][1], norm[i][2] / scale]);
      if (tan?.length) {
        let [x, y, z, w] = tan[i];
        tan[i] = [...unit([x, y, z * scale]), w];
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
for (let [id, map] of parts) {
  if (nodes[id].name.startsWith('steer_')) nodes[id].translation[2] -= center;
  if (id === body || nodes[id].name.endsWith('lights'))
    for (let { p } of map.values()) for (let v of p) v[2] -= center;
}
mats[paint].extensions = {
  KHR_materials_clearcoat: {
    clearcoatFactor: 0.92,
    clearcoatRoughnessFactor: 0.12,
  },
};
bake(parts, nodes, glass);
// Pack indexed primitives by material
let chunks = [],
  size = 0,
  accessors = [],
  bufferViews = [];
function pack(data, index = false) {
  let b = Buffer.from(
    (index ? new Uint16Array(data) : new Float32Array(data.flat())).buffer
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
  if (size % 4) {
    chunks.push(Buffer.alloc(2));
    size += 2;
  }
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
      type: index ? 'SCALAR' : 'VEC' + data[0].length,
      componentType: index ? 5123 : 5126,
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
  for (let [material, { p, norm, idx, uv, tan }] of map) {
    if (p.length > 65535) throw Error('primitive too large');
    let attributes = { POSITION: pack(p), NORMAL: pack(norm) };
    let ao = map.get(material).ao;
    if (ao) {
      const rgba = Buffer.alloc(ao.length * 4);
      ao.forEach((value, i) => {
        rgba.fill(Math.round(value * 255), i * 4, i * 4 + 3);
        rgba[i * 4 + 3] = 255;
      });
      const bufferView =
        bufferViews.push({
          buffer: 0,
          byteOffset: size,
          byteLength: rgba.length,
          target: 34962,
        }) - 1;
      chunks.push(rgba);
      size += rgba.length;
      attributes.COLOR_0 =
        accessors.push({
          bufferView,
          type: 'VEC4',
          componentType: 5121,
          normalized: true,
          count: ao.length,
        }) - 1;
    }
    if (textured.has(material)) {
      if (uv.length !== p.length || tan.length !== p.length)
        throw Error('Missing UV ' + material);
      attributes.TEXCOORD_0 = pack(uv);
      attributes.TANGENT = pack(tan);
    }
    primitives.push({ material, attributes, indices: pack(idx, true) });
  }
  nodes[id].mesh = meshes.push({ name: nodes[id].name, primitives }) - 1;
}
const images = [],
  textures = [];
for (let [id, key] of textured) {
  const [baseColorTexture, metallicRoughnessTexture, normalTexture] = generate(
    key
  ).map((b, i) => {
    let name = key + '_' + ['albedo', 'roughness', 'normal'][i];
    let bufferView =
      bufferViews.push({ buffer: 0, byteOffset: size, byteLength: b.length }) -
      1;
    let pad = (4 - (b.length % 4)) % 4;
    chunks.push(b, Buffer.alloc(pad));
    size += b.length + pad;
    let source = images.push({ name, bufferView, mimeType: 'image/png' }) - 1;
    return { index: textures.push({ name, source, sampler: 0 }) - 1 };
  });
  let m = mats[id],
    p = m.pbrMetallicRoughness;
  p.baseColorFactor = p.baseColorFactor.map((v, j) =>
    j === 3
      ? 1
      : min(
          1,
          v /
            {
              paint: 0.747,
              leather: 0.615,
              carbon: 0.43,
              tread: 0.59,
              wall: 0.58,
              steel: 0.57,
            }[key]
        )
  );
  Object.assign(p, {
    baseColorTexture,
    metallicRoughnessTexture,
    roughnessFactor: 1,
  });
  m.normalTexture = normalTexture;
}
let doc = {
  images,
  textures,
  samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }],
  extensionsUsed: ['KHR_materials_clearcoat'],
  asset: { version: '2.0', generator: 'AFTERLIGHT / MX-5 ND' },
  scenes: [{ name: 'MX-5 ND', nodes: [0] }],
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
  'Mazda-MX5-ND.glb',
  Buffer.concat([
    words(0x46546c67, 2, 28 + json.length + size, json.length, 0x4e4f534a),
    json,
    words(size, 0x004e4942),
    ...chunks,
  ])
);
