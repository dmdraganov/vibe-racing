import type { VehicleConfig } from '../types/vehicle.ts';

export const nissan370z = {
  id: '370z',
  model: '/assets/vehicles/370z/370z-lod0.glb',
  name: 'Nissan 370Z',
  class: 'B',
  drivetrain: 'RWD',
  horsepower: 328,
  price: 10000,
  physics: {
    mass: 1496,
    width: 1.845,
    length: 4.265,
    acceleration: 7.2,
    braking: 9.8,
    topSpeed: 250 / 3.6,
    reverseSpeed: 12,
    steeringRate: 1.55,
    steeringResponse: 5,
    grip: 0.98,
    lateralDamping: 4,
    handbrakeGrip: 0.2,
  },
} as const satisfies VehicleConfig;
