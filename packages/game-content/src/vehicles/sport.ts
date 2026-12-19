import type { TestVehicleConfig } from '../types/vehicle.ts';

export const sport = {
  id: 'sport',
  name: 'Falcon GT',
  physics: {
    mass: 1200,
    engineForce: 8000,
    brakeForce: 4000,
    maxSteeringAngle: 0.6,
    grip: 1.4,
  },
} satisfies TestVehicleConfig;
