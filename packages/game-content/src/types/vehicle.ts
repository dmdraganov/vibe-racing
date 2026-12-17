export interface VehicleConfig {
  id: string;
  name: string;
  model?: `/assets/vehicles/${string}.glb`;
  physics: {
    mass: number;
    engineForce: number;
    brakeForce: number;
    maxSteeringAngle: number;
    grip: number;
  };
}
