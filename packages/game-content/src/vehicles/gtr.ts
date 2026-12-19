import type { VehicleConfig } from '../types/vehicle.ts';

export const gtr = {
  id: 'gtr',
  name: 'Nissan GT-R R35',
  class: 'S',
  drivetrain: 'AWD',
  horsepower: 550,
  price: 35000,
  physics: {
    mass: 1750,
    width: 1.9,
    length: 4.65,
    acceleration: 9.8,
    braking: 10.8,
    topSpeed: 275 / 3.6,
    reverseSpeed: 12,
    steeringRate: 1.3,
    steeringResponse: 5,
    grip: 1.12,
    lateralDamping: 6,
    handbrakeGrip: 0.4,
  },
} as const satisfies VehicleConfig;
