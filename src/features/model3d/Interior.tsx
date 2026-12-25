/**
 * Interior (cut-away) view: floor plans with walls, corridor, cores, plant rooms and beds,
 * and a recognisable model of every modelled piece of equipment at its real location.
 * Models are built in plate units inside a group scaled by S, so 1 unit = 1 plate unit.
 */
import { Edges, Html } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { Children, isValidElement, memo, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BedStatus, Department, Status } from '@/domain/types';
import type { TwinEngine } from '@/engine/engine';
import { WARDS } from '@/seed/hospital';
import { BED_SLOTS, ROOM_LABELS, WALLS, whereIs, type Seg } from './floorPlan';
import { C, CORE, CORRIDOR, PLATE_D, PLATE_W, S, STAIRS, SUBSYSTEM_MARKERS, toWorld, type AssetPlacement } from './layout3d';
import type { Activity } from './services3d';
import { SLAB, reducedMotion, stop, useLabelPortal } from './sceneUtil';

export const WALL_H = 0.28;
const WALL_T = 0.022;

export const BED_COLORS: Record<BedStatus, string> = {
  occupied: '#5b9dff',
  available: '#3fbf7f',
  reserved: '#c27cf0',
  cleaning: '#e3a32b',
  out_of_service: '#6b7280',
};
export const BED_LEGEND = [
  { color: BED_COLORS.occupied, label: 'Bed occupied' },
  { color: BED_COLORS.available, label: 'Bed available' },
  { color: BED_COLORS.reserved, label: 'Reserved' },
  { color: BED_COLORS.cleaning, label: 'Cleaning' },
  { color: BED_COLORS.out_of_service, label: 'Out of service' },
];

// Floor plan ---------------------------------------------------------------

function Walls({ segs, y }: { segs: Seg[]; y: number }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    segs.forEach((s, i) => {
      const [x1, z1] = toWorld(s.x1, s.z1);
      const [x2, z2] = toWorld(s.x2, s.z2);
      const horiz = s.z1 === s.z2;
      const len = Math.hypot(x2 - x1, z2 - z1) + WALL_T;
      m.compose(new THREE.Vector3((x1 + x2) / 2, y + SLAB + WALL_H / 2, (z1 + z2) / 2), q, new THREE.Vector3(horiz ? len : WALL_T, 1, horiz ? WALL_T : len));
      ref.current!.setMatrixAt(i, m);
    });
    ref.current!.instanceMatrix.needsUpdate = true;
    ref.current!.computeBoundingSphere();
  }, [segs, y]);
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, segs.length]} raycast={() => null} castShadow receiveShadow>
      <boxGeometry args={[1, WALL_H, 1]} />
      <meshStandardMaterial color="#d7dde5" roughness={0.85} />
    </instancedMesh>
  );
}

function FlatRect({ x, z, w, d, y, color, opacity = 1, lift = 0.004 }: { x: number; z: number; w: number; d: number; y: number; color: string; opacity?: number; lift?: number }) {
  const [cx, cz] = toWorld(x + w / 2, z + d / 2);
  return (
    <mesh position={[cx, y + SLAB + lift, cz]} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null} receiveShadow>
      <planeGeometry args={[w * S, d * S]} />
      <meshStandardMaterial color={color} roughness={0.9} transparent={opacity < 1} opacity={opacity} depthWrite={opacity >= 1} polygonOffset polygonOffsetFactor={-1} />
    </mesh>
  );
}

const TREADS = STAIRS.flatMap((s) => Array.from({ length: 7 }, (_, k) => ({ x: s.x + s.w / 2, z: s.z + 0.56 + k * 0.75, w: s.w - 1.2 })));

/** Steps of every stair on a floor, drawn in one go. */
function Treads({ y }: { y: number }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const m = new THREE.Matrix4();
    const flat = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
    TREADS.forEach((t, i) => {
      const [x, z] = toWorld(t.x, t.z);
      ref.current!.setMatrixAt(i, m.compose(new THREE.Vector3(x, y + SLAB + 0.02, z), flat, new THREE.Vector3(t.w * S, 0.12 * S, 1)));
    });
    ref.current!.instanceMatrix.needsUpdate = true;
    ref.current!.computeBoundingSphere();
  }, [y]);
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, TREADS.length]} raycast={() => null} receiveShadow>
      <planeGeometry />
      <meshStandardMaterial color="#94a3b8" roughness={0.9} polygonOffset polygonOffsetFactor={-1} />
    </instancedMesh>
  );
}

