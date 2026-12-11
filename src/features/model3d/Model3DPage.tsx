import { Building2, Layers, Orbit, RotateCcw, ScanEye, Tag } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { WARDS, deptById, floorById } from '@/seed/hospital';
import { assetById } from '@/seed/assets';
import { useTwin } from '@/store/twinStore';
import { Btn, Empty, ErrorBoundary, PageHeader, Panel, Pill, SimBadge, statusTone } from '@/ui';
import AssetDetail from '../assets/AssetDetail';
import { SUBSYSTEM_ROUTE } from '../alarms/AlarmsPage';
import Building, { webglAvailable, type BuildingHandle, type Selection, type ViewMode } from './Building';
import { DEPARTMENTS, FLOORS, LEGEND, OVERLAYS, SUBSYSTEM_MARKERS, departmentStates, deptOccupancy, overlayColor, type Overlay } from './layout3d';

const EXTERIOR_LEGEND = [
  { color: '#ffe6bd', label: 'Lit: normal supply' },
  { color: '#ffd9a1', label: 'On generator' },
  { color: '#f2c77d', label: 'UPS / partial (dim)' },
  { color: '#10151c', label: 'Dark: no supply' },
  { color: '#e5484d', label: 'Critical alarm (pulsing)' },
  { color: '#e0a526', label: 'Warning' },
];
const ALL_FLOORS = Object.fromEntries(FLOORS.map((f) => [f.id, true]));
const MARKER_DEFAULTS: Record<string, boolean> = {
  electrical: true,
  hvac: true,
  medical_gas: true,
  water: true,
  fire: false,
  lifts: true,
};

function useSelection(): [Selection, (s: Selection) => void] {
  const [p, setP] = useSearchParams();
  const dept = p.get('dept');
  const asset = p.get('asset');
  const sel: Selection = dept ? { kind: 'dept', id: dept } : asset ? { kind: 'asset', id: asset } : null;
  return [
    sel,
    (s) => {
      const q = new URLSearchParams(p);
      q.delete('dept');
      q.delete('asset');
      if (s) q.set(s.kind, s.id);
      setP(q, { replace: true });
    },
  ];
}

