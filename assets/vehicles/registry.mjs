export const limits = [40_000, 16_000, 6_000, 2_000];

// Keep source-specific corrections here. Each wheel profile supplies the
// same spoke section to the geometry builder and the distant texture bake.
const profiles = {
  '370z': {
    source: 'Nissan-370Z.glb',
    bakeCavities: true,
    windshieldGap: [0, 0.003, 0.009, 0.017],
    // Mean multipliers of the grayscale maps in the source.
    trim: new Map([
      ['Carbon bonnet', [0.43, 0.72]],
      ['Sport rubber', [0.605, 0.808]],
      ['Brushed alloy', [0.61, 0.745]],
      ['Forged gunmetal', [0.755, 0.788]],
    ]),
    wheel: {
      scale: 1.06,
      count: 8,
      spoke(angle, v, bow) {
        return [
          angle + 0.17 + 0.023 * bow,
          0.028 - 0.008 * bow + 0.008 * Math.exp(-(((v - 0.17) / 0.13) ** 2)),
          0.071 + 0.044 * Math.max(0, Math.min(1, (v - 0.09) / 0.79)) ** 0.57,
          0.011,
        ];
      },
    },
  },
  mx5: {
    source: 'Mazda-MX5-ND.glb',
    bakeCavities: false,
    // The base factor compensates for the tile, roughness is in G.
    trim: new Map([
      ['Carbon splitter', [0.43, 0.27]],
      ['Anthracite hide', [0.615, 0.59]],
    ]),
    wheel: {
      scale: 0.349 / 0.341,
      count: 10,
      spoke(angle, v, bow) {
        return [
          angle + 0.028 * bow,
          0.018 - 0.006 * bow,
          0.064 + 0.042 * Math.sin(v * 2),
          0.014,
        ];
      },
    },
  },
};

export const vehicleIds = Object.keys(profiles);

export function vehicleProfile(id) {
  if (!Object.hasOwn(profiles, id))
    throw new Error(`Unknown vehicle profile: ${id}`);
  const profile = profiles[id];
  return {
    ...profile,
    id,
    files: limits.map((_, level) => `${id}-lod${level}.glb`),
  };
}
