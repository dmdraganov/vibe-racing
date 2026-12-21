import { Constants } from '@babylonjs/core/Engines/constants.js';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { Position } from '@game/content';

// Depth-tested halos, in one static batch. Distance and fog suppress far
// lamps; no full-screen blur is required to see them on medium settings.
export function createLampGlow(scene: Scene, fixtures: readonly Position[]) {
  const mesh = new Mesh('streetlight halos', scene);
  const data = new VertexData();
  const positions: number[] = [],
    uvs: number[] = [],
    indices: number[] = [];
  for (const point of fixtures) {
    const i = positions.length / 3;
    for (let j = 0; j < 4; j++) positions.push(...point);
    uvs.push(-1, -1, 1, -1, 1, 1, -1, 1);
    indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  data.positions = positions;
  data.uvs = uvs;
  data.indices = indices;
  data.applyToMesh(mesh);
  const material = new ShaderMaterial(
    'sodium haze',
    scene,
    {
      vertexSource: `
      precision highp float;
      attribute vec3 position;
      attribute vec2 uv;
      uniform mat4 view,projection;
      uniform vec3 haze;
      varying vec2 corner;
      varying float strength;
      void main(){
        vec4 p = view * vec4(position,1.);
        float distanceToEye = length(p.xyz);
        strength = haze.x * (1.-smoothstep(.24,1.,distanceToEye/haze.z));
        float width = 1.65 + haze.y*.95 + min(.9,distanceToEye*.009);
        corner=uv;
        p.xy += uv*width;
        p.z -= .25;
        gl_Position=projection*p;
      }`,
      fragmentSource: `
      precision highp float;
      varying vec2 corner;
      varying float strength;
      void main(){
        float r2 = dot(corner,corner);
        float glow = .27*exp2(-7.*r2)+.55*exp2(-65.*r2);
        float core = exp2(-36.*corner.x*corner.x-820.*corner.y*corner.y);
        gl_FragColor=vec4(vec3(1.,.61,.28)*glow + vec3(1.,.91,.73)*core,strength);
      }`,
    },
    {
      attributes: ['position', 'uv'],
      uniforms: ['view', 'projection', 'haze'],
      needAlphaBlending: true,
    }
  );
  material.alphaMode = Constants.ALPHA_ADD;
  material.backFaceCulling = false;
  material.disableDepthWrite = true;
  mesh.material = material;
  mesh.isPickable = false;
  const haze = Vector3.Zero();
  return (lights: number, wetness: number, enabled: boolean) => {
    mesh.setEnabled(enabled && lights > 0.02);
    material.setVector3(
      'haze',
      haze.set(lights, wetness, Math.min(230, scene.fogEnd))
    );
  };
}
