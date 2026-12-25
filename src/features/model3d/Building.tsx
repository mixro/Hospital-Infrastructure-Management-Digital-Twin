import { Edges, Html, OrbitControls, PerformanceMonitor } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { forwardRef, memo, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ComponentRef, type RefObject } from 'react';
import * as THREE from 'three';
import type { Department } from '@/domain/types';
import type { TwinEngine } from '@/engine/engine';
import type { HvacModel } from '@/engine/subsystems/hvac';
import type { LiftModel } from '@/engine/subsystems/lifts';
import { getModel } from '@/engine/subsystems';
import { LIFTS } from '@/seed/subsystemAssets';
import {
  C,
  CORE,
  DEPARTMENTS,
  LIFT_X,
  FLOORS,
  PLACEMENTS,
  PLATE_D,
  PLATE_W,
  ROOF_LEVEL,
  ROOM_PLATE,
  S,
  SUBSYSTEM_MARKERS,
  assetStatus,
  floorY,
  overlayColor,
  placementById,
  toWorld,
  type DeptState,
  type Overlay,
} from './layout3d';
import { Glide } from '../schematic/anim';
import { Beds, DeptPatch, Equipment, FloorPlan, PlanFinish } from './Interior';
import Services, { yOfFactory } from './Services';
import { SERVICES, activityOf, inService, liveCtx } from './services3d';
import { LabelLayer, SLAB, reducedMotion, stop, useLabelPortal } from './sceneUtil';

export type Selection = { kind: 'dept' | 'asset' | 'run'; id: string } | null;
export type ViewMode = 'exterior' | 'xray' | 'interior' | 'services';
/** Where the camera flies: an asset, a floor (or RF for the roof), or home when empty. */
export interface FlySpec {
  asset?: string;
  floor?: string;
  /** A place in plate units, for stops that are not at one machine. */
  spot?: { x: number; z: number; level: number };
}

export interface SceneProps {
  twin: TwinEngine;
  v: number;
  mode: ViewMode;
  overlay: Overlay;
  exploded: boolean;
  visible: Record<string, boolean>;
  focus: string | null;
  markers: Record<string, boolean>;
  /** Services drawn in the services view. */
  services: Record<string, boolean>;
  labels: boolean;
  autoRotate: boolean;
  states: Map<string, DeptState>;
  selection: Selection;
  onSelect: (s: Selection) => void;
}

export interface BuildingHandle {
  reset: () => void;
  flyTo: (spec: FlySpec) => void;
  /** Fly again to the last destination, e.g. after floors move apart. */
  refly: () => void;
}

const DEPT_H = 0.68;
const FACADE_H = 0.8;
const HW = (PLATE_W * S) / 2 + 0.08; // facade half width
const HD = (PLATE_D * S) / 2 + 0.08; // facade half depth
const CAM_HOME = new THREE.Vector3(13, 9.5, 15.5);
const CAM_START = new THREE.Vector3(30, 22, 34);
type OrbitControlsImpl = ComponentRef<typeof OrbitControls>;

/** Text drawn onto a canvas texture: no font files or network requests needed. */
function useTextTexture(text: string, o: { w: number; h: number; fg: string; bg?: string; font: string }) {
  return useMemo(() => {
    const c = document.createElement('canvas');
    c.width = o.w;
    c.height = o.h;
    const g = c.getContext('2d')!;
    if (o.bg) {
      g.fillStyle = o.bg;
      g.fillRect(0, 0, o.w, o.h);
    }
    g.fillStyle = o.fg;
    g.font = o.font;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, o.w / 2, o.h / 2 + 2);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  }, [text, o.w, o.h, o.fg, o.bg, o.font]);
}

// Lighting state of a department in the exterior view: lit, dimmed, dark or alarm.
interface Look {
  color: string;
  emissive: number;
  pulse: boolean;
  text: string;
}

function exteriorLook(t: TwinEngine, d: Department, st: DeptState): Look {
  const p = t.deptPower.find((x) => x.departmentId === d.id);
  if (p?.state === 'no_supply') return { color: '#10151c', emissive: 0, pulse: false, text: 'no supply (dark)' };
  if (st.status === 'critical') return { color: C.critical, emissive: 0.9, pulse: true, text: 'critical' };
  if (st.status === 'warning') return { color: C.warning, emissive: 0.7, pulse: false, text: 'warning' };
  if (p?.state === 'ups_battery' || p?.state === 'partial') return { color: '#f2c77d', emissive: 0.32, pulse: false, text: p.label.toLowerCase() };
  if (p?.state === 'generator') return { color: '#ffd9a1', emissive: 0.55, pulse: false, text: 'on generator' };
  return { color: '#ffe6bd', emissive: 0.8, pulse: false, text: 'normal' };
}

const DeptBox = memo(function DeptBox({
  d,
  y,
  look,
  mode,
  dim,
  selected,
  label,
  onSelect,
}: {
  d: Department;
  y: number;
  /** Compared by value below: it is worked out again on every update. */
  look: Look;
  mode: ViewMode;
  dim: boolean;
  selected: boolean;
  label: boolean;
  onSelect: (s: Selection) => void;
}) {
  const [hover, setHover] = useState(false);
  const portal = useLabelPortal();
  const mat = useRef<THREE.MeshStandardMaterial>(null);
  const [x, z] = toWorld(d.plate.x + d.plate.w / 2, d.plate.z + d.plate.d / 2);
  const w = d.plate.w * S - 0.06;
  const dd = d.plate.d * S - 0.06;
  const ext = mode === 'exterior';
  useFrame(({ clock }) => {
    if (!mat.current) return;
    const k = look.pulse && !reducedMotion ? 0.55 + 0.45 * Math.sin(clock.elapsedTime * 4) : 1;
    mat.current.emissiveIntensity = (ext ? look.emissive : look.pulse ? 0.35 : 0.08) * k * (dim ? 0.15 : 1) + (selected ? 0.25 : 0);
  });
  return (
    <group position={[x, y + SLAB + DEPT_H / 2, z]}>
      <mesh
        castShadow={!ext}
        onClick={(e) => {
          stop(e);
          if (!dim) onSelect({ kind: 'dept', id: d.id });
        }}
        onPointerOver={(e) => {
          e.stopPropagation();
          if (!dim) {
            setHover(true);
            document.body.style.cursor = 'pointer';
          }
        }}
        onPointerOut={() => {
          setHover(false);
          document.body.style.cursor = '';
        }}
      >
        <boxGeometry args={[w, DEPT_H, dd]} />
        <meshStandardMaterial ref={mat} color={look.color} emissive={look.color} roughness={0.9} transparent opacity={dim ? 0.08 : ext ? 0.95 : selected || hover ? 0.95 : 0.8} depthWrite={!dim} />
        {!dim && (!ext || selected || hover) && <Edges color={selected ? '#ffffff' : hover ? '#e2e8f0' : '#0b0f14'} lineWidth={selected ? 3 : 1} />}
      </mesh>
      {((label && !ext) || hover || selected) && !dim && (
        <Html portal={portal} center distanceFactor={11} position={[0, DEPT_H / 2 + 0.2, 0]} style={{ pointerEvents: 'none' }} zIndexRange={[20, 0]}>
          <div
            className={`whitespace-nowrap rounded border px-1.5 py-0.5 text-[11px] leading-tight shadow ${selected ? 'border-white bg-black/85 text-white' : 'border-white/20 bg-black/70 text-white'}`}
          >
            <b>{d.id}</b> {d.name}
            {look.text !== 'normal' && (
              <div className="text-[10.5px] font-semibold" style={{ color: look.color === '#10151c' ? '#94a3b8' : look.color }}>
                {look.text.toUpperCase()}
              </div>
            )}
          </div>
        </Html>
      )}
    </group>
  );
}, sameExceptLook);

