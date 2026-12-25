import { Building2, DoorOpen, Maximize2, Minimize2, Layers, LocateFixed, Orbit, RotateCcw, ScanEye, Search, Tag, Workflow } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { WARDS, deptById, floorById } from '@/seed/hospital';
import { assetById } from '@/seed/assets';
import { useTwin } from '@/store/twinStore';
import { useLayout } from '@/store/layoutStore';
import { Btn, Empty, ErrorBoundary, PageHeader, Panel, Pill, SimBadge, statusTone } from '@/ui';
import AssetDetail from '../assets/AssetDetail';
import { SUBSYSTEM_ROUTE } from '../alarms/AlarmsPage';
import { getModel } from '@/engine/subsystems';
import type { LiftModel } from '@/engine/subsystems/lifts';
import type { TwinEngine } from '@/engine/engine';
import { SubsystemIcon } from '@/ui/icons';
import Building, { webglAvailable, type BuildingHandle, type Selection, type ViewMode } from './Building';
import { BED_LEGEND } from './Interior';
import { floorIdOfLevel, whereIs } from './floorPlan';
import { SERVICES, serviceById, type ServiceId } from './services3d';
import { FollowPanel, RunDetail, ServicePicker, type Picked } from './ServicesPanel';
import { DEPARTMENTS, FLOORS, LEGEND, OVERLAYS, PLACEMENTS, SUBSYSTEM_MARKERS, assetStatus, departmentStates, deptOccupancy, overlayColor, placementById, type Overlay } from './layout3d';

const EXTERIOR_LEGEND = [
  { color: '#ffe6bd', label: 'Lit: normal supply' },
  { color: '#ffd9a1', label: 'On generator' },
  { color: '#f2c77d', label: 'UPS / partial (dim)' },
  { color: '#10151c', label: 'Dark: no supply' },
  { color: '#e5484d', label: 'Critical alarm (pulsing)' },
  { color: '#e0a526', label: 'Warning' },
];
const SERVICE_LEGEND = [
  { color: '#4a5360', label: 'Dark: not flowing' },
  { color: '#5b9dff', label: 'Blue cable: on generator' },
  { color: '#e0a526', label: 'Needs attention' },
  { color: '#e5484d', label: 'Failed' },
];
const ALL_FLOORS = Object.fromEntries(FLOORS.map((f) => [f.id, true]));
const MARKER_DEFAULTS: Record<string, boolean> = {
  electrical: true,
  hvac: true,
  medical_gas: true,
  water: true,
  fire: true,
  lifts: true,
  beds: true,
};
const FLOOR_TABS = [{ id: '', label: 'All' }, ...FLOORS.map((f) => ({ id: f.id, label: f.id })), { id: 'RF', label: 'Roof' }];
const MODES = [
  ['exterior', 'Exterior', Building2],
  ['xray', 'X-ray', ScanEye],
  ['interior', 'Inside', DoorOpen],
  ['services', 'Services', Workflow],
] as const;

/** The floor to show for an asset: lifts go to the floor their car is on now. */
function floorOfAsset(twin: TwinEngine, id: string): string | null {
  const pl = placementById.get(id);
  if (!pl) return null;
  if (pl.asset.subsystem === 'lifts') {
    const car = getModel<LiftModel>(twin.subsystems, 'lifts').lifts.find((l) => l.id === id);
    return floorIdOfLevel(Math.round(car?.pos ?? 0));
  }
  return floorIdOfLevel(pl.level);
}

function useSelection(): [Selection, (s: Selection) => void] {
  const [p, setP] = useSearchParams();
  const dept = p.get('dept');
  const asset = p.get('asset');
  const run = p.get('run');
  const url: Selection = dept ? { kind: 'dept', id: dept } : asset ? { kind: 'asset', id: asset } : run ? { kind: 'run', id: run } : null;
  // Kept here too, because the address is updated at low priority and the 3D view can hold it back on slow devices.
  const key = url ? `${url.kind}:${url.id}` : '';
  const [seen, setSeen] = useState(key);
  const [sel, setLocal] = useState(url);
  if (key !== seen) {
    setSeen(key);
    setLocal(url);
  }
  return [
    sel,
    (s) => {
      setLocal(s);
      const q = new URLSearchParams(p);
      q.delete('dept');
      q.delete('asset');
      q.delete('run');
      if (s) q.set(s.kind, s.id);
      setP(q, { replace: true });
    },
  ];
}