export default function Model3DPage() {
  const { twin, v } = useTwin();
  const [sel, setSel] = useSelection();
  const [overlay, setOverlay] = useState<Overlay>('status');
  const [mode, setMode] = useState<ViewMode>(() => (sel?.kind === 'asset' ? 'xray' : 'exterior'));
  const [exploded, setExploded] = useState(false);
  const [autoRotate, setAutoRotate] = useState(false);
  const [labels, setLabels] = useState(true);
  const [visible, setVisible] = useState<Record<string, boolean>>(ALL_FLOORS);
  const [markers, setMarkers] = useState<Record<string, boolean>>(MARKER_DEFAULTS);
  const selFloor = sel?.kind === 'dept' ? (deptById.get(sel.id)?.floorId ?? null) : null;
  const [focus, setFocus] = useState<string | null>(null);
  const building = useRef<BuildingHandle>(null);
  const gl = useMemo(() => webglAvailable(), []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const states = useMemo(() => departmentStates(twin), [twin, v]);
  const abnormal = DEPARTMENTS.filter((d) => states.get(d.id)!.status !== 'normal');

  const select = (s: Selection) => {
    setSel(s);
  };

  return (
    <div className="space-y-3">
      <PageHeader
        title="3D hospital model"
        sub="Schematic, not architectural: floors and departments are simplified blocks keyed to the same IDs as alarms, diagrams and the asset register. Colours follow live simulated status; every state is also written in text."
        right={<SimBadge />}
      />
      <div className="grid items-start gap-3 xl:grid-cols-[minmax(0,1fr)_380px]">
        <Panel
          title="Building"
          pad={false}
          right={
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="flex overflow-hidden rounded-md border border-line-2" role="group" aria-label="View">
                {(
                  [
                    ['exterior', 'Exterior', <Building2 key="e" size={14} aria-hidden />],
                    ['xray', 'X-ray', <ScanEye key="x" size={14} aria-hidden />],
                  ] as const
                ).map(([id, label, icon]) => (
                  <button
                    key={id}
                    aria-pressed={mode === id}
                    onClick={() => setMode(id)}
                    className={`flex min-h-8 items-center gap-1 px-2.5 text-[12.5px] ${mode === id ? 'bg-acc text-white' : 'bg-panel-2 text-mute hover:text-ink'}`}
                  >
                    {icon} {label}
                  </button>
                ))}
              </div>
              {mode === 'xray' && (
                <label className="flex items-center gap-1 text-[12.5px] text-mute">
                  Colour by
                  <select className="min-h-8 rounded-md border border-line bg-panel-2 px-1.5 text-[12.5px] text-ink" value={overlay} onChange={(e) => setOverlay(e.target.value as Overlay)}>
                    {OVERLAYS.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <Btn small onClick={() => setExploded((x) => !x)} pressed={exploded}>
                <Layers size={14} aria-hidden /> Exploded
              </Btn>
              {mode === 'xray' && (
                <Btn small onClick={() => setLabels((x) => !x)} pressed={labels}>
                  <Tag size={14} aria-hidden /> Labels
                </Btn>
              )}
              <Btn small onClick={() => setAutoRotate((x) => !x)} pressed={autoRotate}>
                <Orbit size={14} aria-hidden /> Orbit
              </Btn>
              <Btn small onClick={() => building.current?.reset()}>
                <RotateCcw size={14} aria-hidden /> Reset view
              </Btn>
            </div>
          }
        >
          <div className="relative h-[600px] bg-[#0b1220]">
            {gl ? (
              <ErrorBoundary>
                <Building
                  ref={building}
                  twin={twin}
                  v={v}
                  mode={mode}
                  autoRotate={autoRotate}
                  overlay={overlay}
                  exploded={exploded}
                  visible={visible}
                  focus={focus}
                  markers={markers}
                  labels={labels}
                  states={states}
                  selection={sel}
                  onSelect={select}
                />
              </ErrorBoundary>
            ) : (
              <div className="flex h-full items-center justify-center p-6 text-center text-mute">
                3D needs WebGL, which this browser does not provide. Every department and its status is listed under “Floors & departments”.
              </div>
            )}
            <div className="pointer-events-none absolute left-2 top-2 rounded bg-black/60 px-2 py-1 text-[11.5px] text-white">
              {mode === 'exterior'
                ? 'Window lighting follows live power and alarms · click the building for a department'
                : 'Drag to orbit · right-drag to pan · scroll to zoom · click a block or marker'}
            </div>
            <div className="absolute bottom-2 left-2 flex flex-wrap gap-x-3 gap-y-1 rounded bg-black/65 px-2 py-1 text-[11.5px] text-white">
              {(mode === 'exterior' ? EXTERIOR_LEGEND : LEGEND[overlay]).map((l) => (
                <span key={l.label} className="flex items-center gap-1">
                  <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: l.color }} />
                  {l.label}
                </span>
              ))}
            </div>
            <div className="absolute bottom-2 right-2 rounded bg-[#1b3f86] px-2 py-0.5 font-mono text-[11px] font-semibold text-white">SIMULATED DATA</div>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line px-3 py-2 text-[12.5px]">
            <fieldset className="flex flex-wrap items-center gap-2">
              <legend className="sr-only">Visible floors</legend>
              <span className="text-mute">Floors</span>
              {[...FLOORS].reverse().map((f) => (
                <label key={f.id} className="flex items-center gap-1">
                  <input type="checkbox" checked={visible[f.id]} onChange={(e) => setVisible({ ...visible, [f.id]: e.target.checked })} />
                  {f.id}
                </label>
              ))}
              <button className="text-acc underline-offset-2 hover:underline" onClick={() => setVisible(ALL_FLOORS)}>
                all
              </button>
            </fieldset>
            <label className="flex items-center gap-1">
              <span className="text-mute">Focus</span>
              <select className="min-h-8 rounded-md border border-line bg-panel-2 px-1.5" value={focus ?? ''} onChange={(e) => setFocus(e.target.value || null)}>
                <option value="">None</option>
                {[...FLOORS].reverse().map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </label>
            {mode === 'exterior' ? (
              <button className="text-acc underline-offset-2 hover:underline" onClick={() => setMode('xray')}>
                Switch to X-ray to see equipment and lift cars
              </button>
            ) : (
              <fieldset className="flex flex-wrap items-center gap-2">
                <legend className="sr-only">Equipment markers</legend>
                <span className="text-mute">Equipment</span>
                {[...SUBSYSTEM_MARKERS, { id: 'lifts', label: 'Lifts', color: '#e2e8f0' }].map((m) => (
                  <label key={m.id} className="flex items-center gap-1">
                    <input type="checkbox" checked={!!markers[m.id]} onChange={(e) => setMarkers({ ...markers, [m.id]: e.target.checked })} />
                    <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: m.color }} aria-hidden />
                    {m.label}
                  </label>
                ))}
              </fieldset>
            )}
          </div>
        </Panel>
        <div className="space-y-3">
          <Panel title={sel?.kind === 'asset' ? 'Selected equipment' : 'Selected department'}>
            {!sel ? (
              <Empty>Click a department block or an equipment marker. Selection is kept in the page address, so links from alarms land here.</Empty>
            ) : sel.kind === 'asset' ? (
              <div className="space-y-2">
                <AssetDetail id={sel.id} compact />
                {assetById.get(sel.id) && (
                  <Link className="text-[13px] text-acc hover:underline" to={`${SUBSYSTEM_ROUTE[assetById.get(sel.id)!.subsystem] ?? '/'}?asset=${sel.id}`}>
                    Open in its subsystem page
                  </Link>
                )}
              </div>
            ) : (
              <DeptDetail id={sel.id} onFocus={() => setFocus(selFloor)} />
            )}
          </Panel>
          <Panel title="Departments needing attention" right={`${abnormal.length}`}>
            {abnormal.length === 0 ? (
              <Empty>All departments normal.</Empty>
            ) : (
              <ul className="space-y-1 text-[13px]">
                {abnormal.slice(0, 8).map((d) => {
                  const st = states.get(d.id)!;
                  return (
                    <li key={d.id}>
                      <button className="flex w-full items-start gap-2 rounded px-1 py-0.5 text-left hover:bg-panel-2" onClick={() => select({ kind: 'dept', id: d.id })}>
                        <Pill tone={statusTone[st.status]}>{st.status}</Pill>
                        <span className="min-w-0">
                          <b>{d.name}</b>
                          <span className="block truncate text-[12px] text-mute">{st.reasons[0]}</span>
                        </span>
                      </button>
                    </li>
                  );
                })}
                {abnormal.length > 8 && <li className="px-1 text-[12px] text-mute">+{abnormal.length - 8} more, listed under “Floors &amp; departments”</li>}
              </ul>
            )}
          </Panel>
        </div>
      </div>
      <Panel title="Floors & departments" right="text equivalent of the 3D view">
        <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
          {[...FLOORS].reverse().map((f) => (
            <div key={f.id} className="rounded-md border border-line p-2">
              <div className="mb-1 font-display font-semibold">
                {f.id} · {f.name}
              </div>
              <ul className="space-y-0.5 text-[13px]">
                {DEPARTMENTS.filter((d) => d.floorId === f.id).map((d) => {
                  const st = states.get(d.id)!;
                  const o = overlayColor(overlay, twin, d, st);
                  return (
                    <li key={d.id}>
                      <button
                        className={`flex w-full items-center gap-2 rounded px-1 py-0.5 text-left hover:bg-panel-2 ${sel?.kind === 'dept' && sel.id === d.id ? 'bg-panel-2 ring-1 ring-acc' : ''}`}
                        onClick={() => select({ kind: 'dept', id: d.id })}
                      >
                        <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: o.color }} aria-hidden />
                        <span className="min-w-0 flex-1 truncate">{d.name}</span>
                        <span className="text-[12px] text-mute">{o.text}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      </Panel>
    </div>
  );
}

function DeptDetail({ id, onFocus }: { id: string; onFocus: () => void }) {
  const { twin, v } = useTwin();
  const d = deptById.get(id);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const st = useMemo(() => (d ? departmentStates(twin, [d]).get(d.id) : undefined), [twin, v, d]);
  if (!d || !st) return <Empty>Unknown department {id}.</Empty>;
  const p = twin.deptPower.find((x) => x.departmentId === id);
  const wards = WARDS.filter((w) => w.departmentId === id);
  const occ = deptOccupancy(twin, id);
  const loads = twin.elec.cfg.topology.loads.filter((l) => l.departmentIds.includes(id));
  return (
    <div className="space-y-3 text-[13px]">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-[18px]">{d.name}</h3>
          <Pill tone={statusTone[st.status]}>{st.status}</Pill>
        </div>
        <dl className="mt-1 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-mute">
          <dt>Department ID</dt>
          <dd className="font-mono text-ink">{d.id}</dd>
          <dt>Floor</dt>
          <dd className="text-ink">{floorById.get(d.floorId)?.name}</dd>
          <dt>Critical area</dt>
          <dd className="text-ink">{d.critical ? 'Yes' : 'No'}</dd>
          <dt>Electrical</dt>
          <dd className="text-ink">
            {p?.label ?? 'not modelled'}
            {p && p.detail && <span className="block text-[12px] text-mute">{p.detail}</span>}
          </dd>
          {occ !== null && (
            <>
              <dt>Occupancy</dt>
              <dd className="text-ink">{Math.round(occ)}%</dd>
            </>
          )}
        </dl>
      </div>
      {st.reasons.length > 0 && (
        <div>
          <div className="mb-0.5 text-mute">Why it is {st.status}</div>
          <ul className="list-disc space-y-0.5 pl-5">
            {st.reasons.slice(0, 6).map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </div>
      )}
      {wards.length > 0 && (
        <div>
          <div className="mb-0.5 text-mute">Wards</div>
          <ul className="space-y-0.5">
            {wards.map((w) => {
              const c = twin.beds.wardCounts(w);
              return (
                <li key={w.id} className="flex justify-between gap-2">
                  <span>{w.name}</span>
                  <span className="font-mono tnum">
                    {c.occupied}/{c.operational} · {Math.round(c.occupancyPct)}%
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {loads.length > 0 && (
        <div>
          <div className="mb-0.5 text-mute">Electrical loads</div>
          <ul className="space-y-0.5">
            {loads.map((l) => (
              <li key={l.id} className="flex justify-between gap-2">
                <span className="truncate">{l.name}</span>
                <span className={twin.elec.s.loadOn[l.id] ? 'text-ok' : 'text-crit'}>{twin.elec.s.loadOn[l.id] ? 'supplied' : twin.elec.s.shed.includes(l.id) ? 'shed' : 'no supply'}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Btn onClick={onFocus}>Focus this floor</Btn>
        {wards.length > 0 && (
          <Link className="rounded-md border border-line px-2 py-1 hover:border-acc" to={`/beds?dept=${id}`}>
            Beds
          </Link>
        )}
        <Link className="rounded-md border border-line px-2 py-1 hover:border-acc" to="/electrical">
          Electrical
        </Link>
        <Link className="rounded-md border border-line px-2 py-1 hover:border-acc" to="/alarms">
          Alarms
        </Link>
      </div>
    </div>
  );
}