function sameExceptLook<P extends { look: Look }>(a: P, b: P): boolean {
  return (Object.keys(b) as (keyof P)[]).every((k) => (k === 'look' ? (Object.keys(b.look) as (keyof Look)[]).every((q) => a.look[q] === b.look[q]) : Object.is(a[k], b[k])));
}

// Floor: slab edge, curtain wall, mullions, corner columns.
const MULLION_STEP = 0.42;
const MULLIONS = (() => {
  const pts: [number, number][] = [];
  for (let x = -HW; x <= HW + 1e-6; x += MULLION_STEP) pts.push([x, HD], [x, -HD]);
  for (let z = -HD + MULLION_STEP; z < HD - 1e-6; z += MULLION_STEP) pts.push([HW, z], [-HW, z]);
  return pts;
})();

function Mullions({ y, opacity }: { y: number; opacity: number }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const m = new THREE.Matrix4();
    MULLIONS.forEach(([x, z], i) => {
      m.makeTranslation(x, y + SLAB + FACADE_H / 2, z);
      ref.current!.setMatrixAt(i, m);
    });
    ref.current!.instanceMatrix.needsUpdate = true;
  }, [y]);
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, MULLIONS.length]} raycast={() => null} castShadow>
      <boxGeometry args={[0.035, FACADE_H, 0.035]} />
      <meshStandardMaterial color="#b9c2cc" metalness={0.6} roughness={0.35} transparent opacity={opacity} />
    </instancedMesh>
  );
}

const Floor = memo(function Floor({ level, y, mode, dim, name }: { level: number; y: number; mode: ViewMode; dim: boolean; name: string }) {
  const portal = useLabelPortal();
  const ext = mode === 'exterior';
  const inside = mode === 'interior';
  const glassOpacity = dim ? 0.03 : ext ? 0.42 : inside ? 0.035 : 0.07;
  const frameOpacity = dim ? 0.05 : ext ? 1 : inside ? 0.5 : 0.25;
  const W = HW * 2;
  const D = HD * 2;
  return (
    <group>
      <mesh position={[0, y + SLAB / 2, 0]} raycast={() => null} castShadow={mode !== 'services'} receiveShadow>
        <boxGeometry args={[W + 0.1, SLAB, D + 0.1]} />
        <meshStandardMaterial
          color={ext ? '#d3d8de' : inside ? '#3a4452' : '#1e2733'}
          roughness={0.8}
          transparent
          opacity={dim ? 0.1 : ext ? 1 : mode === 'services' ? 0.22 : 0.9}
          depthWrite={!dim && mode !== 'services'}
        />
      </mesh>
      <mesh position={[0, y + SLAB + FACADE_H / 2, 0]} raycast={() => null}>
        <boxGeometry args={[W, FACADE_H, D]} />
        <meshStandardMaterial color="#5f86a6" metalness={0.55} roughness={0.08} transparent opacity={glassOpacity} depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
      {!inside && mode !== 'services' && <Mullions y={y} opacity={frameOpacity} />}
      {[
        [-HW, -HD],
        [HW, -HD],
        [-HW, HD],
        [HW, HD],
      ].map(([cx, cz], i) => (
        <mesh key={i} position={[cx, y + SLAB + FACADE_H / 2, cz]} raycast={() => null} castShadow>
          <boxGeometry args={[0.14, FACADE_H, 0.14]} />
          <meshStandardMaterial color="#c9ced6" roughness={0.7} transparent opacity={frameOpacity} />
        </mesh>
      ))}
      {!ext && !dim && (
        <Html portal={portal} position={[-HW - 0.5, y + 0.3, HD]} center style={{ pointerEvents: 'none' }} zIndexRange={[10, 0]}>
          <div className="whitespace-nowrap rounded bg-black/60 px-1 text-[11px] font-semibold text-white" title={name}>
            {FLOORS.find((f) => f.level === level)?.id}
          </div>
        </Html>
      )}
    </group>
  );
});

const RoomBox = memo(function RoomBox({ id, y, dim }: { id: string; y: number; dim: boolean }) {
  const r = ROOM_PLATE[id];
  const [x, z] = toWorld(r.x + r.w / 2, r.z + r.d / 2);
  return (
    <mesh position={[x, y + SLAB + 0.01, z]} raycast={() => null}>
      <boxGeometry args={[r.w * S - 0.1, 0.02, r.d * S - 0.1]} />
      <meshStandardMaterial color="#64748b" transparent opacity={dim ? 0.05 : 0.35} />
    </mesh>
  );
});

// Roof: parapet, plant, helipad, signage, aviation light.
function Fan({ x, y, z, running }: { x: number; y: number; z: number; running: boolean }) {
  const ref = useRef<THREE.Group>(null);
  useFrame((_, dt) => {
    if (ref.current && running && !reducedMotion) ref.current.rotation.y += dt * 9;
  });
  return (
    <group position={[x, y, z]}>
      <mesh raycast={() => null}>
        <cylinderGeometry args={[0.2, 0.2, 0.04, 20]} />
        <meshStandardMaterial color="#20262e" />
      </mesh>
      <group ref={ref} position={[0, 0.03, 0]}>
        {[0, 1, 2].map((i) => (
          <mesh key={i} rotation={[0, (i * Math.PI * 2) / 3, 0]} raycast={() => null}>
            <boxGeometry args={[0.36, 0.01, 0.06]} />
            <meshStandardMaterial color="#9aa4af" metalness={0.6} />
          </mesh>
        ))}
      </group>
    </group>
  );
}

