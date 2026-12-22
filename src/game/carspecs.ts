export type CarType = 'sport' | 'sedan' | 'suv' | 'police' | 'taxi' | 'van' | 'bus' | 'ambulance' | 'firetruck' | 'boat' | 'moto';
export type DriveKind = 'FWD' | 'RWD' | 'AWD';
export interface CarSpec { len: number; wid: number; maxSpeed: number; accel: number; hp: number; mass: number; wheelR: number; drive: DriveKind; wheelbase: number; grip: number; gears: number; rpmMax: number; brakeG: number }
export const CAR_SPECS: Record<CarType, CarSpec> = {
  sport: { len: 4.5, wid: 1.95, maxSpeed: 58, accel: 24, hp: 1000, mass: 1.0, wheelR: 0.34, drive: 'RWD', wheelbase: 2.65, grip: 1.15, gears: 6, rpmMax: 8200, brakeG: 1.35 },
  sedan: { len: 4.8, wid: 1.85, maxSpeed: 40, accel: 14, hp: 900, mass: 1.1, wheelR: 0.33, drive: 'FWD', wheelbase: 2.75, grip: 0.96, gears: 5, rpmMax: 6500, brakeG: 1.15 },
  suv: { len: 4.9, wid: 2.0, maxSpeed: 38, accel: 14, hp: 1100, mass: 1.4, wheelR: 0.4, drive: 'AWD', wheelbase: 2.85, grip: 0.93, gears: 6, rpmMax: 6200, brakeG: 1.12 },
  police: { len: 4.8, wid: 1.9, maxSpeed: 50, accel: 19, hp: 1000, mass: 1.2, wheelR: 0.34, drive: 'RWD', wheelbase: 2.85, grip: 1.06, gears: 6, rpmMax: 6800, brakeG: 1.25 },
  taxi: { len: 4.8, wid: 1.85, maxSpeed: 38, accel: 14, hp: 900, mass: 1.1, wheelR: 0.33, drive: 'FWD', wheelbase: 2.75, grip: 0.96, gears: 5, rpmMax: 6200, brakeG: 1.1 },
  van: { len: 5.4, wid: 2.1, maxSpeed: 31, accel: 10, hp: 1100, mass: 1.8, wheelR: 0.37, drive: 'FWD', wheelbase: 3.2, grip: 0.88, gears: 6, rpmMax: 4200, brakeG: 1.0 },
  bus: { len: 10.2, wid: 2.55, maxSpeed: 27, accel: 7, hp: 2400, mass: 4.2, wheelR: 0.5, drive: 'RWD', wheelbase: 5.5, grip: 0.8, gears: 5, rpmMax: 2400, brakeG: 1.0 },
  ambulance: { len: 5.6, wid: 2.1, maxSpeed: 44, accel: 15, hp: 1100, mass: 1.8, wheelR: 0.37, drive: 'FWD', wheelbase: 3.4, grip: 0.9, gears: 6, rpmMax: 4200, brakeG: 1.1 },
  firetruck: { len: 7.2, wid: 2.5, maxSpeed: 38, accel: 11, hp: 1600, mass: 2.6, wheelR: 0.5, drive: 'RWD', wheelbase: 4.0, grip: 0.85, gears: 6, rpmMax: 2800, brakeG: 1.0 },
  boat: { len: 7.4, wid: 2.5, maxSpeed: 36, accel: 13, hp: 800, mass: 1.4, wheelR: 0.3, drive: 'RWD', wheelbase: 3.4, grip: 1.0, gears: 3, rpmMax: 6000, brakeG: 1.0 },
  moto: { len: 2.15, wid: 0.62, maxSpeed: 62, accel: 34, hp: 420, mass: 0.45, wheelR: 0.31, drive: 'RWD', wheelbase: 1.42, grip: 1.15, gears: 6, rpmMax: 11000, brakeG: 1.4 },
};
