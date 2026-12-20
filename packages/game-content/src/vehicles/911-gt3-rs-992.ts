import type { VehicleConfig } from '../types/vehicle.ts';

export const porsche911Gt3Rs = {
  id: '911-gt3-rs-992',
  name: 'Porsche 911 GT3 RS 992',
  class: 'S',
  drivetrain: 'RWD',
  horsepower: 525,
  price: 45000,
  physics: {
    mass: 1450,
    width: 1.9,
    length: 4.572,
    acceleration: 11.1,
    braking: 11.6,
    topSpeed: 296 / 3.6,
    reverseSpeed: 12,
    steeringRate: 1.6,
    steeringResponse: 5,
    grip: 1.15,
    lateralDamping: 6.4,
    handbrakeGrip: 0.35,
  },
} as const satisfies VehicleConfig;