function Blink({ position, color, period = 1.6, phase = 0, size = 0.05 }: { position: [number, number, number]; color: string; period?: number; phase?: number; size?: number }) {
  const mat = useRef<THREE.MeshStandardMaterial>(null);
  useFrame(({ clock }) => {
    if (!mat.current) return;
    const on = reducedMotion || ((clock.elapsedTime + phase) % period) / period < 0.35;
    mat.current.emissiveIntensity = on ? 3 : 0.15;
  });
  return (
    <mesh position={position} raycast={() => null}>
      <sphereGeometry args={[size, 10, 10]} />
      <meshStandardMaterial ref={mat} color={color} emissive={color} emissiveIntensity={2} toneMapped={false} />
    </mesh>
  );
}

const Roof = memo(function Roof({ y, dim, cut, plant, tower1, tower2 }: { y: number; dim: boolean; cut: boolean; plant: boolean; tower1: boolean; tower2: boolean }) {
  const sign = useTextTexture('MERIDIAN REFERRAL HOSPITAL', { w: 1024, h: 96, fg: '#f8fafc', font: '600 64px "Barlow Semi Condensed", Arial, sans-serif' });
  const cross = useTextTexture('+', { w: 128, h: 128, fg: '#ffffff', bg: '#d62839', font: 'bold 128px Arial, sans-serif' });
  const heli = useTextTexture('H', { w: 256, h: 256, fg: '#f8fafc', font: 'bold 190px Arial, sans-serif' });
  const o = dim ? 0.08 : 1;
  const W = HW * 2;
  const D = HD * 2;
  const top = y + 0.12;
  return (
    <group>
      <mesh position={[0, y + 0.06, 0]} raycast={() => null} receiveShadow castShadow={!dim}>
        <boxGeometry args={[W + 0.1, 0.12, D + 0.1]} />
        <meshStandardMaterial color="#3a424d" roughness={0.95} transparent opacity={o} />
      </mesh>
      {[
        [0, HD + 0.03, W + 0.16, 0.06],
        [0, -HD - 0.03, W + 0.16, 0.06],
        [HW + 0.03, 0, 0.06, D],
        [-HW - 0.03, 0, 0.06, D],
      ].map(([px, pz, w, d], i) => (
        <mesh key={i} position={[px, top + 0.09, pz]} raycast={() => null} castShadow>
          <boxGeometry args={[w, 0.18, d]} />
          <meshStandardMaterial color="#d3d8de" transparent opacity={o} />
        </mesh>
      ))}
      <mesh position={[0.4, top + 0.4, -0.65]} raycast={() => null} castShadow={!cut}>
        <boxGeometry args={[2.05, 0.8, 0.8]} />
        <meshStandardMaterial color="#cfd5dc" roughness={0.8} transparent opacity={cut ? Math.min(o, 0.18) : o} depthWrite={!cut} />
      </mesh>
      <mesh position={[0.4, top + 0.45, -0.248]} raycast={() => null}>
        <planeGeometry args={[0.5, 0.5]} />
        <meshStandardMaterial map={cross} emissive="#ffffff" emissiveMap={cross} emissiveIntensity={0.8} transparent opacity={o} toneMapped={false} />
      </mesh>
      {!dim && <Blink position={[0.4, top + 0.88, -0.65]} color="#ff2d2d" period={1.5} />}
      {plant &&
        [2.4, 3.65].map((cx, i) => (
          <group key={cx}>
            <mesh position={[cx, top + 0.25, -1.5]} raycast={() => null} castShadow>
              <boxGeometry args={[1.05, 0.5, 1.1]} />
              <meshStandardMaterial color="#8d99a6" metalness={0.4} roughness={0.5} transparent opacity={o} />
            </mesh>
            {!dim &&
              [
                [-0.24, -1.75],
                [0.24, -1.75],
                [-0.24, -1.25],
                [0.24, -1.25],
              ].map(([fx, fz]) => <Fan key={`${fx}${fz}`} x={cx + fx} y={top + 0.51} z={fz} running={i ? tower2 : tower1} />)}
          </group>
        ))}
      {[0, 1, 2].map((i) => (
        <mesh key={i} position={[2.2 + i * 0.85, top + 0.18, 1.6]} raycast={() => null} castShadow>
          <boxGeometry args={[0.7, 0.36, 1.1]} />
          <meshStandardMaterial color="#a7b1bc" metalness={0.3} roughness={0.6} transparent opacity={o} />
        </mesh>
      ))}
      <mesh position={[3.05, top + 0.08, 0.55]} raycast={() => null}>
        <boxGeometry args={[2.6, 0.16, 0.2]} />
        <meshStandardMaterial color="#b8c0c8" metalness={0.5} transparent opacity={o} />
      </mesh>
      {!cut && plant && (
        <mesh position={[-0.9, top + 0.35, 1.6]} raycast={() => null} castShadow>
          <cylinderGeometry args={[0.38, 0.38, 0.62, 28]} />
          <meshStandardMaterial color="#7aa7c7" roughness={0.4} metalness={0.2} transparent opacity={o} />
        </mesh>
      )}
      <group position={[-3.2, top + 0.2, -0.1]}>
        <mesh raycast={() => null} castShadow receiveShadow>
          <cylinderGeometry args={[1.45, 1.45, 0.08, 48]} />
          <meshStandardMaterial color="#2c333c" transparent opacity={o} />
        </mesh>
        <mesh position={[0, 0.045, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
          <ringGeometry args={[1.05, 1.18, 48]} />
          <meshStandardMaterial color="#f5c542" emissive="#f5c542" emissiveIntensity={0.25} transparent opacity={o} />
        </mesh>
        <mesh position={[0, 0.046, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
          <planeGeometry args={[1.2, 1.2]} />
          <meshStandardMaterial map={heli} transparent opacity={o} depthWrite={false} />
        </mesh>
        {!dim &&
          Array.from({ length: 10 }, (_, i) => {
            const a = (i / 10) * Math.PI * 2;
            return <Blink key={i} position={[Math.cos(a) * 1.38, 0.07, Math.sin(a) * 1.38]} color="#4ade80" period={2.4} phase={i * 0.12} size={0.035} />;
          })}
      </group>
      <mesh position={[-0.5, top + 0.42, HD + 0.07]} raycast={() => null}>
        <planeGeometry args={[5.2, 0.48]} />
        <meshStandardMaterial map={sign} transparent emissive="#ffffff" emissiveMap={sign} emissiveIntensity={1.1} opacity={o} depthWrite={false} toneMapped={false} />
      </mesh>
    </group>
  );
});

// Site: ground, roads, parking, trees, canopies, ambulances.
const RING = { x: 9.5, z: 7.6 };
const ROAD_W = 1.15;

function Trees({ y }: { y: number }) {
  const trunks = useRef<THREE.InstancedMesh>(null);
  const crowns = useRef<THREE.InstancedMesh>(null);
  const pos = useMemo(() => {
    const p: [number, number, number][] = [];
    let s = 7;
    const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let x = -12; x <= 12; x += 1.6) p.push([x + r() * 0.4, -9.4 - r() * 1.2, 0.7 + r() * 0.5]);
    for (let z = -6.5; z <= 6.5; z += 1.7) {
      p.push([11.6 + r() * 0.8, z, 0.7 + r() * 0.5]);
      p.push([-11.8 - r() * 0.8, z, 0.7 + r() * 0.5]);
    }
    for (let x = -7.5; x <= -1; x += 1.5) p.push([x + r() * 0.3, 5.3 + r() * 0.5, 0.6 + r() * 0.4]);
    for (let x = -12; x <= 12; x += 2.2) if (Math.abs(x - 1.9) > 1.4) p.push([x, 9.6 + r(), 0.7 + r() * 0.4]);
    return p;
  }, []);
  useLayoutEffect(() => {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    pos.forEach(([x, z, h], i) => {
      m.compose(new THREE.Vector3(x, y + 0.2 * h, z), q, new THREE.Vector3(1, h, 1));
      trunks.current!.setMatrixAt(i, m);
      m.compose(new THREE.Vector3(x, y + 0.55 * h + 0.25, z), q, new THREE.Vector3(h, h * 1.1, h));
      crowns.current!.setMatrixAt(i, m);
    });
    trunks.current!.instanceMatrix.needsUpdate = true;
    crowns.current!.instanceMatrix.needsUpdate = true;
  }, [pos, y]);
  return (
    <group>
      <instancedMesh ref={trunks} args={[undefined, undefined, pos.length]} raycast={() => null} castShadow>
        <cylinderGeometry args={[0.05, 0.07, 0.4, 6]} />
        <meshStandardMaterial color="#4a3a2a" />
      </instancedMesh>
      <instancedMesh ref={crowns} args={[undefined, undefined, pos.length]} raycast={() => null} castShadow>
        <icosahedronGeometry args={[0.38, 0]} />
        <meshStandardMaterial color="#2f6b4f" roughness={0.9} flatShading />
      </instancedMesh>
    </group>
  );
}

function Road({ x, z, w, d, y }: { x: number; z: number; w: number; d: number; y: number }) {
  return (
    <mesh position={[x, y + 0.006, z]} raycast={() => null} receiveShadow>
      <boxGeometry args={[w, 0.012, d]} />
      <meshStandardMaterial color="#2b3038" roughness={0.95} />
    </mesh>
  );
}

function Markings({ y }: { y: number }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const items = useMemo(() => {
    const it: [number, number, number, number][] = [];
    for (let x = -RING.x + 0.8; x < RING.x - 0.4; x += 1) it.push([x, RING.z, 0.45, 0.04], [x, -RING.z, 0.45, 0.04]);
    for (let z = -RING.z + 0.8; z < RING.z - 0.4; z += 1) it.push([RING.x, z, 0.04, 0.45], [-RING.x, z, 0.04, 0.45]);
    for (let x = 3.9; x <= 8.3; x += 0.55) it.push([x, 5.0, 0.03, 0.9], [x, 6.25, 0.03, 0.9]);
    it.push([-7.2, -0.75, 1.3, 0.04], [-7.2, 0.75, 1.3, 0.04]);
    return it;
  }, []);
  useLayoutEffect(() => {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    items.forEach(([x, z, w, d], i) => {
      m.compose(new THREE.Vector3(x, y + 0.014, z), q, new THREE.Vector3(w, 1, d));
      ref.current!.setMatrixAt(i, m);
    });
    ref.current!.instanceMatrix.needsUpdate = true;
  }, [items, y]);
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, items.length]} raycast={() => null}>
      <boxGeometry args={[1, 0.004, 1]} />
      <meshStandardMaterial color="#d8dde3" emissive="#d8dde3" emissiveIntensity={0.15} />
    </instancedMesh>
  );
}