/** Walls, corridor, cores and room names for one floor. */
export const FloorPlan = memo(function FloorPlan({ floorId, y, labels }: { floorId: string; y: number; labels: boolean }) {
  const portal = useLabelPortal();
  return (
    <group>
      <FlatRect x={0} z={CORRIDOR.z0} w={PLATE_W} d={CORRIDOR.z1 - CORRIDOR.z0} y={y} color="#c9d1db" opacity={0.55} lift={0.016} />
      <FlatRect x={CORE.x} z={CORE.z} w={CORE.w} d={CORE.d} y={y} color="#475569" lift={0.016} />
      {STAIRS.map((s, i) => (
        <FlatRect key={i} x={s.x} z={s.z} w={s.w} d={s.d} y={y} color="#3b4656" lift={0.016} />
      ))}
      <Treads y={y} />
      <Walls segs={WALLS.get(floorId) ?? []} y={y} />
      {labels &&
        (ROOM_LABELS.get(floorId) ?? []).map((l) => {
          const [x, z] = toWorld(l.x, l.z);
          return (
            <Html key={l.text} portal={portal} center position={[x, y + SLAB + WALL_H + 0.04, z]} style={{ pointerEvents: 'none' }} zIndexRange={[12, 0]}>
              <div className={`whitespace-nowrap rounded px-1 text-[10.5px] font-semibold ${l.kind === 'plant' ? 'bg-slate-900/80 text-amber-200' : 'bg-slate-900/70 text-slate-200'}`}>{l.text}</div>
            </Html>
          );
        })}
    </group>
  );
});

/** A department as a tinted floor area; click to select. */
export const DeptPatch = memo(function DeptPatch({ d, y, color, text, selected, label, onSelect }: { d: Department; y: number; color: string; text: string; selected: boolean; label: boolean; onSelect: (s: { kind: 'dept'; id: string }) => void }) {
  const [hover, setHover] = useState(false);
  const portal = useLabelPortal();
  const [x, z] = toWorld(d.plate.x + d.plate.w / 2, d.plate.z + d.plate.d / 2);
  return (
    <group position={[x, y + SLAB + 0.008, z]}>
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        receiveShadow
        onClick={(e) => {
          stop(e);
          onSelect({ kind: 'dept', id: d.id });
        }}
        onPointerOver={(e) => {
          e.stopPropagation();
          setHover(true);
          document.body.style.cursor = 'pointer';
        }}
        onPointerOut={() => {
          setHover(false);
          document.body.style.cursor = '';
        }}
      >
        <planeGeometry args={[d.plate.w * S - 0.03, d.plate.d * S - 0.03]} />
        <meshStandardMaterial
          color={color}
          emissive={color}
          emissiveIntensity={selected ? 0.35 : hover ? 0.2 : 0.06}
          roughness={0.95}
          transparent
          opacity={selected || hover ? 0.7 : 0.45}
          depthWrite={false}
        />
        {(selected || hover) && <Edges color={selected ? '#ffffff' : '#e2e8f0'} lineWidth={selected ? 3 : 1.5} />}
      </mesh>
      {(label || hover || selected) && (
        <Html portal={portal} center position={[0, WALL_H + 0.22, 0]} style={{ pointerEvents: 'none' }} zIndexRange={[20, 0]}>
          <div
            className={`whitespace-nowrap rounded border px-1.5 py-0.5 text-[11px] leading-tight shadow ${selected ? 'border-white bg-black/85 text-white' : 'border-white/20 bg-black/70 text-white'}`}
          >
            <b>{d.id}</b> {d.name}
            {text !== 'normal' && (
              <div className="text-[10.5px] font-semibold" style={{ color }}>
                {text.toUpperCase()}
              </div>
            )}
          </div>
        </Html>
      )}
    </group>
  );
});

/** Every configured bed on a floor, coloured by its live (simulated) status. */
export function Beds({ floorId, y, twin, v }: { floorId: string; y: number; twin: TwinEngine; v: number }) {
  const frames = useRef<THREE.InstancedMesh>(null);
  const covers = useRef<THREE.InstancedMesh>(null);
  const slots = useMemo(() => WARDS.filter((w) => w.floorId === floorId).flatMap((w) => (BED_SLOTS.get(w.id) ?? []).map((s, i) => ({ ...s, ward: w.id, i }))), [floorId]);
  useLayoutEffect(() => {
    if (!frames.current || !covers.current) return;
    const m = new THREE.Matrix4();
    slots.forEach((s, i) => {
      const [x, z] = toWorld(s.x, s.z);
      m.makeTranslation(x, y + SLAB + 0.03, z);
      frames.current!.setMatrixAt(i, m);
      m.makeTranslation(x, y + SLAB + 0.058, z + 0.03);
      covers.current!.setMatrixAt(i, m);
    });
    frames.current.instanceMatrix.needsUpdate = true;
    covers.current.instanceMatrix.needsUpdate = true;
    frames.current.computeBoundingSphere();
    covers.current.computeBoundingSphere();
  }, [slots, y]);
  useLayoutEffect(() => {
    if (!covers.current) return;
    const col = new THREE.Color();
    const byWard = new Map<string, ReturnType<TwinEngine['beds']['wardBeds']>>();
    slots.forEach((s, i) => {
      if (!byWard.has(s.ward)) byWard.set(s.ward, twin.beds.wardBeds(s.ward));
      const bed = byWard.get(s.ward)![s.i];
      col.set(bed ? BED_COLORS[bed.status] : '#334155');
      covers.current!.setColorAt(i, col);
    });
    if (covers.current.instanceColor) covers.current.instanceColor.needsUpdate = true;
  }, [slots, twin, v]);
  if (!slots.length) return null;
  return (
    <group>
      <instancedMesh ref={frames} args={[undefined, undefined, slots.length]} raycast={() => null} castShadow>
        <boxGeometry args={[0.11, 0.05, 0.21]} />
        <meshStandardMaterial color="#e8edf2" roughness={0.6} />
      </instancedMesh>
      <instancedMesh ref={covers} args={[undefined, undefined, slots.length]} raycast={() => null}>
        <boxGeometry args={[0.116, 0.012, 0.13]} />
        <meshStandardMaterial roughness={0.8} />
      </instancedMesh>
    </group>
  );
}

