import type { VehicleConfig } from '../types/vehicle.ts';

export const supra = {
  id: 'supra',
  name: 'Toyota Supra MK4',
  class: 'A',
  drivetrain: 'RWD',
  horsepower: 380,
  price: 22000,
  physics: {
    mass: 1550,
    width: 1.81,
    length: 4.52,
    acceleration: 8,
    braking: 10.1,
    topSpeed: 250 / 3.6,
    reverseSpeed: 12,
    steeringRate: 1.35,
    steeringResponse: 5,
    grip: 1,
    lateralDamping: 4.4,
    handbrakeGrip: 0.25,
  },
} as const satisfies VehicleConfig;