function Ambulance({ moving, y, at, rotY = 0 }: { moving: boolean; y: number; at?: [number, number]; rotY?: number }) {
  const ref = useRef<THREE.Group>(null);
  const red = useRef<THREE.MeshStandardMaterial>(null);
  const blue = useRef<THREE.MeshStandardMaterial>(null);
  const per = 2 * (2 * RING.x + 2 * RING.z);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    if (red.current && blue.current) {
      const ph = reducedMotion ? 0 : Math.floor(t * 6) % 2;
      red.current.emissiveIntensity = ph ? 3 : 0.2;
      blue.current.emissiveIntensity = ph ? 0.2 : 3;
    }
    if (!moving || !ref.current || reducedMotion) return;
    // Drive around the ring road, keeping to one lane.
    let s = (t * 1.6) % per;
    const lane = 0.27;
    const legs: [number, number, number, number, number][] = [
      [-RING.x, RING.z - lane, RING.x, RING.z - lane, 0],
      [RING.x - lane, RING.z, RING.x - lane, -RING.z, Math.PI / 2],
      [RING.x, -RING.z + lane, -RING.x, -RING.z + lane, Math.PI],
      [-RING.x + lane, -RING.z, -RING.x + lane, RING.z, -Math.PI / 2],
    ];
    for (const [x0, z0, x1, z1, r] of legs) {
      const len = Math.hypot(x1 - x0, z1 - z0);
      if (s <= len) {
        const k = s / len;
        ref.current.position.set(x0 + (x1 - x0) * k, y, z0 + (z1 - z0) * k);
        ref.current.rotation.y = r;
        return;
      }
      s -= len;
    }
  });
  return (
    <group ref={ref} position={at ? [at[0], y, at[1]] : [-RING.x, y, RING.z]} rotation={[0, rotY, 0]}>
      <mesh position={[0, 0.17, 0]} raycast={() => null}>
        <boxGeometry args={[0.62, 0.3, 0.3]} />
        <meshStandardMaterial color="#f4f6f8" roughness={0.4} />
      </mesh>
      {/* Its own shadow: the shadows of the scene are drawn once and stay still. */}
      <mesh position={[-0.02, 0.02, -0.05]} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
        <planeGeometry args={[0.92, 0.42]} />
        <meshBasicMaterial color="#000000" transparent opacity={0.4} depthWrite={false} />
      </mesh>
      {[0.152, -0.152].map((z) => (
        <mesh key={z} position={[0, 0.17, z]} raycast={() => null}>
          <boxGeometry args={[0.62, 0.05, 0.002]} />
          <meshStandardMaterial color="#d62839" />
        </mesh>
      ))}
      <mesh position={[0.39, 0.12, 0]} raycast={() => null}>
        <boxGeometry args={[0.18, 0.2, 0.28]} />
        <meshStandardMaterial color="#e9edf1" />
      </mesh>
      <mesh position={[0.45, 0.16, 0]} raycast={() => null}>
        <boxGeometry args={[0.06, 0.09, 0.26]} />
        <meshStandardMaterial color="#1c2733" metalness={0.6} roughness={0.1} />
      </mesh>
      <mesh position={[0.18, 0.34, -0.07]} raycast={() => null}>
        <boxGeometry args={[0.08, 0.04, 0.1]} />
        <meshStandardMaterial ref={red} color="#ff2b2b" emissive="#ff2b2b" toneMapped={false} />
      </mesh>
      <mesh position={[0.18, 0.34, 0.07]} raycast={() => null}>
        <boxGeometry args={[0.08, 0.04, 0.1]} />
        <meshStandardMaterial ref={blue} color="#3b82f6" emissive="#3b82f6" toneMapped={false} />
      </mesh>
    </group>
  );
}

