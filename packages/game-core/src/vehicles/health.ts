export const fullVehicleHp = 100;

export function clampVehicleHp(hp: number) {
  return Math.max(0, Math.min(fullVehicleHp, Math.round(hp)));
}