// Equipment models ---------------------------------------------------------

const DARK = '#2a313b';
const METAL = '#9aa5b1';
const STEEL = '#c6cdd5';

type V3 = [number, number, number];
interface BoxProps {
  p: V3;
  s: V3;
  c: string;
  m?: number;
  r?: number;
}
interface CylProps {
  p: V3;
  r: number;
  h: number;
  c: string;
  rot?: V3;
  m?: number;
  seg?: number;
}
/** Parts of a machine. They are not drawn one by one: `bake` turns a whole machine into a single mesh. */
const Box = (_: BoxProps) => null;
const Cyl = (_: CylProps) => null;

/** One mesh for all the parts under `node`, with the colour and finish of each part stored in its corners. */
function bake(node: ReactNode): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, at: THREE.Matrix4, c: string, metal: number, rough: number) => {
    const n = g.attributes.position.count;
    const { r, g: gr, b } = new THREE.Color(c);
    const color = new Float32Array(n * 3);
    const finish = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      color.set([r, gr, b], i * 3);
      finish.set([metal, rough], i * 2);
    }
    g.setAttribute('color', new THREE.BufferAttribute(color, 3));
    g.setAttribute('finish', new THREE.BufferAttribute(finish, 2));
    parts.push(g.applyMatrix4(at));
  };
  const place = (p: V3 = [0, 0, 0], rot: V3 = [0, 0, 0]) => new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rot)).setPosition(...p);
  const walk = (n: ReactNode, at: THREE.Matrix4) =>
    Children.forEach(n, (el) => {
      if (!isValidElement(el)) return;
      if (el.type === Box) {
        const q = el.props as BoxProps;
        add(new THREE.BoxGeometry(...q.s), at.clone().multiply(place(q.p)), q.c, q.m ?? 0.3, q.r ?? 0.55);
      } else if (el.type === Cyl) {
        const q = el.props as CylProps;
        add(new THREE.CylinderGeometry(q.r, q.r, q.h, q.seg ?? 20), at.clone().multiply(place(q.p, q.rot)), q.c, q.m ?? 0.4, 0.45);
      } else {
        // A fragment, or a group that moves its parts.
        const q = el.props as { position?: V3; children?: ReactNode };
        walk(q.children, q.position ? at.clone().multiply(place(q.position)) : at);
      }
    });
  walk(node, new THREE.Matrix4());
  return mergeGeometries(parts);
}

/** Shared by every machine, so the graphics card does not switch material between them. */
const MACHINE = (() => {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 finish;\nvarying vec2 vFinish;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvFinish = finish;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vFinish;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vFinish.y;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vFinish.x;');
  };
  return m;
})();

const baked = new Map<string, { r: number; h: number; body: THREE.BufferGeometry }>();
/** Model of a machine. Machines never change shape, so each is built once and kept. */
function machine(pl: AssetPlacement, color: string) {
  let m = baked.get(pl.asset.id);
  if (!m) {
    const { node, r, h } = modelFor(pl, color);
    baked.set(pl.asset.id, (m = { r, h, body: bake(node) }));
  }
  return m;
}

const ALONG_X: V3 = [0, 0, Math.PI / 2];

