import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase.js';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer.js';
import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import type { DistrictId, RoadGraph, Position } from '@game/content';
import type { WeatherCar } from '../effects/rain.ts';
import type { SceneDetail } from './detail.ts';

const districts = {
  coast: [0.02, 0.1, 0.15],
  center: [0.85, 1, 1],
  port: [0.32, 0.46, 0.83],
  outskirts: [0.17, 0.59, 0.32],
  mountains: [0.64, 0.01, 0.02],
} satisfies Record<DistrictId, [number, number, number]>;

// Sample the road once, independently of the vertex density at corners.
function skylineSamples(graph: RoadGraph) {
  const points = [];
  for (const { centerline, district } of graph.sections) {
    let remaining = 0;
    for (let i = 1; i < centerline.length; i++) {
      const [x, , z] = centerline[i - 1]!;
      const [endX, , endZ] = centerline[i]!;
      const length = Math.hypot(endX - x, endZ - z);
      for (; remaining < length; remaining += 32) {
        points.push({
          x: x + ((endX - x) * remaining) / length,
          z: z + ((endZ - z) * remaining) / length,
          district,
        });
      }
      remaining -= length;
    }
  }
  return points;
}

export class BayLighting {
  readonly zenith = Color3.Black();
  readonly horizon = Color3.Black();
  readonly skyline = Color3.Black();
  readonly lamps = Array.from({ length: 4 }, () => ({
    x: 0,
    y: 0,
    z: 0,
    power: 0,
  }));
  night = 0;
}

export function trackReflections(
  graph: RoadGraph,
  fixtures: readonly Position[],
  detail: SceneDetail
) {
  const samples = skylineSamples(graph);
  const { skyline, lamps } = detail.lighting;
  const distances = new Float32Array(4);
  return (eye: WeatherCar | undefined) => {
    for (const lamp of lamps) lamp.power = 0;
    if (!eye) return;
    let sum = 0,
      height = 0,
      blocks = 0,
      windows = 0;
    for (const point of samples) {
      const w = 1 - ((eye.x - point.x) ** 2 + (eye.z - point.z) ** 2) / 14400;
      if (w <= 0) continue;
      const [h, b, l] = districts[point.district];
      height += h * w * w;
      blocks += b * w * w;
      windows += l * w * w;
      sum += w * w;
    }
    if (sum) skyline.set(height / sum, blocks / sum, windows / sum);

    const count =
      detail.reflections === 'high'
        ? 4
        : detail.reflections === 'medium'
          ? 2
          : 0;
    if (!count || detail.runningLights < 0.005) return;
    distances.fill(40 * 40);
    for (const [x, y, z] of fixtures) {
      const d = (eye.x - x) ** 2 + (eye.z - z) ** 2;
      if (d >= distances[count - 1]!) continue;
      let i = count - 1;
      for (; i > 0 && d < distances[i - 1]!; i--) {
        distances[i] = distances[i - 1]!;
        Object.assign(lamps[i]!, lamps[i - 1]);
      }
      distances[i] = d;
      const lamp = lamps[i]!;
      lamp.x = x;
      lamp.y = y;
      lamp.z = z;
      lamp.power = detail.runningLights * (1 - d / 1600) ** 2;
    }
  };
}

const names = [
  'bayTop',
  'bayEdge',
  'bayDistrict',
  'bayLamp0',
  'bayLamp1',
  'bayLamp2',
  'bayLamp3',
];

class BayReflections extends MaterialPluginBase {
  private readonly light: BayLighting;
  constructor(material: PBRMaterial, light: BayLighting) {
    super(material, 'Bay reflections', 270, {}, true, true);
    this.light = light;
  }

  override getClassName() {
    return 'BayReflections';
  }

  override getUniforms() {
    return {
      ubo: names.map((name) => ({ name, size: 4, type: 'vec4' })),
      fragment: names.map((name) => `uniform vec4 ${name};`).join('\n'),
    };
  }

  override bindForSubMesh(buffer: UniformBuffer) {
    const { zenith, horizon, skyline, night, lamps } = this.light;
    buffer.updateFloat4('bayTop', zenith.r, zenith.g, zenith.b, night);
    buffer.updateFloat4('bayEdge', horizon.r, horizon.g, horizon.b, 0);
    buffer.updateFloat4('bayDistrict', skyline.r, skyline.g, skyline.b, 0);
    for (const [i, lamp] of lamps.entries()) {
      buffer.updateFloat4(names[3 + i]!, lamp.x, lamp.y, lamp.z, lamp.power);
    }
  }

  override getCustomCode(stage: string) {
    if (stage !== 'fragment') return null;
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: `
        float bayLamp(vec4 lamp, vec3 ray, vec3 normal) {
          if (lamp.w <= 0.) return 0.;
          vec3 delta = lamp.xyz-vPositionW;
          float d2 = max(1.,dot(delta,delta));
          float match = max(0.,dot(delta*inversesqrt(d2),ray));
          float spot = 1./(1.+(1.-match)*350.);
          float bounce = max(0.,dot(delta*inversesqrt(d2),normal));
          return lamp.w * (spot*spot + .21*spot + .09*bounce*bounce) * (88./(28.+d2));
        }`,
      CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: `
        #if defined(REFLECTION) && !defined(UNLIT)
          vec3 rayBay = reflect(-viewDirectionW,normalW);
          vec3 tintBay = mix(bayEdge.rgb,bayTop.rgb,smoothstep(.02,.7,rayBay.y));
          // Project distant facades on a horizontal ring. The position term
          // gives nearby structures parallax as we travel along the street.
          vec2 offsetBay = rayBay.xz*32. + vPositionW.xz*.33;
          float uBay = offsetBay.x+.73*offsetBay.y;
          float cellBay = fract(0.618*floor(uBay)+.34);
          float roofBay = mix(.63+.18*sin(uBay),.23+.72*cellBay,bayDistrict.y)*bayDistrict.x;
          float wallBay = (1.-smoothstep(roofBay-.024,roofBay+.024,rayBay.y))*smoothstep(-.05,.05,rayBay.y);
          float bandBay = smoothstep(.44,.9,sin(rayBay.y*102.));
          float lightsBay = wallBay*bandBay*bayTop.a*bayDistrict.z*smoothstep(.42,.64,cellBay);
          vec3 blueHour = vec3(.13,.31,.52)*bayTop.a;
          vec3 skyBay = (.14+blueHour+tintBay*tintBay*1.12)*(1.-.86*wallBay);
          float lampBay = bayLamp(bayLamp0,rayBay,normalW)+bayLamp(bayLamp1,rayBay,normalW)
                        + bayLamp(bayLamp2,rayBay,normalW)+bayLamp(bayLamp3,rayBay,normalW);
          vec3 glintBay = vec3(1.,.55,.24)*(lampBay+.24*lightsBay);
          finalRadianceScaled = finalRadianceScaled*skyBay + glintBay*(.22+.78*pow(1.-clamp(dot(viewDirectionW,normalW),0.,1.),4.));
          #ifdef CLEARCOAT
            clearcoatOut.finalClearCoatRadianceScaled *= skyBay;
          #endif
        #endif`,
    };
  }
}

export function installBayReflections(
  material: PBRMaterial,
  detail?: SceneDetail
) {
  if (detail) new BayReflections(material, detail.lighting);
}
