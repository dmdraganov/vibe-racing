import type { VehicleConfig } from '../types/vehicle.ts';

export const mx5 = {
  id: 'mx5',
  name: 'Mazda MX-5 ND',
  model: '/assets/vehicles/mx5/mx5-lod0.glb',
  class: 'C',
  drivetrain: 'RWD',
  horsepower: 184,
  price: 0,
  physics: {
    mass: 1050,
    width: 1.735,
    length: 4.073,
    acceleration: 6.27,
    braking: 9,
    topSpeed: 219 / 3.6,
    reverseSpeed: 12,
    steeringRate: 1.7,
    steeringResponse: 5,
    grip: 1,
    lateralDamping: 5.4,
    handbrakeGrip: 0.3,
  },
} as const satisfies VehicleConfig;
