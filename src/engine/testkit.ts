import { ASSETS } from '@/seed/assets';
import { ELECTRICAL } from '@/seed/electrical';
import { DEPARTMENTS, WARDS } from '@/seed/hospital';
import { SEED } from '@/seed/scenarios';
import { TwinEngine, type SubsystemModel } from './engine';

export const EPOCH = Date.UTC(2026, 0, 15, 8, 0, 0);

export function makeEngine(subsystems: SubsystemModel[] = []) {
  return new TwinEngine({ seed: SEED, epochMs: EPOCH, electrical: ELECTRICAL, wards: WARDS, departments: DEPARTMENTS, subsystems, assets: ASSETS });
}