function cabinet(c: string, w: number, panels: number, h = 2.2, d = 0.8): ReactNode {
  return (
    <>
      <Box p={[0, 0.06, 0]} s={[w, 0.12, d]} c={DARK} />
      <Box p={[0, 0.12 + h / 2, 0]} s={[w, h, d]} c={c} m={0.2} />
      {Array.from({ length: panels - 1 }, (_, i) => (
        <Box key={i} p={[-w / 2 + (w / panels) * (i + 1), 0.12 + h / 2, d / 2 + 0.01]} s={[0.04, h - 0.1, 0.02]} c={DARK} />
      ))}
      {Array.from({ length: panels }, (_, i) => (
        <Box key={`h${i}`} p={[-w / 2 + (w / panels) * (i + 0.5), 0.12 + h * 0.72, d / 2 + 0.02]} s={[Math.min(0.5, w / panels - 0.2), 0.22, 0.02]} c="#1b2430" m={0.6} r={0.2} />
      ))}
    </>
  );
}

interface Model {
  node: ReactNode;
  /** Footprint radius and height, for the selection ring and beacon. */
  r: number;
  h: number;
}

function modelFor(p: AssetPlacement, c: string): Model {
  const t = p.asset.type.toLowerCase();
  if (t.includes('stair pressurisation'))
    return {
      r: 1.6,
      h: 2.2,
      node: (
        <>
          <Box p={[0, 0.1, 0]} s={[2.6, 0.2, 2.6]} c={DARK} />
          <Cyl p={[0, 1.1, 0]} r={1.1} h={1.8} c={METAL} />
        </>
      ),
    };
  if (t.includes('refrigerator') || t.includes('freezer'))
    return {
      r: 1.1,
      h: 2.4,
      node: (
        <>
          <Box p={[0, 1.15, 0]} s={[1.6, 2.2, 1.3]} c="#dfe5ea" m={0.15} />
          <Box p={[0, 1.2, 0.66]} s={[1.3, 1.7, 0.04]} c="#5b7f95" m={0.7} r={0.15} />
          <Box p={[0.55, 1.2, 0.71]} s={[0.07, 0.7, 0.06]} c={DARK} />
        </>
      ),
    };
  if (t.includes('server room'))
    return {
      r: 2,
      h: 2.5,
      node: (
        <>
          {[-1.2, 0, 1.2].map((x) => (
            <group key={x} position={[x, 0, 0]}>
              <Box p={[0, 1.15, 0]} s={[1.05, 2.3, 1.2]} c="#20262e" m={0.4} />
              {[0.4, 0.8, 1.2, 1.6, 2].map((yy) => (
                <Box key={yy} p={[0, yy, 0.61]} s={[0.85, 0.24, 0.02]} c="#39434f" />
              ))}
            </group>
          ))}
        </>
      ),
    };
  if (t.includes('computer room air')) return { r: 1.2, h: 2.4, node: cabinet('#c3ccd4', 1.7, 1) };
  if (t.includes('battery system')) return { r: 1.1, h: 2.4, node: cabinet('#8fa79a', 1.6, 2) };
  if (t.includes('server') || t.includes('recorder') || t.includes('access control panel')) return { r: 0.9, h: 2.4, node: cabinet('#39434f', 1.1, 1) };
  if (t === 'camera')
    return {
      r: 0.8,
      h: 2.9,
      node: (
        <>
          <Cyl p={[0, 1.3, 0]} r={0.05} h={2.6} c={STEEL} />
          <Box p={[0, 2.6, 0.2]} s={[0.35, 0.3, 0.8]} c="#e2e8f0" />
          <Cyl p={[0, 2.6, 0.64]} r={0.12} h={0.1} c="#111827" rot={[Math.PI / 2, 0, 0]} />
        </>
      ),
    };
  if (t === 'controlled door')
    return {
      r: 1.2,
      h: 2.6,
      node: (
        <>
          <Box p={[-0.95, 1.2, 0]} s={[0.12, 2.4, 0.3]} c={DARK} />
          <Box p={[0.95, 1.2, 0]} s={[0.12, 2.4, 0.3]} c={DARK} />
          <Box p={[0, 2.4, 0]} s={[2, 0.12, 0.3]} c={DARK} />
          <Box p={[0, 1.17, 0]} s={[1.75, 2.3, 0.08]} c="#9db0bf" m={0.2} />
        </>
      ),
    };
  if (t.includes('calorifier'))
    return {
      r: 1.5,
      h: 3.2,
      node: (
        <>
          <Cyl p={[0, 0.15, 0]} r={1.1} h={0.3} c={DARK} />
          <Cyl p={[0, 1.6, 0]} r={1.15} h={2.6} c="#c9a79b" m={0.35} seg={28} />
          <Box p={[0, 1.2, 1.15]} s={[0.6, 0.7, 0.2]} c={DARK} />
        </>
      ),
    };
  if (t.includes('generator'))
    return {
      r: 2.6,
      h: 2.9,
      node: (
        <>
          <Box p={[0, 0.15, 0]} s={[4.6, 0.3, 2]} c={DARK} />
          <Box p={[-0.45, 1.1, 0]} s={[3.4, 1.6, 1.8]} c={c} m={0.25} />
          <Box p={[1.7, 1.15, 0]} s={[0.8, 1.7, 1.8]} c={METAL} />
          <Box p={[2.11, 1.15, 0]} s={[0.04, 1.3, 1.5]} c={DARK} />
          <Cyl p={[-1.3, 2.35, 0.4]} r={0.15} h={1.1} c={STEEL} />
          <Box p={[-0.45, 1.3, 0.91]} s={[2.6, 0.06, 0.02]} c={DARK} />
        </>
      ),
    };
  if (t.includes('transformer'))
    return {
      r: 1.6,
      h: 2.6,
      node: (
        <>
          <Box p={[0, 0.08, 0]} s={[2, 0.15, 1.5]} c={DARK} />
          <Box p={[0, 1.05, 0]} s={[1.7, 1.8, 1.1]} c={c} m={0.3} />
          {[-0.6, -0.3, 0, 0.3, 0.6].flatMap((x) => [<Box key={`a${x}`} p={[x, 1, 0.75]} s={[0.07, 1.4, 0.4]} c={METAL} />, <Box key={`b${x}`} p={[x, 1, -0.75]} s={[0.07, 1.4, 0.4]} c={METAL} />])}
          {[-0.5, 0, 0.5].map((x) => (
            <Cyl key={x} p={[x, 2.2, 0]} r={0.09} h={0.5} c="#d9c7a5" m={0.1} />
          ))}
        </>
      ),
    };
  if (t.includes('switchboard')) return { r: 2.4, h: 2.5, node: cabinet(c, 4.2, 5) };
  if (t.includes('transfer switch')) return { r: 1.1, h: 2.5, node: cabinet(c, 1.6, 2) };
  if (t.includes('distribution board') || t.includes('bus section')) return { r: 0.9, h: 2.4, node: cabinet(c, 1.3, 1, 2) };
  if (t.includes('utility incomer'))
    return {
      r: 1.1,
      h: 2.5,
      node: (
        <>
          {cabinet(c, 1.6, 1)}
          <Box p={[0, 1.2, 0.42]} s={[1.2, 0.12, 0.02]} c="#f5c542" m={0} />
        </>
      ),
    };
  if (t.includes('ups'))
    return {
      r: 1.8,
      h: 2.5,
      node: (
        <>
          {cabinet(c, 1.8, 2)}
          {[-0.5, 0.5].map((x) => (
            <group key={x} position={[x * 1.9, 0, 1.5]}>
              <Box p={[0, 0.75, 0]} s={[1.6, 1.5, 0.55]} c={METAL} />
              {[0.35, 0.7, 1.05, 1.4].map((yy) => (
                <Box key={yy} p={[0, yy, 0.29]} s={[1.5, 0.22, 0.02]} c="#20262e" />
              ))}
            </group>
          ))}
        </>
      ),
    };
  if (t.includes('chiller'))
    return {
      r: 2.6,
      h: 2.2,
      node: (
        <>
          <Box p={[0, 0.12, 0]} s={[4.4, 0.25, 1.8]} c={DARK} />
          <Cyl p={[0, 0.75, -0.42]} r={0.48} h={3.8} c={c} rot={ALONG_X} />
          <Cyl p={[0, 0.75, 0.45]} r={0.48} h={3.8} c={METAL} rot={ALONG_X} />
          <Box p={[-0.4, 1.55, 0]} s={[1.3, 0.6, 0.9]} c={STEEL} />
          <Box p={[2.25, 0.85, 0]} s={[0.3, 1.4, 0.9]} c={DARK} />
        </>
      ),
    };
  if (t.includes('cooling tower'))
    return {
      r: 3,
      h: 3.4,
      node: (
        <>
          <Box p={[0, 0.2, 0]} s={[3.6, 0.4, 3.2]} c={DARK} />
          <Box p={[0, 1.5, 0]} s={[3.4, 2.2, 3]} c={METAL} />
          {[0.7, 1.1, 1.5, 1.9].map((yy) => (
            <Box key={yy} p={[0, yy, 1.52]} s={[3, 0.14, 0.04]} c={DARK} />
          ))}
          <Cyl p={[0, 2.85, 0]} r={1.15} h={0.5} c={c} />
        </>
      ),
    };
  if (t.includes('pump'))
    return {
      r: 1.2,
      h: 1.6,
      node: (
        <>
          <Box p={[0, 0.1, 0]} s={[1.9, 0.2, 0.9]} c={DARK} />
          <Cyl p={[-0.35, 0.55, 0]} r={0.34} h={1} c={c} rot={ALONG_X} />
          <Cyl p={[0.55, 0.55, 0]} r={0.42} h={0.36} c={METAL} rot={ALONG_X} />
          <Cyl p={[0.55, 1.15, 0]} r={0.12} h={0.9} c={STEEL} />
        </>
      ),
    };
  if (t.includes('air handling'))
    return {
      r: 2.8,
      h: 2.6,
      node: (
        <>
          <Box p={[0, 0.08, 0]} s={[5.2, 0.15, 1.9]} c={DARK} />
          <Box p={[0, 0.95, 0]} s={[5, 1.6, 1.8]} c={c} m={0.25} />
          {[-1.25, 0, 1.25].map((x) => (
            <Box key={x} p={[x, 0.95, 0.91]} s={[0.04, 1.5, 0.02]} c={DARK} />
          ))}
          <Box p={[1.8, 2.15, 0]} s={[1.1, 0.8, 1.1]} c={METAL} />
          <Box p={[-1.8, 2.05, 0]} s={[0.9, 0.6, 0.9]} c={METAL} />
        </>
      ),
    };
  if (t.includes('tank')) {
    const big = p.asset.locationId === 'RM-ROOF';
    const r = big ? 3.6 : 2.3;
    const h = big ? 6 : 2.6;
    return {
      r: r + 0.3,
      h: h + 0.3,
      node: (
        <>
          <Cyl p={[0, h / 2, 0]} r={r} h={h} c={c} m={0.2} seg={32} />
          <Cyl p={[0, h + 0.05, 0]} r={r * 0.96} h={0.1} c={DARK} seg={32} />
          <Box p={[r + 0.05, h / 2, 0]} s={[0.08, h, 0.4]} c={STEEL} />
        </>
      ),
    };
  }
  if (t.includes('evaporator'))
    return {
      r: 1.9,
      h: 4,
      node: (
        <>
          {[0, 1, 2].map((i) => {
            const a = (i / 3) * Math.PI * 2;
            return <Cyl key={i} p={[Math.cos(a) * 0.55, 0.3, Math.sin(a) * 0.55]} r={0.06} h={0.6} c={DARK} />;
          })}
          <Cyl p={[0, 2.1, 0]} r={0.75} h={3.2} c="#eef1f4" m={0.15} seg={28} />
          <Cyl p={[0, 2.4, 0]} r={0.77} h={0.25} c={c} />
          {[-0.35, 0, 0.35].map((z) => (
            <Box key={z} p={[1.45, 1.1, z]} s={[0.25, 2, 0.25]} c={STEEL} />
          ))}
        </>
      ),
    };
  if (t.includes('manifold'))
    return {
      r: 1.8,
      h: 2,
      node: (
        <>
          <Box p={[0, 0.05, 0]} s={[3.2, 0.1, 0.9]} c={DARK} />
          {[-0.2, 0.2].flatMap((z) => [-1.2, -0.6, 0, 0.6, 1.2].map((x) => <Cyl key={`${x}${z}`} p={[x, 0.85, z]} r={0.16} h={1.5} c={c} />))}
          <Cyl p={[0, 1.7, 0]} r={0.07} h={3} c={STEEL} rot={ALONG_X} />
        </>
      ),
    };
  if (t.includes('compressor') || t.includes('vacuum'))
    return {
      r: 1.8,
      h: 2.2,
      node: (
        <>
          <Box p={[0, 0.12, 0]} s={[3, 0.25, 1.6]} c={DARK} />
          <Box p={[-0.6, 0.75, 0]} s={[1.3, 1, 1.1]} c={c} m={0.2} />
          <Cyl p={[0.9, 1.15, 0]} r={0.45} h={1.8} c={METAL} />
          <Cyl p={[-0.6, 1.4, 0]} r={0.12} h={0.4} c={STEEL} />
        </>
      ),
    };
  if (t.includes('treatment'))
    return {
      r: 1.9,
      h: 2,
      node: (
        <>
          <Box p={[0, 0.1, 0]} s={[3.4, 0.2, 1.4]} c={DARK} />
          <Cyl p={[-1, 1, 0]} r={0.4} h={1.6} c={c} />
          <Cyl p={[-0.1, 1, 0]} r={0.4} h={1.6} c={c} />
          <Cyl p={[1, 0.7, 0]} r={0.16} h={1.4} c={STEEL} rot={ALONG_X} />
        </>
      ),
    };
  if (t.includes('mains connection'))
    return {
      r: 1.2,
      h: 1.2,
      node: (
        <>
          <Cyl p={[0, 0.5, 0]} r={0.16} h={2.2} c={STEEL} rot={ALONG_X} />
          <Box p={[0, 0.55, 0]} s={[0.6, 0.6, 0.45]} c={c} />
          <Cyl p={[0.6, 0.85, 0]} r={0.05} h={0.5} c={DARK} />
        </>
      ),
    };
  if (t.includes('lift'))
    return {
      r: 1,
      h: 1.6,
      node: (
        <>
          <Box p={[0, 0.1, 0]} s={[1.5, 0.2, 1.3]} c={DARK} />
          <Box p={[-0.2, 0.6, 0]} s={[0.8, 0.8, 0.8]} c={c} />
          <Cyl p={[0.45, 0.65, 0]} r={0.35} h={0.25} c={METAL} rot={ALONG_X} />
        </>
      ),
    };
  // Wall-mounted panels: zone valve / alarm panels, fire panels, water zone meters.
  return {
    r: 0.9,
    h: 2.6,
    node: (
      <>
        <Box p={[0, 1.7, 0]} s={[1.2, 1.3, 0.3]} c={c} m={0.2} />
        <Box p={[0, 1.85, 0.16]} s={[0.8, 0.45, 0.02]} c="#0f1720" m={0.6} r={0.2} />
        <Box p={[0, 1.35, 0.16]} s={[0.8, 0.1, 0.02]} c={STEEL} />
      </>
    ),
  };
}

