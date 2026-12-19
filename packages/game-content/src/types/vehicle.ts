interface VehicleBase {
  id: string;
  name: string;
  model?: `/assets/vehicles/${string}.glb`;
}

export interface VehicleConfig extends VehicleBase {
  class: 'C' | 'B' | 'A' | 'S';
  drivetrain: 'RWD' | 'AWD';
  horsepower: number;
  price: number;
  physics: VehicleHandling;
}

export interface TestVehicleConfig extends VehicleBase {
  physics: {
    mass: number;
    engineForce: number;
    brakeForce: number;
    maxSteeringAngle: number;
    grip: number;
  };
}

export interface VehicleHandling {
  mass: number;
  width: number;
  length: number;
  acceleration: number;
  braking: number;
  topSpeed: number;
  reverseSpeed: number;
  steeringRate: number;
  steeringResponse: number;
  grip: number;
  lateralDamping: number;
  handbrakeGrip: number;
}

export interface NitroConfig {
  capacity: number;
  burnRate: number;
  rechargeRate: number;
  rechargeDelay: number;
  minimumSpeed: number;
  accelerationMultiplier: number;
  speedMultiplier: number;
}
