import type { VehicleConfig } from '../types/vehicle.ts';

export const m3G80 = {
  id: 'm3-g80',
  name: 'BMW M3 G80',
  class: 'A',
  drivetrain: 'RWD',
  horsepower: 510,
  price: 22000,
  physics: {
    mass: 1730,
    width: 1.903,
    length: 4.794,
    acceleration: 9.6,
    braking: 10.6,
    topSpeed: 250 / 3.6,
    reverseSpeed: 12,
    steeringRate: 1.5,
    steeringResponse: 5,
    grip: 1.06,
    lateralDamping: 5.1,
    handbrakeGrip: 0.25,
  },
} as const satisfies VehicleConfig;
