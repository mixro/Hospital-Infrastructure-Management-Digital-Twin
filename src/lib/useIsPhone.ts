import { useSyncExternalStore } from 'react';

/** Below Tailwind's `md` breakpoint. */
const query = window.matchMedia('(max-width: 767.98px)');

function subscribe(onChange: () => void) {
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

/** True on phone-width screens, for layouts whose reading order (not just styling) differs there. */
export function useIsPhone(): boolean {
  return useSyncExternalStore(subscribe, () => query.matches);
}
