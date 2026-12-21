// The sky and its reflection use the same light, cloud coordinates and fog-line
// colour. The water samples only the broad cloud shapes, blurred by the waves.
const atmosphere = `
  precision highp float;
  uniform vec3 horizon, zenith, sun;
  uniform float daylight, wet, time;
  uniform sampler2D weatherMap;

  vec3 sunlight() {
    return mix(vec3(1., .57, .26), vec3(1., .95, .82), smoothstep(.02, .54, sun.y));
  }

  vec3 air(vec3 dir, float distanceSq) {
    float h = max(0., dir.y);
    float dusk = daylight * (1. - smoothstep(.16, .55, sun.y));
    float band = smoothstep(0., .12, h) * (1. - smoothstep(.12, .48, h));
    vec3 sky = mix(horizon, zenith, 1.25 * h / (.25 + h));
    sky += dusk * band * vec3(.115, -.055, .025);
    float halo = .22 / (1. + 5. * distanceSq) + .42 / (1. + 90. * distanceSq);
    return sky + sunlight() * daylight * halo * smoothstep(0., .065, h);
  }

  vec2 cloudUV(vec3 dir) {
    vec2 wind = time * vec2(.0016, -.00055);
    return dir.xz * vec2(.135, .185) / (max(0., dir.y) + .105) + wind;
  }

  vec3 cloudColour(float density, float light) {
    // Thin edges transmit warm light; the thicker bases pick up cool skylight.
    float depth = smoothstep(.5 - .13 * wet, .76, density);
    vec3 base = mix(zenith, horizon, .51 - .25 * wet);
    vec3 rim = mix(horizon, sunlight(), .58 * daylight);
    return mix(base * (1. - .25 * wet), rim, light * (1. - .75 * depth));
  }
`;

export const skyShader = {
  vertexSource: `
    precision highp float;
    attribute vec3 position;
    uniform mat4 worldViewProjection;
    varying vec3 ray;
    void main() {
      ray = position;
      gl_Position = (worldViewProjection * vec4(position, 1.)).xyww;
    }`,
  fragmentSource: `${atmosphere}
    varying vec3 ray;
    void main() {
      vec3 dir = normalize(ray);
      float h = max(0., dir.y);
      vec3 delta = dir - sun;
      float d2 = dot(delta, delta);
      vec3 sky = air(dir, d2);

      // Stereographic projection keeps stars fixed to the sky across box faces.
      float night = (1. - smoothstep(-.16, .04, sun.y)) * (1. - wet);
      if (night > 0.) {
        float stars = texture2D(weatherMap, dir.xz * 4. / (1. + h)).a;
        sky += vec3(.72, .83, 1.) * stars * night * smoothstep(.055, .32, h);
      }

      float disk = 1. - smoothstep(.00016, .00027, d2);
      float glare = .44 / (1. + 960. * d2);
      float direct = smoothstep(.04, .6, daylight) * smoothstep(0., .022, h);
      sky += (disk * vec3(1., .96, .78) + glare * sunlight()) * direct;

      // Two drifting scales and a short sample towards the light approximate
      // self-shadowing without marching through a cloud volume.
      vec2 uv = cloudUV(dir);
      vec2 detailUV = mat2(2.4, 1.8, -1.8, 2.4) * uv + vec2(.2, time * .0011);
      float mass = texture2D(weatherMap, uv).b;
      float detail = texture2D(weatherMap, detailUV).b;
      float density = mix(mass, detail, .29);
      float towardsSun = texture2D(weatherMap, uv + sun.xz * .042).b;
      float edge = clamp(.46 + 3.2 * (mass - towardsSun), 0., 1.);
      float threshold = .54 - .175 * wet;
      float cover = smoothstep(threshold, threshold + .105, density);
      float haze = smoothstep(.012, .15, h);
      vec3 cloud = cloudColour(density, edge + .22 * daylight);
      cloud += sunlight() * daylight * (.09 + .34 / (1. + 18. * d2)) * edge;
      float transmission = .95 - .6 * direct / (1. + 230. * d2);
      sky = mix(sky, cloud, cover * haze * transmission);

      // Sub-LSB dither prevents banding in the night gradient.
      float grain = fract(52.982 * fract(dot(gl_FragCoord.xy, vec2(.06711, .00584))));
      gl_FragColor = vec4(sky + (grain - .5) / 255., 1.);
    }`,
};

export const waterShader = {
  vertexSource: `
    precision highp float;
    attribute vec3 position;
    uniform mat4 world, worldViewProjection;
    varying vec3 worldPos;
    void main() {
      worldPos = (world * vec4(position, 1.)).xyz;
      gl_Position = worldViewProjection * vec4(position, 1.);
    }`,
  fragmentSource: `${atmosphere}
    varying vec3 worldPos;
    uniform vec3 cameraPosition;
    #ifdef FOG
      uniform vec4 vFogInfos;
      uniform vec3 vFogColor;
    #endif

    vec2 slope(vec2 uv) {
      return texture2D(weatherMap, uv).rg - vec2(128. / 255.);
    }

    void main() {
      vec3 toEye = cameraPosition - worldPos;
      vec3 viewDir = normalize(toEye);
      vec2 p = worldPos.xz;
      mat2 turn = mat2(.8, .6, -.6, .8);
      vec2 swell = slope(p * vec2(.009, .017) + time * vec2(.006, -.012));
      vec2 waves = slope(turn * p * .042 - time * vec2(.014, .022)) * turn;
      vec2 ripples = slope(p * vec2(.086, .16) + time * vec2(-.032, .046));
      vec2 tilt = (swell * .26 + waves * .22 + ripples * .14) * (1. + .65 * wet);
      vec3 normal = normalize(vec3(tilt.x, 1., tilt.y));
      float grazing = 1. - clamp(dot(viewDir, normal), 0., 1.);
      float fresnel = .022 + .978 * grazing * grazing * grazing * grazing * grazing;

      vec3 reflected = reflect(-viewDir, normal);
      reflected.y = abs(reflected.y);
      vec3 delta = reflected - sun;
      vec3 sky = air(reflected, dot(delta, delta));
      float density = texture2D(weatherMap, cloudUV(reflected)).b;
      float cloud = smoothstep(.52 - .17 * wet, .72 - .17 * wet, density);
      sky = mix(sky, cloudColour(density, .64), .65 * cloud);
      vec3 deep = vec3(.015, .048, .095) + horizon * vec3(.045, .41, .43);
      deep *= 1. - .32 * wet + .35 * swell.y;
      vec3 water = mix(deep, sky * vec3(.82, .93, .97), fresnel);

      // A narrow glint and a softer, vertically elongated path on rough water.
      float across = dot(delta.xz, delta.xz);
      float along = delta.y * delta.y;
      float glint = exp2(-1300. * across - 460. * along);
      float path = exp2(-130. * across - 22. * along);
      float strength = daylight * smoothstep(0., .06, sun.y) * (1. - .62 * wet);
      water += sunlight() * strength * (.94 * glint + .31 * path);

      #ifdef FOG
        float fog = (length(toEye) - vFogInfos.y) / (vFogInfos.z - vFogInfos.y);
        water = mix(water, vFogColor, clamp(fog, 0., 1.));
      #endif
      gl_FragColor = vec4(water, 1.);
    }`,
};