export default function Model3DPage() {
  const { twin, v } = useTwin();
  const [sel, setSel] = useSelection();
  const [overlay, setOverlay] = useState<Overlay>('status');
  const [query] = useSearchParams();
  const linked = query.get('system') as ServiceId | null;
  const [mode, setMode] = useState<ViewMode>(() => (sel?.kind === 'run' || (linked && serviceById.has(linked)) ? 'services' : sel?.kind === 'asset' ? 'interior' : 'exterior'));
  const [picked, setPicked] = useState<Picked>(() => ({ alone: true, on: { [linked && serviceById.has(linked) ? linked : 'cooling']: true } }));
  const [exploded, setExploded] = useState(!!linked);
  const [autoRotate, setAutoRotate] = useState(false);
  const [labels, setLabels] = useState(true);
  const [visible, setVisible] = useState<Record<string, boolean>>(ALL_FLOORS);
  const [markers, setMarkers] = useState<Record<string, boolean>>(MARKER_DEFAULTS);
  const selFloor = sel?.kind === 'dept' ? (deptById.get(sel.id)?.floorId ?? null) : null;
  const [focus, setFocus] = useState<string | null>(() => (sel?.kind === 'asset' ? floorOfAsset(twin, sel.id) : null));
  const building = useRef<BuildingHandle>(null);
  const initialAsset = useRef(sel?.kind === 'asset' ? sel.id : null);
  useEffect(() => {
    // Links from alarms and the asset register (?asset=) open inside, flown to the equipment.
    if (initialAsset.current) building.current?.flyTo({ asset: initialAsset.current });
  }, []);
  const gl = useMemo(() => webglAvailable(), []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const states = useMemo(() => departmentStates(twin), [twin, v]);
  const abnormal = DEPARTMENTS.filter((d) => states.get(d.id)!.status !== 'normal');

  const select = (s: Selection) => {
    setSel(s);
  };
  const inside = mode === 'interior';
  const svc = mode === 'services';
  const changeMode = (m: ViewMode) => {
    setMode(m);
    if ((m === 'interior' || m === 'services') && !focus) setExploded(true);
    if ((m === 'interior' && !focus && !exploded) || (m === 'services') !== svc) building.current?.refly();
  };
  const changeFocus = (f: string | null) => {
    setFocus(f);
    if (inside || svc) building.current?.flyTo(f ? { floor: f } : {});
  };
  const toggleExploded = () => {
    setExploded((x) => !x);
    building.current?.refly();
  };
  /** Finder: open the asset inside, on its floor, and fly the camera to it. */
  const locate = (id: string) => {
    setSel({ kind: 'asset', id });
    setMode('interior');
    setFocus(floorOfAsset(twin, id));
    building.current?.flyTo({ asset: id });
    showStage();
  };
  /** On phones the lists sit below the model, so bring the model back on screen when they move the camera. */
  const stage = useRef<HTMLDivElement>(null);
  const showStage = () => {
    if (window.matchMedia('(max-width: 639.98px)').matches) stage.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  };
  const wide = useLayout((s) => !!s.wide['/3d']);
  const setWide = useLayout((s) => s.setWide);

  const legend = (
    <>
      {inside &&
        SUBSYSTEM_MARKERS.map((m) => (
          <span key={m.id} className="flex items-center gap-1">
            <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: m.color }} />
            {m.label} equipment
          </span>
        ))}
      {inside &&
        markers.beds &&
        BED_LEGEND.map((l) => (
          <span key={l.label} className="flex items-center gap-1">
            <span className="inline-block h-2 w-3 rounded-[2px]" style={{ background: l.color }} />
            {l.label}
          </span>
        ))}
      {(mode === 'exterior' ? EXTERIOR_LEGEND : svc ? SERVICE_LEGEND : LEGEND[overlay]).map((l) => (
        <span key={l.label} className="flex items-center gap-1">
          <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: l.color }} />
          {l.label}
        </span>
      ))}
    </>
  );

  return (
    <div className="space-y-3">
      <PageHeader
        title="3D hospital model"
        sub={
          <>
            Schematic, not architectural. Go Inside for cut-away floor plans with rooms, beds and every modelled component where it is installed
            <span className="max-sm:hidden">; everything is keyed to the same IDs as alarms, diagrams and the asset register. Colours follow live simulated status; every state is also written in text</span>.
          </>
        }
        right={<SimBadge />}
      />
      <div className={`grid grid-cols-1 items-start gap-3 ${wide ? '' : 'xl:grid-cols-[minmax(0,1fr)_380px]'}`}>
        <Panel
          title="Building"
          pad={false}
          right={
            <div className="flex flex-wrap items-center gap-1.5 max-sm:pb-1">
              <div className="flex overflow-hidden rounded-md border border-line-2 max-sm:w-full" role="group" aria-label="View">
                {MODES.map(([id, label, Icon]) => (
                  <button
                    key={id}
                    aria-pressed={mode === id}
                    onClick={() => changeMode(id)}
                    className={`flex min-h-8 items-center gap-1 px-2.5 text-[12.5px] max-sm:min-h-10 max-sm:flex-1 max-sm:justify-center max-sm:px-1 ${mode === id ? 'bg-acc text-white' : 'bg-panel-2 text-mute hover:text-ink'}`}
                  >
                    <Icon size={14} aria-hidden /> {label}
                  </button>
                ))}
              </div>
              {(inside || mode === 'xray') && (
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
              <Btn small onClick={toggleExploded} pressed={exploded}>
                <Layers size={14} aria-hidden /> Exploded
              </Btn>
              {mode !== 'exterior' && (
                <Btn small onClick={() => setLabels((x) => !x)} pressed={labels}>
                  <Tag size={14} aria-hidden /> Labels
                </Btn>
              )}
              <Btn small onClick={() => setAutoRotate((x) => !x)} pressed={autoRotate}>
                <Orbit size={14} aria-hidden /> Orbit
              </Btn>
              <Btn small onClick={() => setWide('/3d', !wide)} pressed={wide}>
                {wide ? <Minimize2 size={14} aria-hidden /> : <Maximize2 size={14} aria-hidden />} {wide ? 'Normal' : 'Wide'}
                <span className="max-sm:sr-only"> view</span>
              </Btn>
              <Btn small onClick={() => building.current?.reset()}>
                <RotateCcw size={14} aria-hidden /> Reset<span className="max-sm:sr-only"> view</span>
              </Btn>
            </div>
          }
        >
          {svc && <ServicePicker picked={picked} onChange={setPicked} />}
          <div ref={stage} className={`relative scroll-mt-2 bg-[#0b1220] ${wide ? 'h-[calc(100dvh-11rem)] min-h-[320px] sm:min-h-[600px]' : svc ? 'h-[clamp(280px,44dvh,460px)] sm:h-[600px]' : 'h-[clamp(300px,54dvh,460px)] sm:h-[600px]'}`}>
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
                  services={picked.on}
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
            <div className={`pointer-events-none absolute left-2 top-2 max-w-[calc(100%-1rem)] rounded bg-black/60 px-2 py-1 text-[11.5px] text-white ${inside || svc ? 'hidden md:block' : ''}`}>
              {mode === 'exterior'
                ? <><span className="sm:hidden">Tap the building for a department</span><span className="max-sm:hidden">Window lighting follows live power and alarms · click the building for a department</span></>
                : svc
                  ? 'Stripes move the way the content flows · point at a pipe, duct or cable to read it'
                  : inside
                    ? 'Cut-away plans · pick a floor, or find equipment in the side panel · click rooms or equipment'
                    : <><span className="sm:hidden">Drag to turn · pinch to zoom · tap a block or marker</span><span className="max-sm:hidden">Drag to orbit · right-drag to pan · scroll to zoom · click a block or marker</span></>}
            </div>
            {(inside || svc) && (
              <div className="absolute right-2 top-2 flex overflow-hidden rounded-md border border-white/15 bg-black/60 text-[12px] text-white max-sm:left-2" role="group" aria-label="Show floor">
                {FLOOR_TABS.map((t) => (
                  <button
                    key={t.id}
                    aria-pressed={(focus ?? '') === t.id}
                    onClick={() => changeFocus(t.id || null)}
                    className={`min-h-7 px-2 max-sm:min-h-9 max-sm:flex-1 max-sm:px-1 ${(focus ?? '') === t.id ? 'bg-acc font-semibold' : 'hover:bg-white/10'}`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            )}
            <div className="absolute bottom-2 left-2 hidden max-h-[45%] max-w-[calc(100%-9rem)] flex-wrap gap-x-3 gap-y-1 overflow-y-auto rounded bg-black/65 px-2 py-1 text-[11.5px] text-white sm:flex">{legend}</div>
            <div className="absolute bottom-2 right-2 rounded bg-[#1b3f86] px-2 py-0.5 font-mono text-[11px] font-semibold text-white">SIMULATED DATA</div>
          </div>
          {/* Phones: the key goes under the model instead of covering a third of it. */}
          <div className="flex flex-wrap gap-x-3 gap-y-1 border-t border-line px-3 py-2 text-[12px] text-mute sm:hidden">{legend}</div>
          <div className={`flex-wrap items-center gap-x-4 gap-y-2 border-t border-line px-3 py-2 text-[12.5px] ${svc ? 'hidden md:flex' : 'flex'}`}>
            <fieldset className="flex flex-wrap items-center gap-2">
              <legend className="sr-only">Visible floors</legend>
              <span className="text-mute">Floors</span>
              {[...FLOORS].reverse().map((f) => (
                <label key={f.id} className="flex items-center gap-1 max-sm:min-h-9">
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
              <select className="min-h-8 rounded-md border border-line bg-panel-2 px-1.5" value={focus ?? ''} onChange={(e) => changeFocus(e.target.value || null)}>
                <option value="">None</option>
                <option value="RF">Roof</option>
                {[...FLOORS].reverse().map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </label>
            {mode === 'exterior' ? (
              <button className="text-acc underline-offset-2 hover:underline" onClick={() => changeMode('interior')}>
                Go inside to see rooms, beds and where every piece of equipment is
              </button>
            ) : svc ? null : (
              <fieldset className="flex flex-wrap items-center gap-2">
                <legend className="sr-only">Equipment markers</legend>
                <span className="text-mute">Equipment</span>
                {[...SUBSYSTEM_MARKERS, { id: 'lifts', label: 'Lifts', color: '#e2e8f0' }, ...(inside ? [{ id: 'beds', label: 'Beds', color: '#5b9dff' }] : [])].map((m) => (
                  <label key={m.id} className="flex items-center gap-1 max-sm:min-h-9">
                    <input type="checkbox" checked={!!markers[m.id]} onChange={(e) => setMarkers({ ...markers, [m.id]: e.target.checked })} />
                    <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: m.color }} aria-hidden />
                    {m.label}
                  </label>
                ))}
              </fieldset>
            )}
          </div>
        </Panel>
        <div className={wide ? 'grid grid-cols-1 items-start gap-3 lg:grid-cols-3' : 'space-y-3'}>
          {svc && (
            <FollowPanel
              twin={twin}
              v={v}
              system={SERVICES.find((s) => picked.on[s.id])?.id ?? 'cooling'}
              onStop={(st) => {
                setFocus(null);
                if (st.asset) setSel({ kind: 'asset', id: st.asset });
                building.current?.flyTo(st.asset ? { asset: st.asset } : { spot: st.spot });
                showStage();
              }}
              onSystem={(id) => setPicked({ alone: true, on: { [id]: true } })}
              onEnd={() => building.current?.reset()}
            />
          )}
          {!svc && <EquipmentFinder twin={twin} selected={sel?.kind === 'asset' ? sel.id : null} onLocate={locate} />}
          <Panel storeKey="selection" title={sel?.kind === 'asset' ? 'Selected equipment' : sel?.kind === 'run' ? 'Selected pipe, duct or cable' : svc ? 'Selection' : 'Selected department'}>
            {!sel ? (
              <Empty>
                {svc ? 'Click a pipe, duct, cable or machine in the model.' : 'Click a department block or an equipment marker. Selection is kept in the page address, so links from alarms land here.'}
              </Empty>
            ) : sel.kind === 'run' ? (
              <RunDetail twin={twin} v={v} id={sel.id} />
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
        <div className="grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3">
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

/** Search every modelled component and fly to where it physically sits. */
function EquipmentFinder({ twin, selected, onLocate }: { twin: TwinEngine; selected: string | null; onLocate: (id: string) => void }) {
  const [q, setQ] = useState('');
  const term = q.trim().toLowerCase();
  const hits = PLACEMENTS.filter((p) => !term || `${p.asset.id} ${p.asset.name} ${p.asset.type} ${whereIs(p)}`.toLowerCase().includes(term));
  const groups = new Map<string, typeof hits>();
  for (const p of hits) {
    const fl = floorIdOfLevel(p.level);
    const k = fl === 'RF' ? 'Roof' : `${fl} · ${FLOORS.find((f) => f.id === fl)?.name ?? ''}`;
    groups.set(k, [...(groups.get(k) ?? []), p]);
  }
  const order = ['Roof', ...[...FLOORS].reverse().map((f) => `${f.id} · ${f.name}`)];
  return (
    <Panel title="Find equipment" right={`${hits.length} of ${PLACEMENTS.length}`}>
      <label className="relative block">
        <span className="sr-only">Search equipment by ID, name, type or location</span>
        <Search size={14} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-mute" aria-hidden />
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="ID, name, type or room (e.g. GEN, chiller, ICU)"
          className="min-h-10 w-full rounded-md border border-line bg-panel-2 pl-7 sm:min-h-8 pr-2 text-[13px] text-ink placeholder:text-mute"
        />
      </label>
      <div className="mt-2 max-h-[340px] space-y-2 overflow-y-auto pr-1">
        {hits.length === 0 && <Empty>No equipment matches “{q}”.</Empty>}
        {order
          .filter((k) => groups.has(k))
          .map((k) => (
            <div key={k}>
              <div className="sticky top-0 bg-panel py-0.5 text-[11.5px] font-semibold uppercase tracking-wide text-mute">{k}</div>
              <ul className="space-y-0.5">
                {groups.get(k)!.map((p) => {
                  const st = assetStatus(twin, p.asset.id);
                  return (
                    <li key={p.asset.id}>
                      <button
                        onClick={() => onLocate(p.asset.id)}
                        className={`group flex w-full items-center gap-2 rounded px-1 py-1 text-left hover:bg-panel-2 ${selected === p.asset.id ? 'bg-panel-2 ring-1 ring-acc' : ''}`}
                        title={`Show ${p.asset.id} in the 3D model`}
                      >
                        <SubsystemIcon subsystem={p.asset.subsystem} size={14} chip />
                        <span className="min-w-0 flex-1">
                          <span className="font-mono text-[12.5px] font-semibold">{p.asset.id}</span> <span className="text-[12.5px]">{p.asset.name}</span>
                          <span className="block truncate text-[11.5px] text-mute">{whereIs(p)}</span>
                        </span>
                        {st !== 'normal' && <Pill tone={statusTone[st]}>{st}</Pill>}
                        <LocateFixed size={14} className="shrink-0 text-mute group-hover:text-acc" aria-hidden />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
      </div>
    </Panel>
  );
}
