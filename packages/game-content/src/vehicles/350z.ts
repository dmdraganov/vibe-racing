import type { VehicleConfig } from '../types/vehicle.ts';

export const nissan350z = {
  id: '350z',
  name: 'Nissan 350Z',
  class: 'B',
  drivetrain: 'RWD',
  horsepower: 285,
  price: 10000,
  physics: {
    mass: 1500,
    width: 1.82,
    length: 4.31,
    acceleration: 6.7,
    braking: 9.6,
    topSpeed: 210 / 3.6,
    reverseSpeed: 12,
    steeringRate: 1.55,
    steeringResponse: 5,
    grip: 0.98,
    lateralDamping: 4,
    handbrakeGrip: 0.2,
  },
} as const satisfies VehicleConfig;
