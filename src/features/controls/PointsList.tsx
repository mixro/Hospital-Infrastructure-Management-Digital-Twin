import { useState } from 'react';
import type { IoKind } from '@/domain/types';
import { useTwin } from '@/store/twinStore';
import { Pill, Value, inputCls } from '@/ui';
import { IO_LABEL, deviceOf } from './PointTrace';

const KINDS: IoKind[] = ['AI', 'AO', 'DI', 'DO', 'AV'];

/** Points schedule: every input and output of the controllers, as an engineer would document them. */
export default function PointsList({ controllers, value, onChange, selected, onSelect }: { controllers: string[]; value: string; onChange: (c: string) => void; selected: string; onSelect: (id: string) => void }) {
  const { twin } = useTwin();
  const [kind, setKind] = useState<IoKind | ''>('');
  const all = [...twin.tel.points.values()].filter((p) => p.controller === value && p.io);
  const list = all.filter((p) => !kind || p.io === kind);
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
        <select className={inputCls} aria-label="Controller" value={value} onChange={(e) => onChange(e.target.value)}>
          {controllers.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <div role="group" aria-label="Point type" className="flex flex-wrap gap-1">
          {(['', ...KINDS] as const).map((k) => (
            <button key={k} aria-pressed={kind === k} title={k ? IO_LABEL[k] : undefined} onClick={() => setKind(k)} className={`min-h-9 rounded-md border px-2.5 font-mono text-[13px] ${kind === k ? 'border-acc bg-acc/15 text-ink' : 'border-line text-mute hover:text-ink'}`}>
              {k || 'All'} {k ? all.filter((p) => p.io === k).length : all.length}
            </button>
          ))}
        </div>
      </div>
      <div className="max-h-[520px] overflow-auto">
        <table className="w-full sm:min-w-[720px] text-[13px]">
          <thead className="sticky top-0 z-10 bg-panel">
            <tr className="border-b border-line text-left text-[12px] text-mute">
              {['Type', 'Point', 'Description', 'Field device', 'Value', 'Mode'].map((h) => (
                <th key={h} className={`px-3 py-1.5 font-medium ${['Description', 'Field device', 'Mode'].includes(h) ? 'max-sm:hidden' : ''}`}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {list.map((p) => {
              const o = twin.ctl.outputs.get(p.id);
              return (
                <tr key={p.id} className={`cursor-pointer border-b border-line hover:bg-panel-2 ${selected === p.id ? 'bg-acc/10' : ''}`} onClick={() => onSelect(p.id)}>
                  <td className="px-3 py-1.5 font-mono font-semibold" title={IO_LABEL[p.io!]}>
                    {p.io}
                  </td>
                  <td className="px-3 py-1.5">
                    <button className="text-left font-mono text-acc [overflow-wrap:anywhere] hover:underline" onClick={() => onSelect(p.id)}>
                      {p.id}
                    </button>
                    <span className="block text-[12.5px] sm:hidden">{p.label}</span>
                    <span className="block text-[12px] text-mute sm:hidden">
                      {deviceOf(p)}
                      {o?.mode === 'manual' && ' · in manual'}
                    </span>
                  </td>
                  <td className="px-3 py-1.5 max-sm:hidden">{p.label}</td>
                  <td className="px-3 py-1.5 text-mute max-sm:hidden">{deviceOf(p)}</td>
                  <td className="px-3 py-1.5">
                    <Value pointId={p.id} showSource={false} />
                  </td>
                  <td className="px-3 py-1.5 max-sm:hidden">{o ? o.mode === 'manual' ? <Pill tone="sim">manual</Pill> : <span className="text-mute">auto</span> : null}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
