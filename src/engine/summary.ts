import { sumCounts } from '@/domain/beds';
import { worst } from '@/domain/status';
import type { Severity, Status, WardCounts } from '@/domain/types';
import type { SubsystemSummary, TwinEngine } from './engine';

/** Overview cards for the electrical system, derived from model state. */
export function electricalSummaries(t: TwinEngine): SubsystemSummary[] {
  const e = t.elec.s;
  const cfg = t.elec.cfg;
  const gens = e.gens;
  const genStatus: Status = gens.some((g) => g.st === 'FAULT') ? 'critical' : gens.some((g) => g.st === 'UNAVAILABLE') ? 'warning' : 'normal';
  const ready = gens.filter((g) => g.st === 'READY').length;
  const ups = e.ups;
  const upsStatus: Status = ups.some((u) => u.mode === 'DEPLETED' || u.mode === 'SHUTDOWN') ? 'critical' : ups.some((u) => u.mode === 'BATTERY' || u.mode === 'BYPASS' || u.soc < 50) ? 'warning' : 'normal';
  const ats = e.ats;
  const atsStatus: Status = ats.some((a) => a.st === 'FAIL') ? 'critical' : ats.some((a) => a.st !== 'ON_NORMAL') ? 'warning' : 'normal';
  const txLoad = Math.max(...cfg.transformers.map((x) => t.tel.num(`${x.id}.loading`) || 0));
  const txStale = cfg.transformers.some((x) => t.tel.silenced.has(x.id));
  return [
    { id: 'grid', label: 'National grid supply', route: '/electrical', status: e.grid ? 'normal' : 'critical', detail: e.grid ? `${Math.round(e.gridKw)} kW import` : 'Supply lost', assetIds: ['GRID'] },
    { id: 'tx', label: 'Transformers', route: '/electrical', status: txStale ? 'unknown' : !e.grid ? 'offline' : txLoad > 85 ? 'warning' : 'normal', detail: txStale ? 'Not reporting (stale)' : e.grid ? `${Math.round(txLoad)}% loaded` : 'De-energised', assetIds: cfg.transformers.map((x) => x.id) },
    { id: 'mlvs', label: 'Main LV switchboard', route: '/electrical', status: !e.live['MLVS-A'] || !e.live['MLVS-B'] ? 'critical' : e.breakers['Q-BC'] ? 'warning' : 'normal', detail: !e.live['MLVS-A'] && !e.live['MLVS-B'] ? 'Dead' : e.breakers['Q-BC'] ? 'On one transformer, coupler closed' : 'Both sections energised from grid', assetIds: ['MLVS-A', 'MLVS-B', 'NE-DB'] },
    { id: 'gen', label: 'Generator sets', route: '/electrical', status: genStatus, detail: ready ? `${ready}/${gens.length} on load, ${Math.round((e.genKw / Math.max(1, e.genCapKw)) * 100)}%` : gens.map((g) => g.st.toLowerCase()).join(', '), assetIds: gens.map((g) => g.id) },
    { id: 'ats', label: 'ATS units', route: '/electrical', status: atsStatus, detail: ats.map((a) => `${a.id} ${a.pos === 'N' ? 'normal' : a.pos === 'E' ? 'emergency' : 'neutral'}`).join(', '), assetIds: ats.map((a) => a.id) },
    { id: 'ups', label: 'UPS systems', route: '/electrical', status: upsStatus, detail: ups.map((u) => `${u.id} ${Math.round(u.soc)}%`).join(', '), assetIds: ups.map((u) => u.id) },
  ];
}

/** Overview card for bed capacity, from the bed alarms and counts. */
export function bedSummary(t: TwinEngine): SubsystemSummary {
  const { total } = hospitalBedTotals(t);
  const open = t.alarms.active().filter((a) => a.subsystem === 'beds');
  return { id: 'beds', label: 'Bed capacity', route: '/beds', status: alarmStatus(open), detail: `${total.available} available · ${Math.round(total.occupancyPct)}% occupied`, assetIds: [] };
}

export function allSummaries(t: TwinEngine): SubsystemSummary[] {
  return [...electricalSummaries(t), ...t.subsystems.flatMap((s) => s.summaries(t)), bedSummary(t)];
}

function alarmStatus(list: { severity: Severity }[]): Status {
  return worst(list.map((a) => (a.severity === 'critical' ? 'critical' : a.severity === 'warning' ? 'warning' : 'normal')));
}

/** The one site status shown everywhere: the worst of every active alarm and every system summary. */
export function siteStatus(t: TwinEngine, summaries = allSummaries(t)): Status {
  return worst([alarmStatus(t.alarms.active()), summaryStatus(summaries)]);
}

export function hospitalBedTotals(t: TwinEngine): { total: WardCounts; wards: { id: string; counts: WardCounts }[] } {
  const wards = t.beds.wards.map((w) => ({ id: w.id, counts: t.beds.wardCounts(w) }));
  return { total: sumCounts(wards.map((w) => w.counts)), wards };
}

export function summaryStatus(list: SubsystemSummary[]): Status {
  return worst(list.map((s) => s.status));
}
