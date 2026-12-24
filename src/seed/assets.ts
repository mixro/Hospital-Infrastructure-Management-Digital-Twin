import type { Asset } from '@/domain/types';
import { ELECTRICAL_ASSETS } from './electrical';
import { SERVICE_ASSETS } from './services';
import { SUBSYSTEM_ASSETS } from './subsystemAssets';

/** Unified asset register: every module reads assets from here by stable ID. */
export const ASSETS: Asset[] = [...ELECTRICAL_ASSETS, ...SUBSYSTEM_ASSETS, ...SERVICE_ASSETS];
export const assetById = new Map(ASSETS.map((a) => [a.id, a]));