const Site = memo(function Site({ y, xray }: { y: number; xray: boolean }) {
  const er = useTextTexture('EMERGENCY', { w: 512, h: 96, fg: '#ffffff', bg: '#c1121f', font: 'bold 70px Arial, sans-serif' });
  const main = useTextTexture('MAIN ENTRANCE', { w: 512, h: 96, fg: '#0b1220', bg: '#e8edf2', font: '600 58px Arial, sans-serif' });
  const o = xray ? 0.3 : 1;
  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, y - 0.004, 0]} receiveShadow raycast={() => null}>
        <planeGeometry args={[80, 80]} />
        <meshStandardMaterial color="#17221d" roughness={1} transparent opacity={xray ? 0.35 : 1} depthWrite={!xray} />
      </mesh>
      <mesh position={[0, y + 0.003, 0.4]} raycast={() => null} receiveShadow>
        <boxGeometry args={[HW * 2 + 2.2, 0.006, HD * 2 + 3]} />
        <meshStandardMaterial color="#59616b" roughness={0.9} transparent opacity={o} depthWrite={!xray} />
      </mesh>
      {!xray && (
        <>
          <Road x={0} z={RING.z} w={RING.x * 2 + ROAD_W} d={ROAD_W} y={y} />
          <Road x={0} z={-RING.z} w={RING.x * 2 + ROAD_W} d={ROAD_W} y={y} />
          <Road x={RING.x} z={0} w={ROAD_W} d={RING.z * 2} y={y} />
          <Road x={-RING.x} z={0} w={ROAD_W} d={RING.z * 2} y={y} />
          <Road x={1.9} z={(RING.z + HD + 1.2) / 2} w={1.4} d={RING.z - HD - 1.2} y={y} />
          <Road x={-(RING.x + HW + 0.2) / 2} z={0} w={RING.x - HW - 0.2} d={2.2} y={y} />
          <Road x={6.1} z={5.6} w={5} d={2.4} y={y} />
          <Markings y={y} />
          <Trees y={y} />
          <Ambulance moving y={y} />
          <Ambulance moving={false} y={y} at={[-7.0, 0]} rotY={Math.PI} />
        </>
      )}
      <group position={[-HW - 0.75, y, 0]}>
        <mesh position={[0, 0.62, 0]} raycast={() => null} castShadow>
          <boxGeometry args={[1.5, 0.07, 2.6]} />
          <meshStandardMaterial color="#e5e9ee" transparent opacity={o} />
        </mesh>
        {[-1.1, 1.1].map((z) => (
          <mesh key={z} position={[-0.65, 0.31, z]} raycast={() => null} castShadow>
            <cylinderGeometry args={[0.035, 0.035, 0.62, 10]} />
            <meshStandardMaterial color="#cbd2da" transparent opacity={o} />
          </mesh>
        ))}
        <mesh position={[-0.76, 0.75, 0]} rotation={[0, -Math.PI / 2, 0]} raycast={() => null}>
          <planeGeometry args={[1.9, 0.36]} />
          <meshStandardMaterial map={er} emissive="#ffffff" emissiveMap={er} emissiveIntensity={0.9} toneMapped={false} transparent opacity={o} />
        </mesh>
      </group>
      <group position={[1.9, y, HD + 0.75]}>
        <mesh position={[0, 0.62, 0]} raycast={() => null} castShadow>
          <boxGeometry args={[2.8, 0.07, 1.5]} />
          <meshStandardMaterial color="#e5e9ee" transparent opacity={o} />
        </mesh>
        {[-1.25, 1.25].map((x) => (
          <mesh key={x} position={[x, 0.31, 0.65]} raycast={() => null} castShadow>
            <cylinderGeometry args={[0.035, 0.035, 0.62, 10]} />
            <meshStandardMaterial color="#cbd2da" transparent opacity={o} />
          </mesh>
        ))}
        <mesh position={[0, 0.74, 0.76]} raycast={() => null}>
          <planeGeometry args={[1.6, 0.3]} />
          <meshStandardMaterial map={main} emissive="#ffffff" emissiveMap={main} emissiveIntensity={0.5} toneMapped={false} transparent opacity={o} />
        </mesh>
      </group>
    </group>
  );
});

/** Night-sky dome with a horizon glow, drawn with a tiny shader so no image files are loaded. */
const SkyDome = memo(function SkyDome() {
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: { top: { value: new THREE.Color('#060a13') }, mid: { value: new THREE.Color('#13213a') }, bottom: { value: new THREE.Color('#2a3a55') } },
        vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
        fragmentShader:
          'uniform vec3 top; uniform vec3 mid; uniform vec3 bottom; varying vec3 vP; void main(){ float h = vP.y; vec3 c = h > 0.08 ? mix(mid, top, smoothstep(0.08, 0.6, h)) : mix(bottom, mid, smoothstep(-0.05, 0.08, h)); gl_FragColor = vec4(c, 1.0); }',
      }),
    [],
  );
  return (
    <mesh material={mat} raycast={() => null}>
      <sphereGeometry args={[120, 32, 16]} />
    </mesh>
  );
});

// Equipment markers and lifts (X-ray view).
const Marker = memo(function Marker({
  id,
  x,
  y,
  z,
  color,
  status,
  selected,
  dim,
  onSelect,
}: {
  id: string;
  x: number;
  y: number;
  z: number;
  color: string;
  status: string;
  selected: boolean;
  dim: boolean;
  onSelect: (s: Selection) => void;
}) {
  const portal = useLabelPortal();
  const ring = status === 'critical' ? C.critical : status === 'warning' ? C.warning : null;
  const ringRef = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    if (ringRef.current && !reducedMotion) {
      ringRef.current.rotation.y = clock.elapsedTime * 2;
      ringRef.current.position.y = 0.3 + Math.sin(clock.elapsedTime * 3) * 0.04;
    }
  });
  return (
    <group position={[x, y, z]}>
      <mesh
        onClick={(e) => {
          stop(e);
          if (!dim) onSelect({ kind: 'asset', id });
        }}
        onPointerOver={() => !dim && (document.body.style.cursor = 'pointer')}
        onPointerOut={() => (document.body.style.cursor = '')}
      >
        <cylinderGeometry args={[0.11, 0.11, 0.3, 14]} />
        <meshStandardMaterial color={color} transparent opacity={dim ? 0.1 : 1} emissive={selected ? '#ffffff' : color} emissiveIntensity={selected ? 0.6 : 0.15} />
      </mesh>
      {ring && !dim && (
        <mesh ref={ringRef} position={[0, 0.3, 0]} raycast={() => null}>
          <octahedronGeometry args={[0.1]} />
          <meshStandardMaterial color={ring} emissive={ring} emissiveIntensity={1.2} toneMapped={false} />
        </mesh>
      )}
      {selected && (
        <Html portal={portal} center position={[0, 0.55, 0]} style={{ pointerEvents: 'none' }} zIndexRange={[30, 0]}>
          <div className="whitespace-nowrap rounded border border-white bg-black/85 px-1.5 py-0.5 font-mono text-[11px] text-white">{id}</div>
        </Html>
      )}
    </group>
  );
});

