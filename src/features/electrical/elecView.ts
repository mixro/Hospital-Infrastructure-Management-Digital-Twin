/** View helpers that derive display state from the electrical model. */
import type { ElecNode, Id } from '@/domain/types';
import type { TwinEngine } from '@/engine/engine';
import type { Tone } from '@/ui';

export function nodeTone(t: TwinEngine, n: ElecNode): Tone {
  const s = t.elec.s;
  switch (n.kind) {
    case 'grid':
      return s.grid ? 'ok' : 'crit';
    case 'generator': {
      const g = s.gens.find((x) => x.id === n.id)!;
      if (g.st === 'READY') return 'ok';
      if (g.st === 'FAULT') return 'crit';
      if (g.st === 'UNAVAILABLE') return 'warn';
      if (g.st === 'STANDBY') return 'off';
      return 'sim';
    }
    case 'ats': {
      const a = s.ats.find((x) => x.id === n.id)!;
      return a.st === 'FAIL' ? 'crit' : a.st === 'ON_NORMAL' ? 'ok' : a.st === 'ON_EMERGENCY' ? 'sim' : 'warn';
    }
    case 'ups': {
      const u = s.ups.find((x) => x.id === n.id)!;
      return u.mode === 'DEPLETED' || u.mode === 'SHUTDOWN' ? 'crit' : u.mode === 'BATTERY' || u.mode === 'BYPASS' ? 'warn' : 'ok';
    }
    case 'transformer':
      if (t.tel.silenced.has(n.id)) return 'off';
      return s.live[n.id] ? 'ok' : 'off';
    default:
      return s.live[n.id] ? 'ok' : 'crit';
  }
}

/** Trace the current supply path from a node back to its source. */
export function sourcePath(t: TwinEngine, id: Id): { path: string[]; live: boolean } {
  const g = t.elec.g;
  const s = t.elec.s;
  const path: string[] = [];
  let cur: Id | undefined = id;
  let guard = 0;
  while (cur && guard++ < 40) {
    const n: ElecNode = g.byId.get(cur)!;
    path.unshift(n.kind === 'load' ? n.name : n.id);
    if (n.kind === 'ups' && !s.ups.find((u) => u.id === n.id)!.inputLive && s.live[n.id]) {
      path.unshift('battery');
      break;
    }
    const ps: { from: Id; role?: 'normal' | 'emergency' }[] = g.parents.get(cur)!;
    if (!ps.length) break;
    let next: { from: Id; role?: 'normal' | 'emergency' } | undefined = ps.find((p) => s.live[p.from]);
    if (n.kind === 'ats') {
      const a = s.ats.find((x) => x.id === n.id)!;
      const role: 'normal' | 'emergency' = a.pos === 'E' ? 'emergency' : 'normal';
      next = ps.find((p) => p.role === role);
    }
    cur = (next ?? ps[0]).from;
  }
  return { path, live: !!s.live[id] };
}

export function genLoadPct(t: TwinEngine, id: Id) {
  const g = t.elec.s.gens.find((x) => x.id === id)!;
  const spec = t.elec.genSpec(id);
  return (g.kw / (spec.kva * spec.pf)) * 100;
}

export const GEN_STATE_LABEL: Record<string, string> = {
  STANDBY: 'Standby',
  CRANKING: 'Cranking',
  RAMPING: 'Starting',
  STABILISING: 'Stabilising',
  READY: 'Running on load',
  COOLDOWN: 'Cooldown',
  FAULT: 'Fault',
  UNAVAILABLE: 'Unavailable',
};

export const ATS_STATE_LABEL: Record<string, string> = {
  ON_NORMAL: 'On normal',
  LOSS_TIMING: 'Confirming loss',
  AWAIT_EMERGENCY: 'Waiting for emergency source',
  TRANSFER_TIMING: 'Transfer delay',
  NEUTRAL_TO_E: 'Neutral (to emergency)',
  ON_EMERGENCY: 'On emergency',
  RETRANSFER_TIMING: 'Retransfer delay',
  NEUTRAL_TO_N: 'Neutral (to normal)',
  FAIL: 'Failed to transfer',
};

export const UPS_MODE_LABEL: Record<string, string> = {
  NORMAL: 'Online',
  CHARGING: 'Online, charging',
  BATTERY: 'On battery',
  BYPASS: 'Static bypass',
  DEPLETED: 'Battery exhausted',
  SHUTDOWN: 'Shut down',
};
