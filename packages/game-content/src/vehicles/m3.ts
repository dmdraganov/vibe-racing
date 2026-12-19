import type { VehicleConfig } from '../types/vehicle.ts';

export const m3 = {
  id: 'm3',
  name: 'BMW M3 E46',
  class: 'B',
  drivetrain: 'RWD',
  horsepower: 340,
  price: 12000,
  physics: {
    mass: 1500,
    width: 1.78,
    length: 4.49,
    acceleration: 7.4,
    braking: 10,
    topSpeed: 225 / 3.6,
    reverseSpeed: 12,
    steeringRate: 1.5,
    steeringResponse: 5,
    grip: 1.03,
    lateralDamping: 4.8,
    handbrakeGrip: 0.25,
  },
} as const satisfies VehicleConfig;
