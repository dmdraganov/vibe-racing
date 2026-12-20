import fs from 'node:fs';
import { deflateSync, inflateSync, crc32 } from 'node:zlib';
const comparison = process.argv.includes('--compare');
function draw(previous) {
  const bin = fs.readFileSync(
      'assets/vehicles/mx5/' + (previous ? 'v2/' : '') + 'Mazda-MX5-ND.glb'
    ),
    l = bin.readUInt32LE(12),
    doc = JSON.parse(bin.subarray(20, 20 + l));
  function read(id) {
    let a = doc.accessors[id],
      b = doc.bufferViews[a.bufferView],
      type =
        a.componentType === 5121
          ? Uint8Array
          : a.componentType === 5123
            ? Uint16Array
            : Float32Array;
    return new type(
      bin.buffer,
      bin.byteOffset + 28 + l + b.byteOffset,
      a.count * (a.type === 'SCALAR' ? 1 : Number(a.type.at(-1)))
    );
  }
  const { sin, cos, max, min, abs, exp, sqrt } = Math;
  let W = 2 * (+process.argv[2] || 1600),
    H = W * 0.625,
    buf = Buffer.alloc(W * H * 3 + H),
    zbuf = new Float32Array(W * H).fill(-100);
  // Decode the embedded RGB tiles from this generator (single IDAT, filter 0).
  const tiles = doc.textures.map((t) => {
    let b = doc.bufferViews[doc.images[t.source].bufferView],
      png = bin.subarray(
        28 + l + b.byteOffset,
        28 + l + b.byteOffset + b.byteLength
      ),
      n = png.readUInt32BE(16);
    let raw = inflateSync(png.subarray(41, 41 + png.readUInt32BE(33)));
    return { raw, n };
  });
  function pixel(x, y, c) {
    let i = (W * 3 + 1) * y + x * 3 + 1;
    for (let j = 0; j < 3; j++) buf[i + j] = max(0, min(255, c[j]));
  }
  let g = (x) => exp(-x * x);
  const detail = process.argv.includes('--detail');
  function view(angle, beta, x0, y0, scale, focus = [0, 0.59, 0]) {
    let ca = cos(angle),
      sa = sin(angle),
      cb = cos(beta),
      sb = sin(beta);
    function rot(x, y, z) {
      let a = sa * x + ca * z;
      return [ca * x - sa * z, cb * y - sb * a, sb * y + cb * a];
    }
    for (let y = y0; y < y0 + H / 2; y++)
      for (let x = x0; x < x0 + W / 2; x++) {
        let h = (x - x0 - W / 4) / scale,
          v = (y0 + H / 4 - y) / scale + 0.59 * cb,
          zz = -v / sb;
        let a = h * ca + zz * sa,
          b = zz * ca - h * sa;
        let lum =
          193 -
          76 * exp(-((a / 1.08) ** 4 + (b / 2.08) ** 6)) -
          111 * g((abs(a) - 0.8) / 0.137) * g((abs(b) - 1.2) / 0.265) -
          92 * exp(-((a / 0.87) ** 6 + (b / 1.87) ** 6)) +
          v * 9;
        pixel(x, y, [lum, lum + 1, lum + 4]);
      }
    function visit(id, offset) {
      let node = doc.nodes[id],
        o = node.translation.map((v, i) => v + offset[i]);
      for (let child of node.children || []) visit(child, o);
      for (let pr of doc.meshes[node.mesh]?.primitives || []) {
        let pos = read(pr.attributes.POSITION),
          norm = read(pr.attributes.NORMAL),
          ao =
            pr.attributes.COLOR_0 === undefined
              ? null
              : read(pr.attributes.COLOR_0),
          uv =
            pr.attributes.TEXCOORD_0 !== undefined
              ? read(pr.attributes.TEXCOORD_0)
              : null,
          tan = uv ? read(pr.attributes.TANGENT) : null,
          idx = read(pr.indices),
          m = doc.materials[pr.material],
          {
            baseColorFactor: color,
            metallicFactor: metal,
            roughnessFactor: rough,
          } = m.pbrMetallicRoughness;
        let V = [];
        for (let i = 0; i < pos.length; i += 3) {
          let [x, y, z] = rot(
            pos[i] + o[0] - focus[0],
            pos[i + 1] + o[1] - focus[1],
            pos[i + 2] + o[2] - focus[2]
          );

          V.push([
            x0 + W / 4 + x * scale,
            y0 + H / 4 - y * scale,
            z,
            ...rot(...norm.slice(i, i + 3)),
            pos[i + 1] + o[1],
            ...(uv
              ? [
                  uv[(i / 3) * 2],
                  uv[(i / 3) * 2 + 1],
                  ...rot(...tan.slice((i / 3) * 4, (i / 3) * 4 + 3)),
                  tan[(i / 3) * 4 + 3],
                ]
              : []),
          ]);
        }
        for (let i = 0; i < idx.length; i += 3) {
          let a = V[idx[i]],
            b = V[idx[i + 1]],
            c = V[idx[i + 2]],
            dx = b[0] - a[0],
            dy = b[1] - a[1],
            ex = c[0] - a[0],
            ey = c[1] - a[1],
            det = dx * ey - ex * dy;
          if (!det) continue;
          for (
            let y = max(y0, Math.ceil(min(a[1], b[1], c[1])));
            y < y0 + H / 2 && y <= max(a[1], b[1], c[1]);
            y++
          )
            for (
              let x = max(x0, Math.ceil(min(a[0], b[0], c[0])));
              x < x0 + W / 2 && x <= max(a[0], b[0], c[0]);
              x++
            ) {
              let u = ((x - a[0]) * ey - (y - a[1]) * ex) / det,
                v = ((y - a[1]) * dx - (x - a[0]) * dy) / det,
                w = 1 - u - v;
              if (min(u, v, w) < 0) continue;
              let p = y * W + x,
                z = a[2] * w + b[2] * u + c[2] * v;
              if (z <= zbuf[p]) continue;
              zbuf[p] = z;
              let N = [3, 4, 5].map((j) => a[j] * w + b[j] * u + c[j] * v),
                len = Math.hypot(...N) * (N[2] < 0 ? -1 : 1) || 1;
              let [nx, ny, nz] = N.map((t) => t / len),
                height = a[6] * w + b[6] * u + c[6] * v;
              let r = rough,
                tint = 1;
              if (uv) {
                let interp = (j) => a[j] * w + b[j] * u + c[j] * v,
                  base = m.pbrMetallicRoughness,
                  al = tiles[base.baseColorTexture.index],
                  n = al.n,
                  offset =
                    (Math.floor(interp(7) * n) & (n - 1)) * 3 +
                    (Math.floor(interp(8) * n) & (n - 1)) * (3 * n + 1) +
                    1;
                tint = (al.raw[offset] / 255) ** 2.2;
                r =
                  tiles[base.metallicRoughnessTexture.index].raw[offset + 1] /
                  255;
                let tex = tiles[m.normalTexture.index].raw,
                  tx = interp(9),
                  ty = interp(10),
                  tz = interp(11),
                  h = tex[offset] / 127.5 - 1,
                  k = (tex[offset + 1] / 127.5 - 1) * interp(12),
                  f = tex[offset + 2] / 127.5 - 1;
                let X = nx * f + tx * h + (ny * tz - nz * ty) * k,
                  Y = ny * f + ty * h + (nz * tx - nx * tz) * k,
                  Z = nz * f + tz * h + (nx * ty - ny * tx) * k;
                let q = Math.hypot(X, Y, Z) || 1;
                nx = X / q;
                ny = Y / q;
                nz = Z / q;
              }
              let rx = 2 * nx * nz,
                ry = 2 * ny * nz,
                rz = 2 * nz * nz - 1;
              let env =
                0.032 +
                0.195 * max(0, ry) +
                0.13 * g((ry + 0.47) / 0.22) +
                5.2 *
                  g((ry - 0.66 + 0.13 * rx) / (0.014 + r * 0.265)) *
                  g((rz + 0.15) / 0.86) +
                2.4 *
                  g((rx + 0.81) / (0.035 + 0.23 * r)) *
                  g((ry - 0.14) / 0.53) +
                1.4 *
                  g((ry - 0.14) / (0.018 + r * 0.14)) *
                  g((rx - 0.45) / 0.55);
              let lum =
                0.245 +
                0.67 * max(0, ny * 0.79 - nx * 0.49 + nz * 0.31) +
                0.27 * ny;
              const cavity = ao
                ? (ao[4 * idx[i]] * w +
                    ao[4 * idx[i + 1]] * u +
                    ao[4 * idx[i + 2]] * v) /
                  255
                : 1;
              let rgb = color.slice(0, 3).map((k, j) => {
                k *= tint;
                let a =
                  (cavity *
                    (k * lum * (1 - 0.5 * metal) +
                      env *
                        (metal * k + 0.041 + 0.49 * (1 - nz) ** 5) *
                        (1 - r * 0.89)) +
                    (m.emissiveFactor?.[j] || 0)) *
                  min(1, 0.38 + height * 2.7);
                let val = 255 * (a / (1 + a * 0.78)) ** 0.45;
                return color[3] === 1
                  ? val
                  : val * 0.43 + 0.57 * buf[y * (W * 3 + 1) + x * 3 + 1 + j];
              });
              pixel(x, y, rgb);
            }
        }
      }
    }
    visit(0, [0, 0, 0]);
  }
  if (comparison) {
    const col = previous ? 0 : W / 2;
    view(0.61, 0.14, col, 0, W * 0.218, [
      0.062,
      0.493,
      previous ? 1.426 : 1.3985,
    ]);
    view(Math.PI / 2, 0.064, col, H / 2, W * 0.262, [
      0.73,
      0.45,
      previous ? 1.364 : 1.3365,
    ]);
  } else if (detail) {
    view(1.23, 0.14, 0, 0, W * 0.55, [0.87, 0.364, 1.224]);
    view(-2.87, 0.48, W / 2, 0, W * 0.61, [0.42, 1.008, -1.78]);
    view(-0.47, 0.89, 0, H / 2, W * 0.69, [0.336, 0.815, -0.479]);
    view(0.62, 0.215, W / 2, H / 2, W * 0.62, [0.534, 0.571, 1.779]);
  } else {
    view(0.842, 0.122, 0, 0, W * 0.118);
    view(-2.39, 0.156, W / 2, 0, W * 0.118);
    view(1.571, 0.054, 0, H / 2, W * 0.112);
    view(0.001, 0.04, W / 2, H / 2, W * 0.192);
  }
  return buf;
}
let buf = draw(false);
let W = 2 * (+process.argv[2] || 1600),
  H = W * 0.625;
