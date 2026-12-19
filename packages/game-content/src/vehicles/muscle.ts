import type { TestVehicleConfig } from '../types/vehicle.ts';

export const muscle = {
  id: 'muscle',
  name: 'Bison V8',
  physics: {
    mass: 1600,
    engineForce: 9600,
    brakeForce: 4900,
    maxSteeringAngle: 0.5,
    grip: 1.1,
  },
} satisfies TestVehicleConfig;
