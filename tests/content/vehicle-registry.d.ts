declare module '*/assets/vehicles/registry.mjs' {
  export const vehicleIds: readonly string[];
  export function vehicleProfile(id: string): {
    source: string;
    files: readonly string[];
    wheel: {
      count: number;
      scale: number;
      spoke: (angle: number, radiusRatio: number, bow: number) => number[];
    };
  };
}