if (comparison) {
  const old = draw(true);
  for (let y = 0; y < H; y++) {
    let start = y * (3 * W + 1) + 1;
    old.copy(buf, start, start, start + W * 1.5);
  }
}
function int(x) {
  let b = Buffer.alloc(4);
  b.writeUInt32BE(x);
  return b;
}
function chunk(t, b) {
  let a = Buffer.concat([Buffer.from(t), b]);
  return Buffer.concat([int(b.length), a, int(crc32(a))]);
}
let out = Buffer.alloc(W * H * 0.75 + H / 2);
for (let y = 0; y < H / 2; y++)
  for (let x = 0; x < W / 2; x++)
    for (let j = 0; j < 3; j++) {
      let a = y * 2 * (W * 3 + 1) + x * 6 + 1 + j,
        b = a + W * 3 + 1;
      out[y * (W * 1.5 + 1) + x * 3 + 1 + j] =
        (buf[a] + buf[a + 3] + buf[b] + buf[b + 3]) / 4;
    }
W /= 2;
H /= 2;
buf = out;
fs.writeFileSync(
  comparison
    ? 'assets/vehicles/mx5/comparison.png'
    : process.argv.includes('--detail')
      ? 'assets/vehicles/mx5/details.png'
      : 'assets/vehicles/mx5/preview.png',
  Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk(
      'IHDR',
      Buffer.concat([int(W), int(H), Buffer.from([8, 2, 0, 0, 0])])
    ),
    chunk('IDAT', deflateSync(buf)),
    chunk('IEND', Buffer.alloc(0)),
  ])
);