/** Faint department outlines, so a pipe can be placed without hiding it. */
const DeptOutlines = memo(function DeptOutlines({ floorId, y, labels }: { floorId: string; y: number; labels: boolean }) {
  const portal = useLabelPortal();
  return (
    <>
      {DEPARTMENTS.filter((d) => d.floorId === floorId && d.id !== 'PLT').map((d) => {
        const [x, z] = toWorld(d.plate.x + d.plate.w / 2, d.plate.z + d.plate.d / 2);
        return (
          <mesh key={d.id} position={[x, y + SLAB + 0.004, z]} raycast={() => null}>
            <boxGeometry args={[d.plate.w * S - 0.06, 0.004, d.plate.d * S - 0.06]} />
            <meshStandardMaterial color="#5a6b80" transparent opacity={0.14} depthWrite={false} />
            <Edges color="#6b7d93" />
            {labels && (
              <Html portal={portal} center position={[0, 0.02, (d.plate.d * S) / 2 - 0.35]} style={{ pointerEvents: 'none' }} zIndexRange={[5, 0]}>
                <div className="whitespace-nowrap rounded bg-black/55 px-1 text-[10.5px] text-slate-200">{d.name}</div>
              </Html>
            )}
          </mesh>
        );
      })}
    </>
  );
});

function LiftCar({ x, z, targetY, exploded, color, selected, onSelect }: { x: number; z: number; targetY: number; exploded: boolean; color: string; selected: boolean; onSelect: () => void }) {
  const ref = useRef<THREE.Mesh>(null);
  // The car glides from one simulated position to the next. When floors move apart it goes along at once.
  const glide = useRef<Glide | null>(null);
  const apart = useRef(exploded);
  useLayoutEffect(() => {
    const g = (glide.current ??= new Glide([targetY]));
    g.aim([targetY], reducedMotion || apart.current !== exploded);
    apart.current = exploded;
    ref.current!.position.set(x, g.now[0], z);
  }, [x, z, targetY, exploded]);
  useFrame((_, dt) => {
    const g = glide.current;
    if (!g || !ref.current) return;
    g.step(dt);
    ref.current.position.y = g.now[0];
  });
  return (
    <mesh
      ref={ref}
      onClick={(e) => {
        stop(e);
        onSelect();
      }}
      onPointerOver={() => (document.body.style.cursor = 'pointer')}
      onPointerOut={() => (document.body.style.cursor = '')}
    >
      <boxGeometry args={[0.2, 0.3, 0.2]} />
      <meshStandardMaterial color={color} emissive={selected ? '#ffffff' : color} emissiveIntensity={selected ? 0.6 : 0.25} />
    </mesh>
  );
}

// Camera: fly-in on load, on reset, and to a floor or asset.
interface Dest {
  pos: THREE.Vector3;
  target: THREE.Vector3;
}
function CameraRig({ controls, flyKey, dest }: { controls: RefObject<OrbitControlsImpl | null>; flyKey: number; dest: Dest }) {
  const { camera } = useThree();
  const destRef = useRef(dest);
  const anim = useRef<{ t: number; from: THREE.Vector3; fromT: THREE.Vector3; to: Dest } | null>(null);
  useLayoutEffect(() => {
    destRef.current = dest;
  }, [dest]);
  useEffect(() => {
    const c = controls.current as unknown as { target: THREE.Vector3 } | null;
    if (flyKey === 0) camera.position.copy(CAM_START);
    const to = { pos: destRef.current.pos.clone(), target: destRef.current.target.clone() };
    anim.current = { t: 0, from: camera.position.clone(), fromT: c ? c.target.clone() : to.target.clone(), to };
  }, [flyKey, camera, controls]);
  useFrame((_, dt) => {
    const a = anim.current;
    if (!a) return;
    a.t = Math.min(1, a.t + dt / (reducedMotion ? 0.01 : flyKey === 0 ? 2.2 : 1.4));
    const k = 1 - Math.pow(1 - a.t, 3);
    camera.position.lerpVectors(a.from, a.to.pos, k);
    const c = controls.current as unknown as { target: THREE.Vector3; update: () => void } | null;
    if (c) {
      c.target.lerpVectors(a.fromT, a.to.target, k);
      c.update();
    }
    if (a.t >= 1) anim.current = null;
  });
  return null;
}

/**
 * Draws the shadow map only when the building changes shape. Nothing that moves casts a shadow, and drawing
 * every wall and machine a second time on each frame took about half of the frame.
 */
function StillShadows({ of }: { of: string }) {
  const gl = useThree((s) => s.gl);
  const left = useRef(0);
  useLayoutEffect(() => {
    gl.shadowMap.autoUpdate = false;
    left.current = 3; // parts that mount a frame or two later are caught as well
  }, [gl, of]);
  useFrame(() => {
    if (left.current <= 0) return;
    left.current--;
    gl.shadowMap.needsUpdate = true;
  });
  return null;
}

const floorIdOf = (level: number) => (level === ROOF_LEVEL ? 'RF' : (FLOORS.find((f) => f.level === level)?.id ?? 'L0'));

