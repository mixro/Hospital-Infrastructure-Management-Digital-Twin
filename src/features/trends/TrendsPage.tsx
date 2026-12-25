import { Plus, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { TelemetryPoint } from '@/domain/types';
import { downloadText, fmtNum, toCsv } from '@/lib/format';
import { assetById } from '@/seed/assets';
import { useTwin } from '@/store/twinStore';
import { Btn, Empty, inputCls, PageHeader, Panel, SimBadge, Value } from '@/ui';
import { SERIES_COLORS, TrendChart } from '@/ui/charts';
import { SUBSYSTEM_LABEL } from '@/ui/icons';

const MAX = 8;
const WINDOWS = [
  { s: 300, label: '5 min' },
  { s: 900, label: '15 min' },
  { s: 1800, label: '30 min' },
];
/** Ready-made sets that show a cause and its effect together. */
const SETS: { name: string; points: string[] }[] = [
  { name: 'Theatre temperature control', points: ['AHU-THR.room', 'AHU-THR.room_sp', 'AHU-THR.supply', 'AHU-THR.clg_valve', 'AHU-THR.reheat'] },
  { name: 'Chilled water plant', points: ['CHW-PLANT.chws', 'CHW-PLANT.chwr', 'CHW-PLANT.load', 'CHW-PLANT.kw'] },
  { name: 'Power supply', points: ['GRID.kw', 'ESS-DB.kw', 'GEN-1.kw', 'UPS-1.soc'] },
  { name: 'Water storage', points: ['TK-1.level', 'TK-2.level', 'WM-1.flow', 'WZ-L4.pressure'] },
  { name: 'Gas pressures', points: ['MGZ-ICU.o2', 'MGZ-THR.air', 'MGZ-THR.sa7', 'MGZ-THR.n2o'] },
  { name: 'Gas plant', points: ['MA-1.receiver', 'FP-J.pressure'] },
  { name: 'Blood fridge', points: ['CS-BLD.air', 'CS-BLD.product', 'CS-BLD.sp'] },
  { name: 'IT server room', points: ['ITR-1.temp', 'ITR-1.rack', 'ITR-1.temp_sp', 'ITR-1.valve'] },
  { name: 'Energy by use', points: ['EMS-1.cooling', 'EMS-1.air', 'EMS-1.hot', 'EMS-1.light', 'EMS-1.medical'] },
  { name: 'Lift waiting time', points: ['LGC-1.avg_wait'] },
];

export default function TrendsPage() {
  const { twin } = useTwin();
  const [q, setQ] = useSearchParams();
  const [win, setWin] = useState(1800);
  const [find, setFind] = useState('');
  const known = (ids: string[]) => ids.filter((id) => twin.tel.points.has(id)).slice(0, MAX);
  const sel = known((q.get('points') ?? SETS[0].points.join()).split(',').filter(Boolean));
  const set = (ids: string[]) => setQ({ points: ids.join() }, { replace: true });
  // Colour belongs to the point's place in the list, so it is the same in the chart and the table.
  const color = (id: string) => SERIES_COLORS[sel.indexOf(id) % SERIES_COLORS.length];

  const all = useMemo(() => [...twin.tel.points.values()].filter((p) => typeof twin.tel.readings.get(p.id)?.value === 'number'), [twin]);
  const name = (p: TelemetryPoint) => `${assetById.get(p.assetId)?.name ?? p.assetId}: ${p.label.toLowerCase()}`;
  const words = find.toLowerCase().split(/\s+/).filter(Boolean);
  const hits = words.length ? all.filter((p) => !sel.includes(p.id) && words.every((w) => `${p.id} ${name(p)} ${p.unit} ${SUBSYSTEM_LABEL[assetById.get(p.assetId)?.subsystem ?? 'system']}`.toLowerCase().includes(w))).slice(0, 12) : [];

  // Different units never share an axis: each unit gets its own chart on the same time scale.
  const units = [...new Set(sel.map((id) => twin.tel.points.get(id)!.unit))];
  const stats = (id: string) => {
    const vs = (twin.tel.trends.get(id) ?? []).filter((s) => s.t >= twin.t - win).map((s) => s.v);
    return vs.length ? { min: Math.min(...vs), max: Math.max(...vs), avg: vs.reduce((a, b) => a + b, 0) / vs.length } : null;
  };
  const exportCsv = () => {
    const rows = new Map<number, Record<string, number>>();
    for (const id of sel) for (const s of twin.tel.trends.get(id) ?? []) if (s.t >= twin.t - win) rows.set(s.t, { ...rows.get(s.t), [id]: s.v });
    downloadText('trends-simulated.csv', toCsv([['time (UTC)', ...sel], ...[...rows].sort((a, b) => a[0] - b[0]).map(([t, r]) => [twin.iso(t), ...sel.map((id) => r[id])])]));
  };

  return (
    <div className="space-y-3">
      <PageHeader title="Trends" sub="Compare any readings over the last 30 minutes of simulated time. Put a cause and its effect side by side to see which moved first." right={<SimBadge />} />
      <div className="grid grid-cols-1 items-start gap-3 xl:grid-cols-[320px_minmax(0,1fr)]">
        <div className="min-w-0 space-y-3">
          <Panel title="Choose readings" right={`${sel.length} of ${MAX}`}>
            <input className={`${inputCls} w-full`} placeholder="Search, for example: ICU oxygen" aria-label="Search readings" value={find} onChange={(e) => setFind(e.target.value)} />
            {words.length > 0 && (
              <ul className="mt-2 max-h-[300px] overflow-auto rounded-md border border-line">
                {hits.length === 0 && <li className="p-2 text-[13px] text-mute">Nothing matches. Try an equipment name such as chiller or tank.</li>}
                {hits.map((p) => (
                  <li key={p.id} className="border-b border-line last:border-0">
                    <button disabled={sel.length >= MAX} className="flex w-full items-center gap-2 px-2 py-1.5 text-left text-[13px] hover:bg-panel-2 disabled:opacity-50" onClick={() => set([...sel, p.id])}>
                      <Plus size={14} className="shrink-0 text-acc" aria-hidden />
                      <span className="min-w-0">
                        {name(p)}
                        <span className="block font-mono text-[11.5px] text-faint">{p.id}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          <Panel title="Ready-made sets">
            <div className="flex flex-col gap-1">
              {SETS.map((s) => {
                const on = known(s.points).join() === sel.join();
                return (
                  <button key={s.name} aria-pressed={on} onClick={() => set(known(s.points))} className={`min-h-9 rounded-md border px-3 text-left text-[13.5px] ${on ? 'border-acc bg-acc/15' : 'border-line hover:border-line-2 hover:bg-panel-2'}`}>
                    {s.name}
                  </button>
                );
              })}
            </div>
          </Panel>
        </div>
        <div className="min-w-0 space-y-3">
          <Panel
            title="Chart"
            right={
              <>
                <span role="group" aria-label="Time window" className="flex overflow-hidden rounded-md border border-line-2">
                  {WINDOWS.map((w) => (
                    <button key={w.s} aria-pressed={win === w.s} onClick={() => setWin(w.s)} className={`min-h-8 px-2.5 text-[12.5px] ${win === w.s ? 'bg-acc/25 font-semibold text-ink' : 'text-mute hover:text-ink'}`}>
                      {w.label}
                    </button>
                  ))}
                </span>
                <Btn small onClick={exportCsv} disabled={!sel.length}>
                  Export CSV
                </Btn>
              </>
            }
          >
            {!sel.length && <Empty>Search for a reading or pick a ready-made set.</Empty>}
            {units.map((u) => (
              <div key={u} className="mb-3 last:mb-0">
                <div className="mb-1 text-[13px] text-mute">{u || 'no unit'}</div>
                <TrendChart legend={false} windowS={win} height={units.length > 2 ? 170 : 230} unit={u} series={sel.filter((id) => twin.tel.points.get(id)!.unit === u).map((id) => ({ pointId: id, label: name(twin.tel.points.get(id)!), color: color(id) }))} />
              </div>
            ))}
          </Panel>
          {sel.length > 0 && (
            <Panel title="Readings shown" pad={false}>
              <div className="overflow-x-auto">
                <table className="pin-first w-full min-w-[640px] text-[13px]">
                  <thead>
                    <tr className="border-b border-line text-left text-[12px] text-mute">
                      {['Reading', 'Now', 'Lowest', 'Average', 'Highest', ''].map((h) => (
                        <th key={h} className="px-3 py-1.5 font-medium">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {sel.map((id) => {
                      const p = twin.tel.points.get(id)!;
                      const s = stats(id);
                      const f = (x?: number) => (x === undefined ? '–' : fmtNum(x, Math.max(1, p.decimals)));
                      return (
                        <tr key={id} className="border-b border-line last:border-0">
                          <td className="px-3 py-1.5">
                            <span className="mr-2 inline-block h-1 w-5 rounded-sm align-middle" style={{ background: color(id) }} aria-hidden />
                            {name(p)} <span className="font-mono text-[11.5px] text-faint">{id}</span>
                          </td>
                          <td className="px-3 py-1.5">
                            <Value pointId={id} showSource={false} />
                          </td>
                          <td className="px-3 py-1.5 font-mono">{f(s?.min)}</td>
                          <td className="px-3 py-1.5 font-mono">{f(s?.avg)}</td>
                          <td className="px-3 py-1.5 font-mono">{f(s?.max)}</td>
                          <td className="px-2 py-1 text-right">
                            <button className="h-8 w-8 rounded text-mute hover:text-ink" aria-label={`Remove ${name(p)}`} onClick={() => set(sel.filter((x) => x !== id))}>
                              <X size={15} className="mx-auto" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Panel>
          )}
        </div>
      </div>
    </div>
  );
}
