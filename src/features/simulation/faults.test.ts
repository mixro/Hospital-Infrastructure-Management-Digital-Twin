import { describe, expect, it } from 'vitest';
import { ASSETS } from '@/seed/assets';
import { SCENARIOS } from '@/seed/scenarios';
import { EXTRA_FAULTS, groupScenarios } from './faults';

const assets = new Map(ASSETS.map((a) => [a.id, a]));

describe('Simulation Center choices', () => {
  it('lists every visible scenario exactly once, grid failures first', () => {
    const groups = groupScenarios(SCENARIOS, assets);
    const ids = groups.flatMap((g) => g.scenarios.map((s) => s.id));
    expect([...ids].sort()).toEqual(SCENARIOS.filter((s) => !s.hidden).map((s) => s.id).sort());
    expect(groups[0].group).toBe('grid');
    const groupOf = (id: string) => groups.find((g) => g.scenarios.some((s) => s.id === id))?.group;
    expect(groupOf('chiller-trip')).toBe('hvac');
    expect(groupOf('gas-leak-icu')).toBe('medical_gas');
    expect(groupOf('water-mains-loss')).toBe('water');
    expect(groupOf('fire-drill')).toBe('fire');
    expect(groupOf('feeder-fault')).toBe('electrical');
  });

  it('files each extra fault under the system that owns the equipment', () => {
    for (const g of EXTRA_FAULTS)
      for (const f of g.faults) {
        const owner = assets.get(f.target)?.subsystem;
        if (owner) expect(`${f.target}: ${g.system}`).toBe(`${f.target}: ${owner}`);
      }
  });
});
