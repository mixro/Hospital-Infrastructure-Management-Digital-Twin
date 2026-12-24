import { Html } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import type { TwinEngine } from '@/engine/engine';
import { FLOORS } from '@/seed/hospital';
import { LIGHT_ZONES } from '@/seed/services';
import { C, PLATE_D, PLATE_W, ROOF_LEVEL, S, toWorld } from './layout3d';
import { runGeometry } from './runGeometry';
import { SLAB, reducedMotion, stop, useLabelPortal } from './sceneUtil';
import { LAMPS, RUNS, clipToLevel, loadRuns, type LiveCtx, type Pt, type Run, type RunLive, type ServiceId } from './services3d';

/** World height of a point on a run. */
export type YOf = (level: number, h: number) => number;

/** Stripe with a bright head and a fading tail, so direction shows even in a still picture. */
const STRIPE = (() => {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 128;
  const g = c.getContext('2d');
  if (!g) return null;
  const grad = g.createLinearGradient(0, 128, 0, 0);
  grad.addColorStop(0, '#3a3a3a');
  grad.addColorStop(0.35, '#3a3a3a');
  grad.addColorStop(0.92, '#fff');
  grad.addColorStop(1, '#3a3a3a');
  g.fillStyle = grad;
  g.fillRect(0, 0, 4, 128);
  return c;
})();

const OFF = '#4a5360';

const RunMesh = memo(function RunMesh({
  run,
  yOf,
  flow,
  state,
  color,
  text,
  selected,
  visible,
  only,
  onSelect,
}: {
  run: Run;
  only: number | null;
  yOf: YOf;
  flow: number;
  state: RunLive['state'];
  color: string;
  text: string;
  selected: boolean;
  visible: (level: number) => boolean;
  onSelect: (id: string) => void;
}) {
  const [hover, setHover] = useState<THREE.Vector3 | null>(null);
  const portal = useLabelPortal();
  const geo = useMemo(() => {
    const pt = (p: Pt): [number, number, number] => {
      const [x, z] = toWorld(p[0], p[1]);
      return [x, yOf(p[2], p[3]), z];
    };
    // One floor alone: cut to it. Otherwise a riser stays as long as one of its floors shows.
    const paths = only !== null ? run.paths.flatMap((p) => clipToLevel(p, only)) : run.paths.filter((p) => p.some((q) => visible(q[2])));
    return runGeometry(
      paths.map((p) => p.map(pt)),
      run.r,
      run.kind === 'duct',
    );
  }, [run, yOf, visible, only]);
  useEffect(() => () => geo.dispose(), [geo]);
  const tex = useMemo(() => {
    if (!STRIPE) return null;
    const t = new THREE.CanvasTexture(STRIPE);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(1, run.kind === 'duct' ? 1.1 : 1.6);
    return t;
  }, [run.kind]);
  useEffect(() => () => tex?.dispose(), [tex]);
  const mat = useRef<THREE.MeshStandardMaterial>(null);
  const live = useRef({ flow, state });
  useLayoutEffect(() => {
    live.current = { flow, state };
  }, [flow, state]);
  useFrame(({ clock }, dt) => {
    const m = mat.current;
    if (!m) return;
    if (m.emissiveMap && !reducedMotion) m.emissiveMap.offset.y -= Math.min(dt, 0.1) * live.current.flow * 1.5;
    const pulse = live.current.state === 'crit' && !reducedMotion ? 0.5 + 0.5 * Math.sin(clock.elapsedTime * 5) : 1;
    m.emissiveIntensity = selected || hover ? 1.3 : live.current.state === 'crit' ? 0.9 * pulse : live.current.flow > 0.01 ? 0.75 : 0;
  });
  const abnormal = state === 'crit' ? C.critical : state === 'warn' ? C.warning : null;
  const base = abnormal ?? (flow > 0.01 || state === 'ok' ? color : OFF);
  if (!geo.index?.count) return null;
  return (
    <group>
      <mesh
        geometry={geo}
        onClick={(e) => {
          stop(e);
          onSelect(run.id);
        }}
        onPointerMove={(e) => {
          e.stopPropagation();
          document.body.style.cursor = 'pointer';
          setHover(e.point.clone());
        }}
        onPointerOut={() => {
          document.body.style.cursor = '';
          setHover(null);
        }}
      >
        <meshStandardMaterial
          ref={mat}
          color={selected ? '#ffffff' : base}
          emissive={base}
          emissiveMap={flow > 0.01 ? tex : null}
          key={flow > 0.01 ? 'moving' : 'still'}
          metalness={run.kind === 'cable' ? 0.1 : 0.3}
          roughness={0.5}
          side={run.kind === 'duct' ? THREE.DoubleSide : THREE.FrontSide}
          transparent={run.kind === 'duct'}
          opacity={run.kind === 'duct' ? 0.82 : 1}
        />
      </mesh>
      {hover && (
        <Html portal={portal} position={hover} style={{ pointerEvents: 'none', transform: 'translate(12px, -110%)' }} zIndexRange={[40, 0]}>
          <div className="w-max max-w-64 rounded border bg-black/90 px-2 py-1 text-[11.5px] leading-snug text-white" style={{ borderColor: base }}>
            <b>{run.name}</b>
            <span className="block text-slate-300">{text}</span>
          </div>
        </Html>
      )}
    </group>
  );
});

