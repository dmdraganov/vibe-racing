import type { VehicleConfig } from '../types/vehicle.ts';

export const mx5 = {
  id: 'mx5',
  name: 'Mazda MX-5 NA',
  class: 'C',
  drivetrain: 'RWD',
  horsepower: 135,
  price: 0,
  physics: {
    mass: 980,
    width: 1.68,
    length: 3.95,
    acceleration: 5.2,
    braking: 9,
    topSpeed: 170 / 3.6,
    reverseSpeed: 12,
    steeringRate: 1.7,
    steeringResponse: 5,
    grip: 1,
    lateralDamping: 5.4,
    handbrakeGrip: 0.3,
  },
} as const satisfies VehicleConfig;