/** Where the turning part of a machine sits on its model: position, radius and whether it lies flat. */
function rotorFor(type: string): { p: V3; r: number; axis: 'x' | 'y' | 'z' } | null {
  const t = type.toLowerCase();
  if (t.includes('cooling tower')) return { p: [0, 3.15, 0], r: 1.05, axis: 'y' };
  if (t.includes('stair pressurisation')) return { p: [0, 2.05, 0], r: 0.95, axis: 'y' };
  if (t.includes('pump') && !t.includes('vacuum')) return { p: [-0.92, 0.55, 0], r: 0.36, axis: 'x' };
  if (t.includes('generator')) return { p: [2.16, 1.15, 0], r: 0.62, axis: 'x' };
  if (t.includes('air handling')) return { p: [0.62, 0.95, 0.96], r: 0.56, axis: 'z' };
  if (t.includes('chiller')) return { p: [0.32, 1.55, 0], r: 0.4, axis: 'x' };
  if (t.includes('compressor') || t.includes('vacuum')) return { p: [-0.6, 0.75, 0.6], r: 0.42, axis: 'z' };
  if (t.includes('computer room air')) return { p: [0, 0.75, 0.45], r: 0.5, axis: 'z' };
  if (t.includes('refrigerator') || t.includes('freezer')) return { p: [0, 2.3, 0], r: 0.4, axis: 'y' };
  return null;
}
const ROT: Record<'x' | 'y' | 'z', V3> = { x: [0, Math.PI / 2, 0], y: [-Math.PI / 2, 0, 0], z: [0, 0, 0] };