/** Ceiling lamps of every zone. Brightness follows the lighting model; corridor lamps on battery turn on alone. */
function Lamps({ ctx, yOf, visible }: { ctx: LiveCtx; yOf: YOf; visible: (level: number) => boolean }) {
  const lamps = useMemo(() => LAMPS.filter((l) => visible(l.level)), [visible]);
  const ref = useRef<THREE.InstancedMesh>(null);
  const beams = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const m = new THREE.Matrix4();
    lamps.forEach((l, i) => {
      const [x, z] = toWorld(l.x, l.z);
      m.makeTranslation(x, yOf(l.level, 0.72), z);
      ref.current?.setMatrixAt(i, m);
      m.makeTranslation(x, yOf(l.level, 0.37), z);
      beams.current?.setMatrixAt(i, m);
    });
    if (ref.current) ref.current.instanceMatrix.needsUpdate = true;
    if (beams.current) beams.current.instanceMatrix.needsUpdate = true;
  }, [lamps, yOf]);
  useLayoutEffect(() => {
    const c = new THREE.Color();
    const dark = new THREE.Color('#39404a');
    const warm = new THREE.Color('#fff1c4');
    const exit = new THREE.Color('#8fe0b0');
    lamps.forEach((l, i) => {
      const z = ctx.light.zones[LIGHT_ZONES.findIndex((k) => k.id === l.zone)];
      const on = z.powered ? (z.level / 100) * (z.lampsFailed ? 0.5 : 1) : 0;
      const emergency = on < 0.05 && l.exit && ctx.light.emergency.on;
      c.copy(dark).lerp(emergency ? exit : warm, emergency ? 0.9 : on);
      ref.current?.setColorAt(i, c);
      c.copy(emergency ? exit : warm).multiplyScalar(emergency ? 0.5 : on * 0.55);
      beams.current?.setColorAt(i, c);
    });
    if (ref.current?.instanceColor) ref.current.instanceColor.needsUpdate = true;
    if (beams.current?.instanceColor) beams.current.instanceColor.needsUpdate = true;
  });
  if (!lamps.length) return null;
  return (
    <>
      <instancedMesh key={`l${lamps.length}`} ref={ref} args={[undefined, undefined, lamps.length]} raycast={() => null}>
        <boxGeometry args={[0.3, 0.03, 0.12]} />
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>
      <instancedMesh key={`b${lamps.length}`} ref={beams} args={[undefined, undefined, lamps.length]} raycast={() => null}>
        <cylinderGeometry args={[0.1, 0.42, 0.68, 16, 1, true]} />
        <meshBasicMaterial transparent opacity={0.2} blending={THREE.AdditiveBlending} depthWrite={false} side={THREE.DoubleSide} toneMapped={false} />
      </instancedMesh>
    </>
  );
}

/** Smoke in each compartment during a fire drill, from the fire model. */
function Smoke({ ctx, yOf, visible }: { ctx: LiveCtx; yOf: YOf; visible: (level: number) => boolean }) {
  const smoke = ctx.fire.s.smoke;
  return (
    <>
      {FLOORS.filter((f) => visible(f.level) && smoke[f.id]).flatMap((f) =>
        smoke[f.id].map((v, i) => {
          if (v < 0.02) return null;
          const n = smoke[f.id].length;
          const w = PLATE_W / n;
          const [x, z] = toWorld(w * (i + 0.5), PLATE_D / 2);
          return (
            <mesh key={`${f.id}${i}`} position={[x, yOf(f.level, 0.36), z]} raycast={() => null}>
              <boxGeometry args={[w * S - 0.04, 0.68, PLATE_D * S - 0.1]} />
              <meshBasicMaterial color="#8b9099" transparent opacity={Math.min(0.6, v * 0.65)} depthWrite={false} />
            </mesh>
          );
        }),
      )}
    </>
  );
}

export default function Services({
  ctx,
  twin,
  shown,
  yOf,
  visible,
  only,
  selected,
  onSelect,
}: {
  ctx: LiveCtx;
  twin: TwinEngine;
  only: number | null;
  shown: Record<string, boolean>;
  yOf: YOf;
  visible: (level: number) => boolean;
  selected: string | null;
  onSelect: (id: string) => void;
}) {
  const topology = twin.elec.cfg.topology;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const runs = useMemo(() => [...RUNS, ...loadRuns(twin)], [twin, topology]);
  const on = (id: ServiceId) => !!shown[id];
  return (
    <>
      {runs
        .filter((r) => on(r.service))
        .map((r) => {
          const l = r.live(ctx);
          return (
            <RunMesh
              key={r.id}
              run={r}
              yOf={yOf}
              visible={visible}
              only={only}
              flow={l.flow}
              state={l.state}
              color={l.color ?? r.color}
              text={l.text}
              selected={selected === r.id}
              onSelect={onSelect}
            />
          );
        })}
      {on('lighting') && <Lamps ctx={ctx} yOf={yOf} visible={visible} />}
      {(on('fire') || on('air')) && <Smoke ctx={ctx} yOf={yOf} visible={visible} />}
    </>
  );
}

export const yOfFactory =
  (floorY: (level: number, exploded: boolean) => number, roofTop: number, exploded: boolean): YOf =>
  (level, h) =>
    level === ROOF_LEVEL ? roofTop + h : floorY(level, exploded) + SLAB + h;
