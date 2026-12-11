/**
 * View-layout preferences: which sections are collapsed on each page, whether the
 * sidebar is collapsed, and page-specific wide views. Saved in this browser only.
 */
import { create } from 'zustand';

const KEY = 'twin.layout.v1';

interface Saved {
  collapsed: Record<string, boolean>;
  sidebar: boolean;
  wide: Record<string, boolean>;
}

function load(): Saved {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Saved>;
    return { collapsed: v.collapsed ?? {}, sidebar: !!v.sidebar, wide: v.wide ?? {} };
  } catch {
    return { collapsed: {}, sidebar: false, wide: {} };
  }
}

interface LayoutState extends Saved {
  setCollapsed: (key: string, c: boolean) => void;
  setMany: (keys: string[], c: boolean) => void;
  toggleSidebar: () => void;
  setWide: (page: string, w: boolean) => void;
}

export const useLayout = create<LayoutState>((set, get) => {
  const save = () => {
    const { collapsed, sidebar, wide } = get();
    try {
      localStorage.setItem(KEY, JSON.stringify({ collapsed, sidebar, wide }));
    } catch {
      /* storage may be unavailable (private mode); preferences then last for the session */
    }
  };
  return {
    ...load(),
    setCollapsed: (key, c) => {
      set((s) => ({ collapsed: { ...s.collapsed, [key]: c } }));
      save();
    },
    setMany: (keys, c) => {
      set((s) => ({ collapsed: { ...s.collapsed, ...Object.fromEntries(keys.map((k) => [k, c])) } }));
      save();
    },
    toggleSidebar: () => {
      set((s) => ({ sidebar: !s.sidebar }));
      save();
    },
    setWide: (page, w) => {
      set((s) => ({ wide: { ...s.wide, [page]: w } }));
      save();
    },
  };
});

/** Collapsible sections currently on screen, by page path, so a page can collapse or expand them all. */
const mounted = new Map<string, Map<string, number>>();
export function registerSection(page: string, key: string): () => void {
  const m = mounted.get(page) ?? new Map<string, number>();
  mounted.set(page, m);
  m.set(key, (m.get(key) ?? 0) + 1);
  return () => {
    const n = (m.get(key) ?? 1) - 1;
    if (n <= 0) m.delete(key);
    else m.set(key, n);
  };
}
export function sectionsOn(page: string): string[] {
  return [...(mounted.get(page)?.keys() ?? [])];
}