/** Fan or motor blades. One blade is pale, so a slow turn is easy to see. */
function Rotor({ p, r, axis, spin }: { p: V3; r: number; axis: 'x' | 'y' | 'z'; spin: number }) {
  const ref = useRef<THREE.Group>(null);
  const v = useRef(0);
  useFrame((_, dt) => {
    // Machines take a moment to speed up and run down.
    v.current += (spin - v.current) * Math.min(1, dt * 1.5);
    if (ref.current && !reducedMotion) ref.current.rotation.z -= Math.min(dt, 0.1) * v.current * 9;
  });
  return (
    <group position={p} rotation={ROT[axis]}>
      <mesh raycast={() => null}>
        <circleGeometry args={[r * 1.08, 24]} />
        <meshStandardMaterial color="#151b22" side={THREE.DoubleSide} />
      </mesh>
      <group ref={ref} position={[0, 0, 0.03]}>
        {[0, 1].map((i) => (
          <mesh key={i} rotation={[0, 0, (i * Math.PI) / 2]} raycast={() => null}>
            <planeGeometry args={[r * 0.36, r * 1.9]} />
            <meshStandardMaterial color={i === 0 && spin > 0 ? '#eaf4ff' : spin > 0 ? '#9fb4c6' : '#5b6572'} side={THREE.DoubleSide} />
          </mesh>
        ))}
      </group>
    </group>
  );
}