function Scene(p: SceneProps & { controls: RefObject<OrbitControlsImpl | null>; fly: { key: number; spec: FlySpec } }) {
  const { twin, v, mode, overlay, exploded, visible, focus, markers, labels, states, selection, onSelect } = p;
  const xray = mode === 'xray';
  const inside = mode === 'interior';
  const ext = mode === 'exterior';
  const svc = mode === 'services';
  const ctx = useMemo(() => liveCtx(twin), [twin, v]); // eslint-disable-line react-hooks/exhaustive-deps
  const roofFocus = focus === 'RF';
  // Exterior and X-ray dim the floors that are not focused; the interior view hides them for a clean plan.
  const dimFloor = (floorId: string) => !!focus && focus !== floorId && !(roofFocus && floorId === 'L4');
  const hideFloor = (floorId: string) => (inside || svc) && !!focus && focus !== floorId;
  const lifts = getModel<LiftModel>(twin.subsystems, 'lifts').lifts;
  const hvac = getModel<HvacModel>(twin.subsystems, 'hvac').s;
  const groundY = floorY(0, exploded) - 0.002;
  const roofBase = floorY(4, exploded) + SLAB + FACADE_H;
  const roofTop = roofBase + 0.12;
  const yOfLevel = (level: number) => (level === ROOF_LEVEL ? roofTop : floorY(level, exploded));
  const roofShown = visible.L4 && (!inside || !focus || roofFocus);
  const yOf = useMemo(() => yOfFactory(floorY, roofTop, exploded), [roofTop, exploded]);
  const levelShown = useCallback((level: number) => (focus ? floorIdOf(level) === focus : level === ROOF_LEVEL ? visible.L4 : visible[floorIdOf(level)]), [focus, visible]);
  const selectRun = useCallback((id: string) => onSelect({ kind: 'run', id }), [onSelect]);
  const isSel = (id: string) => selection?.kind === 'asset' && selection.id === id;
  const liftPos = (id: string) => lifts.find((l) => l.id === id)?.pos ?? 0;
  const liftCarY = (pos: number) => floorY(pos, exploded) + SLAB + 0.2;

  const narrow = useThree((s) => s.size.width / s.size.height) < 1.1;
  const { key: flyKey, spec } = p.fly;
  const dest = useMemo<Dest>(() => {
    // The services view shows the plant level too, so it looks from further away at the middle of all floors.
    const centre = (floorY(-1, exploded) + yOfLevel(ROOF_LEVEL)) / 2;
    const home = svc
      ? { pos: new THREE.Vector3(9, centre + (exploded ? 7 : 5), exploded ? 18.5 : 13).multiplyScalar(narrow ? 1.35 : 1), target: new THREE.Vector3(0, centre - 0.2, 0) }
      : { pos: CAM_HOME.clone(), target: new THREE.Vector3(0, floorY(2, exploded), 0) };
    if (spec.asset) {
      const pl = placementById.get(spec.asset);
      if (!pl) return home;
      const isLift = pl.asset.subsystem === 'lifts';
      const [x, z] = toWorld(pl.x, pl.z);
      const y = isLift ? liftCarY(liftPos(pl.asset.id)) : yOfLevel(pl.level) + SLAB + 0.12;
      const target = new THREE.Vector3(x, y, z);
      return { target, pos: target.clone().add(new THREE.Vector3(1.5, 2.3, 2.7)) };
    }
    if (spec.spot) {
      const [x, z] = toWorld(spec.spot.x, spec.spot.z);
      const target = new THREE.Vector3(x, yOfLevel(spec.spot.level) + SLAB + 0.35, z);
      return { target, pos: target.clone().add(new THREE.Vector3(1.9, 1.7, 3.6)) };
    }
    if (spec.floor) {
      const level = spec.floor === 'RF' ? ROOF_LEVEL : (FLOORS.find((f) => f.id === spec.floor)?.level ?? 0);
      const y = yOfLevel(level);
      const target = new THREE.Vector3(0, y, 0.4);
      return { target, pos: new THREE.Vector3(0.8, y + 9.6, 10.6) };
    }
    return home;
    // The destination is fixed when a flight starts, so it only depends on what the flight asks for.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flyKey, exploded, svc]);

  return (
    <>
      <SkyDome />
      <StillShadows of={`${mode} ${exploded} ${focus} ${JSON.stringify([visible, markers, p.services])}`} />
      <fog attach="fog" args={['#0b1424', 38, 95]} />
      <hemisphereLight args={['#9fb6d6', '#1a2420', svc ? 1.5 : inside ? 0.85 : 0.55]} />
      <directionalLight
        position={[14, 22, 12]}
        intensity={svc ? 2 : inside ? 1.5 : 1.25}
        color="#dfe8ff"
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-16}
        shadow-camera-right={16}
        shadow-camera-top={16}
        shadow-camera-bottom={-16}
        shadow-bias={-0.0005}
      />
      <directionalLight position={[-10, 6, -8]} intensity={svc ? 1 : inside ? 0.5 : 0.3} color="#7aa2ff" />
      <OrbitControls
        ref={p.controls}
        makeDefault
        maxPolarAngle={Math.PI / 2.08}
        minDistance={1.2}
        maxDistance={48}
        enableDamping
        dampingFactor={0.08}
        autoRotate={p.autoRotate && !reducedMotion}
        autoRotateSpeed={0.6}
      />
      <CameraRig controls={p.controls} flyKey={flyKey} dest={dest} />
      {!svc && !(inside && focus === 'B1') && <Site y={groundY} xray={!ext} />}
      {FLOORS.filter((f) => visible[f.id] && !hideFloor(f.id)).map((f) => {
        const y = floorY(f.level, exploded);
        const dim = !inside && dimFloor(f.id);
        if (f.level < 0 && ext) return null; // the basement stays underground in the exterior view
        const deptLabel = labels && (exploded || focus === f.id);
        return (
          <group key={f.id}>
            <Floor level={f.level} y={y} mode={mode} dim={dim} name={f.name} />
            {(xray || svc) &&
              f.id === 'B1' &&
              Object.keys(ROOM_PLATE)
                .filter((r) => r !== 'RM-ROOF')
                .map((r) => <RoomBox key={r} id={r} y={y} dim={dim} />)}
            {inside && (
              <>
                <PlanFinish y={y} />
                <FloorPlan floorId={f.id} y={y} labels={labels && focus === f.id} />
                {markers.beds && <Beds floorId={f.id} y={y} twin={twin} v={v} />}
              </>
            )}
            {svc && <DeptOutlines floorId={f.id} y={y} labels={labels && (exploded || focus === f.id)} />}
            {!svc &&
              DEPARTMENTS.filter((d) => d.floorId === f.id && (inside || d.id !== 'PLT')).map((d) => {
                const st = states.get(d.id)!;
                const sel = selection?.kind === 'dept' && selection.id === d.id;
                if (inside) {
                  const o = overlayColor(overlay, twin, d, st);
                  return <DeptPatch key={d.id} d={d} y={y} color={o.color} text={o.text} selected={sel} label={deptLabel} onSelect={onSelect} />;
                }
                let look: Look;
                if (xray) {
                  const o = overlayColor(overlay, twin, d, st);
                  look = { color: o.color, emissive: 0.1, pulse: st.status === 'critical' && overlay === 'status', text: o.text };
                } else look = exteriorLook(twin, d, st);
                return <DeptBox key={d.id} d={d} y={y} look={look} mode={mode} dim={dim} selected={sel} label={deptLabel} onSelect={onSelect} />;
              })}
          </group>
        );
      })}
      {roofShown && <Roof y={roofBase} dim={(dimFloor('L4') && !inside) || xray || svc || (inside && !roofFocus)} cut={inside} plant={!svc} tower1={!!hvac.towers[0]?.running} tower2={!!hvac.towers[1]?.running} />}
      {xray && visible.L4 && <RoomBox id="RM-ROOF" y={roofTop - SLAB} dim={dimFloor('L4')} />}
      {inside &&
        PLACEMENTS.filter((pl) => markers[pl.asset.subsystem]).map((pl) => {
          const fid = floorIdOf(pl.level);
          if (fid === 'RF' ? !roofShown : !visible[fid] || hideFloor(fid)) return null;
          return (
            <Equipment
              key={pl.asset.id}
              pl={pl}
              y={yOfLevel(pl.level) - (pl.level === ROOF_LEVEL ? SLAB - 0.001 : 0)}
              status={assetStatus(twin, pl.asset.id)}
              selected={isSel(pl.asset.id)}
              showLabel={labels && focus === fid}
              act={activityOf(ctx, pl.asset.id)}
              onSelect={onSelect}
            />
          );
        })}
      {svc && (
        <Services
          ctx={ctx}
          twin={twin}
          shown={p.services}
          yOf={yOf}
          visible={levelShown}
          only={focus ? (focus === 'RF' ? ROOF_LEVEL : (FLOORS.find((f) => f.id === focus)?.level ?? null)) : null}
          selected={selection?.kind === 'run' ? selection.id : null}
          onSelect={selectRun}
        />
      )}
      {svc &&
        PLACEMENTS.filter((pl) => pl.asset.subsystem !== 'lifts' || pl.asset.id === 'LGC-1').map((pl) => {
          if (!levelShown(pl.level)) return null;
          if (!isSel(pl.asset.id) && !SERVICES.some((s) => p.services[s.id] && inService(s.id, pl.asset.id, pl.asset.subsystem))) return null;
          return (
            <Equipment
              key={pl.asset.id}
              pl={pl}
              y={yOfLevel(pl.level) - (pl.level === ROOF_LEVEL ? SLAB - 0.001 : 0)}
              status={assetStatus(twin, pl.asset.id)}
              selected={isSel(pl.asset.id)}
              showLabel={labels && focus === floorIdOf(pl.level) && !pl.asset.id.startsWith('NC-')}
              act={activityOf(ctx, pl.asset.id)}
              onSelect={onSelect}
            />
          );
        })}
      {xray &&
        PLACEMENTS.filter((pl) => markers[pl.asset.subsystem]).map((pl) => {
          const floorId = pl.level === ROOF_LEVEL ? 'L4' : (FLOORS.find((f) => f.level === pl.level)?.id ?? 'L0');
          if (!visible[floorId]) return null;
          const [x, z] = toWorld(pl.x, pl.z);
          const color = SUBSYSTEM_MARKERS.find((m) => m.id === pl.asset.subsystem)?.color ?? '#fff';
          const y = yOfLevel(pl.level) + SLAB + 0.15;
          return (
            <Marker
              key={pl.asset.id}
              id={pl.asset.id}
              x={x}
              y={y}
              z={z}
              color={color}
              status={assetStatus(twin, pl.asset.id)}
              selected={isSel(pl.asset.id)}
              dim={dimFloor(floorId)}
              onSelect={onSelect}
            />
          );
        })}
      {!ext &&
        (svc ? p.services.lifts : markers.lifts) &&
        lifts.map((l, i) => {
          const spec = LIFTS[i];
          const [x, z] = toWorld(LIFT_X(i), CORE.z + CORE.d / 2);
          const minL = Math.min(...spec.serves);
          const y0 = floorY(minL, exploded);
          const y1 = floorY(4, exploded) + SLAB + DEPT_H;
          const carFloor = floorIdOf(Math.round(l.pos));
          if ((inside || svc) && (hideFloor(carFloor) || !visible[carFloor])) return null;
          const col = l.st === 'FAULT' ? C.critical : l.st === 'NO_POWER' ? C.warning : l.st === 'MAINTENANCE' ? C.unknown : l.st === 'RECALL' ? C.generator : '#e2e8f0';
          return (
            <group key={l.id}>
              {(xray || (svc && !focus)) && (
                <mesh position={[x, (y0 + y1) / 2, z]} raycast={() => null}>
                  <boxGeometry args={[0.24, y1 - y0, 0.24]} />
                  <meshStandardMaterial color="#94a3b8" transparent opacity={0.12} depthWrite={false} />
                </mesh>
              )}
              <LiftCar x={x} z={z} targetY={liftCarY(l.pos)} exploded={exploded} color={col} selected={isSel(l.id)} onSelect={() => onSelect({ kind: 'asset', id: l.id })} />
            </group>
          );
        })}
    </>
  );
}

const Building = forwardRef<BuildingHandle, SceneProps>(function Building(props, ref) {
  const controls = useRef<OrbitControlsImpl | null>(null);
  const labels = useRef<HTMLDivElement>(null);
  const [fly, setFly] = useState<{ key: number; spec: FlySpec }>({ key: 0, spec: {} });
  // Sharpness drops a step when the graphics card cannot keep up, so motion stays smooth.
  const [sharp, setSharp] = useState(2);
  // The scene is drawn again only when its props change, so callers may pass a new function each time.
  const latest = useRef(props.onSelect);
  useEffect(() => {
    latest.current = props.onSelect;
  });
  const onSelect = useCallback((s: Selection) => latest.current(s), []);
  useImperativeHandle(
    ref,
    () => ({
      reset: () => setFly((f) => ({ key: f.key + 1, spec: {} })),
      flyTo: (spec) => setFly((f) => ({ key: f.key + 1, spec })),
      refly: () => setFly((f) => ({ key: f.key + 1, spec: f.spec })),
    }),
    [],
  );
  return (
    <div className="relative h-full w-full">
      <Canvas
        shadows
        camera={{ position: CAM_START.toArray(), fov: 40, near: 0.05, far: 300 }}
        dpr={[1, sharp]}
        gl={{ antialias: true, preserveDrawingBuffer: true, toneMapping: THREE.ACESFilmicToneMapping }}
        onPointerMissed={() => onSelect(null)}
        aria-label="3D model of the hospital building"
      >
        <LabelLayer.Provider value={labels}>
          <PerformanceMonitor onDecline={() => setSharp((x) => Math.max(1, x - 0.5))} />
          <Scene {...props} onSelect={onSelect} controls={controls} fly={fly} />
        </LabelLayer.Provider>
      </Canvas>
      <div ref={labels} className="pointer-events-none absolute inset-0 overflow-hidden" />
    </div>
  );
});

export default Building;

export function webglAvailable(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}
