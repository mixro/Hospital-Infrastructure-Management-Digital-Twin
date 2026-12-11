import type { ThreeEvent } from '@react-three/fiber';
import { createContext, useContext, type RefObject } from 'react';

/** All HTML labels render into one stable layer, which avoids drei's unmount race when labels toggle. */
export const LabelLayer = createContext<RefObject<HTMLDivElement | null> | null>(null);
export function useLabelPortal() {
  return useContext(LabelLayer) as RefObject<HTMLElement> | undefined;
}

export const reducedMotion = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export function stop(e: ThreeEvent<MouseEvent>) {
  e.stopPropagation();
}

/** Floor slab thickness, in world units. */
export const SLAB = 0.1;