/** Level gauge beside a tank. */
function Gauge({ fill, r, h }: { fill: number; r: number; h: number }) {
  const f = Math.max(0.01, Math.min(1, fill));
  return (
    <group position={[r * 0.72, 0.15, r * 0.72]}>
      <mesh position={[0, h / 2, 0]} raycast={() => null}>
        <boxGeometry args={[0.5, h, 0.5]} />
        <meshStandardMaterial color="#0f1720" />
      </mesh>
      <mesh position={[0, (h * f) / 2, 0.02]} raycast={() => null}>
        <boxGeometry args={[0.36, h * f, 0.52]} />
        <meshStandardMaterial color="#7cc4f5" emissive="#3f95d8" emissiveIntensity={0.5} />
      </mesh>
    </group>
  );
}

/** One piece of equipment at its placement: model, alarm beacon, selection ring and label. */
export const Equipment = memo(function Equipment({ pl, y, status, selected, showLabel, act, onSelect }: { pl: AssetPlacement; y: number; status: Status; selected: boolean; showLabel: boolean; act?: Activity; onSelect: (s: { kind: 'asset'; id: string }) => void }) {
  const [hover, setHover] = useState(false);
  const portal = useLabelPortal();
  const color = SUBSYSTEM_MARKERS.find((m) => m.id === pl.asset.subsystem)?.color ?? '#e2e8f0';
  const model = machine(pl, color);
  const rotor = useMemo(() => rotorFor(pl.asset.type), [pl]);
  const [x, z] = toWorld(pl.x, pl.z);
  const alarm = status === 'critical' ? C.critical : status === 'warning' ? C.warning : null;
  const beacon = useRef<THREE.Mesh>(null);
  const ring = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    if (beacon.current && !reducedMotion) {
      beacon.current.rotation.y = t * 2;
      beacon.current.position.y = model.h + 0.7 + Math.sin(t * 3) * 0.2;
    }
    if (ring.current && !reducedMotion) ring.current.scale.setScalar(1 + 0.08 * Math.sin(t * 4));
  });
  return (
    <group position={[x, y + SLAB + 0.001, z]}>
      <group
        scale={S}
        onClick={(e) => {
          stop(e);
          onSelect({ kind: 'asset', id: pl.asset.id });
        }}
        onPointerOver={(e) => {
          e.stopPropagation();
          setHover(true);
          document.body.style.cursor = 'pointer';
        }}
        onPointerOut={() => {
          setHover(false);
          document.body.style.cursor = '';
        }}
      >
        <mesh geometry={model.body} material={MACHINE} castShadow receiveShadow />
        {rotor && act?.spin !== undefined && <Rotor {...rotor} spin={act.spin} />}
        {act?.fill !== undefined && <Gauge fill={act.fill} r={model.r - 0.3} h={model.h - 0.6} />}
        {act?.lamp && (
          <mesh position={[0, model.h + 0.15, 0]} raycast={() => null}>
            <sphereGeometry args={[0.28, 12, 8]} />
            <meshStandardMaterial color={act.lamp} emissive={act.lamp} emissiveIntensity={0.9} toneMapped={false} />
          </mesh>
        )}
        {(selected || hover) && (
          <mesh ref={ring} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.05, 0]} raycast={() => null}>
            <ringGeometry args={[model.r + 0.25, model.r + 0.55, 40]} />
            <meshBasicMaterial color={selected ? '#ffffff' : '#93c5fd'} transparent opacity={0.9} toneMapped={false} />
          </mesh>
        )}
        {alarm && (
          <mesh ref={beacon} position={[0, model.h + 0.7, 0]} raycast={() => null}>
            <octahedronGeometry args={[0.55]} />
            <meshStandardMaterial color={alarm} emissive={alarm} emissiveIntensity={1.6} toneMapped={false} />
          </mesh>
        )}
      </group>
      {(showLabel || selected || hover) && (
        <Html portal={portal} center position={[0, model.h * S + (alarm ? 0.22 : 0.1), 0]} style={{ pointerEvents: 'none' }} zIndexRange={[30, 0]}>
          <div
            className={`whitespace-nowrap rounded border px-1 py-px text-[10.5px] leading-tight shadow ${selected ? 'bg-black/90 text-white' : 'bg-black/75 text-white'}`}
            style={{ borderColor: selected ? '#fff' : color }}
          >
            <span className="font-mono font-semibold">{pl.asset.id}</span>
            {alarm && <span style={{ color: alarm }}> · {status.toUpperCase()}</span>}
            {(selected || hover) && (
              <span className="block text-[10px] text-slate-300">
                {pl.asset.name} · {whereIs(pl)}
              </span>
            )}
          </div>
        </Html>
      )}
    </group>
  );
}, sameEquipment);

/** `act` is worked out again on every update, so it is compared by value. Changes too small to see are skipped. */
const close = (a = -1, b = -1) => Math.abs(a - b) < 0.01 && (a === 0) === (b === 0);
function sameEquipment(a: { act?: Activity }, b: { act?: Activity }): boolean {
  const { act: x, ...p } = a as Record<string, unknown> & { act?: Activity };
  const { act: y, ...q } = b as Record<string, unknown> & { act?: Activity };
  return Object.keys(q).every((k) => Object.is(p[k], q[k])) && close(x?.spin, y?.spin) && close(x?.fill, y?.fill) && x?.lamp === y?.lamp;
}

/** Plate outline used when a floor is shown as a plan: a lighter finish than the structural slab. */
export function PlanFinish({ y }: { y: number }) {
  const [cx, cz] = toWorld(PLATE_W / 2, PLATE_D / 2);
  return (
    <mesh position={[cx, y + SLAB + 0.002, cz]} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null} receiveShadow>
      <planeGeometry args={[PLATE_W * S, PLATE_D * S]} />
      <meshStandardMaterial color="#59667a" roughness={0.95} />
    </mesh>
  );
}
