import { Constants } from '@babylonjs/core/Engines/constants.js';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial.js';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { BarrierContact } from '@game/core';
import type { Graphics } from '../../settings/graphics.ts';

const capacity = 640;
const density = { off: 0, low: 0.35, medium: 0.7, high: 1 };
const gravity = 9.81;

function between(min: number, max: number) {
  return min + Math.random() * (max - min);
}

// Sparks per simulation step: a stream while sliding, a burst on a hit.
export function sparkRate({ velocityX, velocityZ, impact }: BarrierContact) {
  const sliding = Math.max(0, Math.hypot(velocityX, velocityZ) - 3);
  const grinding = sliding * (0.12 + 0.4 * Math.min(1, impact * 10));
  const burst = Math.max(0, impact - 0.6) * 16;
  return Math.min(110, grinding + burst);
}

// A fixed pool of streaks stretched along their velocity. Each one is a quad
// whose four vertices share the position and motion.
export function createSparks(scene: Scene) {
  const place = new Float32Array(capacity * 12);
  const motion = new Float32Array(capacity * 16);
  const particles = Array.from({ length: capacity }, () => ({
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    ground: 0,
    age: 0,
    life: 0,
  }));
  const mesh = new Mesh('barrier sparks', scene);
  const data = new VertexData();
  data.positions = place;
  data.uvs = particles.flatMap(() => [-1, -1, 1, -1, 1, 1, -1, 1]);
  data.indices = particles.flatMap((_, i) =>
    [0, 1, 2, 0, 2, 3].map((corner) => i * 4 + corner)
  );
  data.applyToMesh(mesh, true);
  mesh.setVerticesBuffer(
    new VertexBuffer(scene.getEngine(), motion, 'motion', true, false, 4)
  );
  mesh.alwaysSelectAsActiveMesh = true;
  mesh.isPickable = false;
  mesh.alphaIndex = 11;
  mesh.setEnabled(false);
  const material = new ShaderMaterial(
    'sparks',
    scene,
    {
      vertexSource: `
      precision highp float;
      attribute vec3 position;
      attribute vec2 uv;
      attribute vec4 motion;
      uniform mat4 view, projection;
      varying vec2 corner;
      varying float heat;
      void main() {
        corner=uv;
        heat=motion.w;
        if (heat <= 0.) {
          gl_Position=vec4(2.,2.,2.,1.);
          return;
        }
        vec4 v=view*vec4(position,1.);
        vec2 trail=(view*vec4(motion.xyz,0.)).xy;
        float speed=length(trail);
        vec2 along=speed > .01 ? trail/speed : vec2(0.,1.);
        float width=.013+.0016*abs(v.z);
        v.xy+=along*uv.y*(width+min(speed*.022,.4))
             +vec2(along.y,-along.x)*uv.x*width;
        gl_Position=projection*v;
      }`,
      fragmentSource: `
      precision highp float;
      varying vec2 corner;
      varying float heat;
      void main() {
        float glow=max(0.,1.-corner.x*corner.x)*max(0.,1.-corner.y*corner.y);
        vec3 color=mix(vec3(1.,.34,.05),vec3(1.,.9,.6),heat*heat);
        gl_FragColor=vec4(color*(1.1+heat),glow*min(1.,heat*2.));
      }`,
    },
    {
      attributes: ['position', 'uv', 'motion'],
      uniforms: ['view', 'projection'],
      needAlphaBlending: true,
    }
  );
  material.backFaceCulling = false;
  material.disableDepthWrite = true;
  material.alphaMode = Constants.ALPHA_ADD;
  mesh.material = material;

  let next = 0;
  let pending = 0;
  let alive = 0;

  function spawn(contact: BarrierContact, ground: number) {
    const { normalX, normalZ, velocityX, velocityZ, impact } = contact;
    const spark = particles[next]!;
    next = (next + 1) % capacity;
    if (spark.age >= spark.life) alive++;
    // Slower than the car, so the stream trails behind it.
    const carried = between(0.05, 0.7);
    const away = between(0.2, 2.8) + Math.random() * impact * 0.5;
    const spread = between(-1, 1) * (1 + impact * 0.45);
    spark.x = contact.x + normalX * 0.05;
    spark.y = contact.y + between(-0.2, 0.25);
    spark.z = contact.z + normalZ * 0.05;
    spark.vx = velocityX * carried + normalX * away - normalZ * spread;
    spark.vy = between(0.4, 4.4) + Math.random() * impact * 0.3;
    spark.vz = velocityZ * carried + normalZ * away + normalX * spread;
    spark.ground = ground;
    spark.age = 0;
    spark.life = between(0.25, 0.85);
  }

  return {
    // Steps may be fractional for cars shown between server snapshots.
    emit(
      contact: BarrierContact,
      ground: number,
      graphics: Graphics,
      steps = 1
    ) {
      pending += sparkRate(contact) * density[graphics.particles] * steps;
      for (; pending >= 1; pending--) spawn(contact, ground);
    },
    update(dt: number, visible = true) {
      mesh.setEnabled(visible && alive > 0);
      if (!alive || dt <= 0) return;
      alive = 0;
      const drag = Math.exp(-1.6 * dt);
      for (let i = 0; i < capacity; i++) {
        const spark = particles[i]!;
        let heat = 0;
        if (spark.age < spark.life) {
          spark.age += dt;
          spark.vx *= drag;
          spark.vz *= drag;
          spark.vy -= gravity * dt;
          spark.x += spark.vx * dt;
          spark.y += spark.vy * dt;
          spark.z += spark.vz * dt;
          if (spark.y < spark.ground + 0.02 && spark.vy < 0) {
            spark.y = spark.ground + 0.02;
            spark.vy *= -0.35;
          }
          heat = Math.max(0, 1 - spark.age / spark.life);
          if (heat > 0) alive++;
        }
        for (let vertex = 0; vertex < 4; vertex++) {
          const p = (i * 4 + vertex) * 3;
          const m = (i * 4 + vertex) * 4;
          place[p] = spark.x;
          place[p + 1] = spark.y;
          place[p + 2] = spark.z;
          motion[m] = spark.vx;
          motion[m + 1] = spark.vy;
          motion[m + 2] = spark.vz;
          motion[m + 3] = heat;
        }
      }
      mesh.updateVerticesData('position', place);
      mesh.updateVerticesData('motion', motion);
    },
  };
}
