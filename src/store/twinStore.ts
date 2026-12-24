import { ASSETS } from '@/seed/assets';
import { create } from 'zustand';
import type { DemoUser, Role } from '@/domain/types';
import { TwinEngine } from '@/engine/engine';
import { createSubsystems } from '@/engine/subsystems';
import { ELECTRICAL } from '@/seed/electrical';
import { DEPARTMENTS, WARDS } from '@/seed/hospital';
import { SEED } from '@/seed/scenarios';
import { SimulatedSource } from '@/source/SimulatedSource';
import type { Command, CommandResult, TwinSource } from '@/source/TwinSource';

/** The twin starts a few simulated minutes ago, so trends already have a history when the page opens. */
const WARM_UP_S = 300;
const engine = new TwinEngine({
  seed: SEED,
  epochMs: Date.now() - WARM_UP_S * 1000,
  tzOffsetMin: -new Date().getTimezoneOffset(),
  electrical: ELECTRICAL,
  wards: WARDS,
  departments: DEPARTMENTS,
  subsystems: createSubsystems(),
  assets: ASSETS,
});

engine.runUntil(() => false, WARM_UP_S);

export const source: TwinSource = new SimulatedSource(engine);

export const DEMO_USERS: Record<Role, DemoUser> = {
  admin: { id: 'U-ADM', name: 'A. Admin (demo)', role: 'admin' },
  engineer: { id: 'U-ENG', name: 'E. Engineer (demo)', role: 'engineer' },
  facility_manager: { id: 'U-FAC', name: 'F. Manager (demo)', role: 'facility_manager' },
  ward_manager: { id: 'U-WRD', name: 'W. Manager (demo)', role: 'ward_manager' },
  viewer: { id: 'U-VIEW', name: 'V. Viewer (demo)', role: 'viewer' },
};

const browserTz = (() => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
})();

function load<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
}
function save(key: string, v: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* storage unavailable */
  }
}

interface TwinStore {
  version: number;
  role: Role;
  tz: string;
  theme: 'dark' | 'light';
  toast: { text: string; tone: 'ok' | 'error' } | null;
  setRole(r: Role): void;
  setTz(tz: string): void;
  setTheme(t: 'dark' | 'light'): void;
  run(cmd: Command): CommandResult;
  showToast(text: string, tone?: 'ok' | 'error'): void;
}

export const useTwinStore = create<TwinStore>((set, get) => ({
  version: 0,
  role: load<Role>('twin.role', 'engineer'),
  tz: load<string>('twin.tz', browserTz),
  theme: load<'dark' | 'light'>('twin.theme', 'dark'),
  toast: null,
  setRole: (role) => {
    save('twin.role', role);
    set({ role });
  },
  setTz: (tz) => {
    save('twin.tz', tz);
    set({ tz });
  },
  setTheme: (theme) => {
    save('twin.theme', theme);
    set({ theme });
  },
  run: (cmd) => {
    const res = source.command(cmd, DEMO_USERS[get().role]);
    if (!res.ok) get().showToast(res.error, 'error');
    set((s) => ({ version: s.version + 1 }));
    return res;
  },
  showToast: (text, tone = 'ok') => {
    set({ toast: { text, tone } });
    setTimeout(() => {
      if (get().toast?.text === text) set({ toast: null });
    }, 4000);
  },
}));

source.subscribe(() => useTwinStore.setState((s) => ({ version: s.version + 1 })));

/** Subscribe a component to twin updates; returns the engine and a version for memo keys. */
export function useTwin() {
  const v = useTwinStore((s) => s.version);
  return { twin: source.twin, v };
}

export function useUser(): DemoUser {
  const role = useTwinStore((s) => s.role);
  return DEMO_USERS[role];
}
