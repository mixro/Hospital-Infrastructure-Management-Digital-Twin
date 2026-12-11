import { Edges, Html, OrbitControls } from '@react-three/drei';
import { Canvas, type ThreeEvent } from '@react-three/fiber';
import { createContext, forwardRef, useContext, useImperativeHandle, useRef, useState, type ComponentRef, type RefObject } from 'react';
import type { Department } from '@/domain/types';
import type { TwinEngine } from '@/engine/engine';
import type { LiftModel } from '@/engine/subsystems/lifts';
import { getModel } from '@/engine/subsystems';
import { LIFTS } from '@/seed/subsystemAssets';
import {
  C,
  DEPARTMENTS,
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
  toWorld,
  type DeptState,
  type Overlay,
} from './layout3d';

/** All HTML labels render into one stable layer, which avoids drei's unmount race when labels toggle. */
const LabelLayer = createContext<RefObject<HTMLDivElement | null> | null>(null);
function useLabelPortal() {
  return useContext(LabelLayer) as RefObject<HTMLElement> | undefined;
}

export type Selection = { kind: 'dept'; id: string } | { kind: 'asset'; id: string } | null;

export interface SceneProps {
  twin: TwinEngine;
  v: number;
  overlay: Overlay;
  exploded: boolean;
  visible: Record<string, boolean>;
  focus: string | null;
  markers: Record<string, boolean>;
  labels: boolean;
  states: Map<string, DeptState>;
  selection: Selection;
  onSelect: (s: Selection) => void;
}

export interface BuildingHandle {
  reset: () => void;
}

const DEPT_H = 0.55;
const SLAB = 0.06;
type OrbitControlsImpl = ComponentRef<typeof OrbitControls>;

function stop(e: ThreeEvent<MouseEvent>) {
  e.stopPropagation();
}

function DeptBox({
  d,
  y,
  color,
  dim,
  selected,
  label,
  text,
  onSelect,
}: {
  d: Department;
  y: number;
  color: string;
  dim: boolean;
  selected: boolean;
  label: boolean;
  text: string;
  onSelect: () => void;
}) {
  const [hover, setHover] = useState(false);
  const portal = useLabelPortal();
  const [x, z] = toWorld(d.plate.x + d.plate.w / 2, d.plate.z + d.plate.d / 2);
  const w = d.plate.w * S - 0.08;
  const dd = d.plate.d * S - 0.08;
  const abnormal = text !== 'normal';
  return (
    <group position={[x, y + SLAB + DEPT_H / 2, z]}>
      <mesh
        onClick={(e) => {
          stop(e);
          if (!dim) onSelect();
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
        <meshStandardMaterial
          color={color}
          transparent
          opacity={dim ? 0.1 : selected || hover ? 0.95 : 0.78}
          emissive={selected ? '#ffffff' : '#000000'}
          emissiveIntensity={selected ? 0.06 : 0}
          depthWrite={!dim}
        />
        {!dim && <Edges color={selected ? '#ffffff' : hover ? '#cbd5e1' : '#0b0f14'} lineWidth={selected ? 3 : 1} />}
      </mesh>
      {label && !dim && (
        <Html portal={portal} center distanceFactor={11} position={[0, DEPT_H / 2 + 0.18, 0]} style={{ pointerEvents: 'none' }} zIndexRange={[20, 0]}>
          <div
            className={`whitespace-nowrap rounded border px-1.5 py-0.5 text-[11px] leading-tight shadow ${selected ? 'border-white bg-black/85 text-white' : 'border-white/20 bg-black/70 text-white'}`}
          >
            <b>{d.id}</b> {d.name}
            {abnormal && (
              <div className="text-[10.5px] font-semibold" style={{ color: color === C.normal ? '#fff' : color }}>
                {text.toUpperCase()}
              </div>
            )}
          </div>
        </Html>
      )}
    </group>
  );
}

function Plate({ level, y, dim, name }: { level: number; y: number; dim: boolean; name: string }) {
  const portal = useLabelPortal();
  return (
    <group position={[0, y, 0]}>
      <mesh position={[0, SLAB / 2, 0]} raycast={() => null}>
        <boxGeometry args={[PLATE_W * S + 0.3, SLAB, PLATE_D * S + 0.3]} />
        <meshStandardMaterial color="#1a222d" transparent opacity={dim ? 0.12 : 0.9} depthWrite={!dim} />
      </mesh>
      {!dim && (
        <Html portal={portal} position={[-(PLATE_W * S) / 2 - 0.5, 0.25, (PLATE_D * S) / 2]} center style={{ pointerEvents: 'none' }} zIndexRange={[10, 0]}>
          <div className="whitespace-nowrap rounded bg-black/60 px-1 text-[11px] font-semibold text-white" title={name}>
            {level === ROOF_LEVEL ? 'Roof' : FLOORS.find((f) => f.level === level)?.id}
          </div>
        </Html>
      )}
    </group>
  );
}

function RoomBox({ id, y, dim }: { id: string; y: number; dim: boolean }) {
  const r = ROOM_PLATE[id];
  const [x, z] = toWorld(r.x + r.w / 2, r.z + r.d / 2);
  return (
    <mesh position={[x, y + SLAB + 0.01, z]} raycast={() => null}>
      <boxGeometry args={[r.w * S - 0.1, 0.02, r.d * S - 0.1]} />
      <meshStandardMaterial color="#64748b" transparent opacity={dim ? 0.05 : 0.35} />
    </mesh>
  );
}

function Marker({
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
  onSelect: () => void;
}) {
  const portal = useLabelPortal();
  const ring = status === 'critical' ? C.critical : status === 'warning' ? C.warning : null;
  return (
    <group position={[x, y, z]}>
      <mesh
        onClick={(e) => {
          stop(e);
          if (!dim) onSelect();
        }}
        onPointerOver={() => !dim && (document.body.style.cursor = 'pointer')}
        onPointerOut={() => (document.body.style.cursor = '')}
      >
        <cylinderGeometry args={[0.11, 0.11, 0.3, 14]} />
        <meshStandardMaterial color={color} transparent opacity={dim ? 0.1 : 1} emissive={selected ? '#ffffff' : '#000'} emissiveIntensity={selected ? 0.5 : 0} />
      </mesh>
      {ring && !dim && (
        <mesh position={[0, 0.25, 0]} raycast={() => null}>
          <octahedronGeometry args={[0.1]} />
          <meshStandardMaterial color={ring} emissive={ring} emissiveIntensity={0.6} />
        </mesh>
      )}
      {selected && (
        <Html portal={portal} center position={[0, 0.5, 0]} style={{ pointerEvents: 'none' }} zIndexRange={[30, 0]}>
          <div className="whitespace-nowrap rounded border border-white bg-black/85 px-1.5 py-0.5 font-mono text-[11px] text-white">{id}</div>
        </Html>
      )}
    </group>
  );
}

function Scene(p: SceneProps & { controls: RefObject<OrbitControlsImpl | null> }) {
  const { twin, overlay, exploded, visible, focus, markers, labels, states, selection, onSelect } = p;
  const dimFloor = (floorId: string) => !!focus && focus !== floorId;
  const lifts = getModel<LiftModel>(twin.subsystems, 'lifts').lifts;
  const roofY = floorY(ROOF_LEVEL - 1, exploded) + SLAB + DEPT_H + 0.05;
  const yOfLevel = (level: number) => (level === ROOF_LEVEL ? roofY : floorY(level, exploded));
  return (
    <>
      <ambientLight intensity={0.75} />
      <directionalLight position={[8, 14, 6]} intensity={1.1} />
      <directionalLight position={[-6, 6, -8]} intensity={0.35} />
      <OrbitControls ref={p.controls} makeDefault target={[0, floorY(1.5, exploded), 0]} maxPolarAngle={Math.PI / 2.05} minDistance={4} maxDistance={40} enableDamping={false} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.02, 0]} onClick={() => onSelect(null)}>
        <planeGeometry args={[40, 30]} />
        <meshStandardMaterial color="#10151c" />
      </mesh>
      <gridHelper args={[40, 40, '#1f2833', '#161d26']} position={[0, -0.01, 0]} />
      {FLOORS.filter((f) => visible[f.id]).map((f) => {
        const y = floorY(f.level, exploded);
        const dim = dimFloor(f.id);
        return (
          <group key={f.id}>
            <Plate level={f.level} y={y} dim={dim} name={f.name} />
            {f.id === 'B1' &&
              Object.keys(ROOM_PLATE)
                .filter((r) => r !== 'RM-ROOF')
                .map((r) => <RoomBox key={r} id={r} y={y} dim={dim} />)}
            {DEPARTMENTS.filter((d) => d.floorId === f.id && d.id !== 'PLT').map((d) => {
              const st = states.get(d.id)!;
              const { color, text } = overlayColor(overlay, twin, d, st);
              return (
                <DeptBox
                  key={d.id}
                  d={d}
                  y={y}
                  color={color}
                  text={text}
                  dim={dim}
                  selected={selection?.kind === 'dept' && selection.id === d.id}
                  label={labels && (exploded || focus === f.id)}
                  onSelect={() => onSelect({ kind: 'dept', id: d.id })}
                />
              );
            })}
          </group>
        );
      })}
      {visible.L4 && <RoomBox id="RM-ROOF" y={roofY - SLAB - 0.01} dim={dimFloor('L4')} />}
      {PLACEMENTS.filter((pl) => markers[pl.asset.subsystem]).map((pl) => {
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
            selected={selection?.kind === 'asset' && selection.id === pl.asset.id}
            dim={dimFloor(floorId)}
            onSelect={() => onSelect({ kind: 'asset', id: pl.asset.id })}
          />
        );
      })}
      {markers.lifts &&
        lifts.map((l, i) => {
          const spec = LIFTS[i];
          const [x, z] = toWorld(46 + i * 3, 30);
          const minL = Math.min(...spec.serves);
          const y0 = floorY(minL, exploded);
          const y1 = floorY(4, exploded) + SLAB + DEPT_H;
          const carY = floorY(l.pos, exploded) + SLAB + 0.2;
          const bad = l.st === 'FAULT' ? C.critical : l.st === 'NO_POWER' ? C.warning : l.st === 'MAINTENANCE' ? C.unknown : '#e2e8f0';
          const sel = selection?.kind === 'asset' && selection.id === l.id;
          return (
            <group key={l.id}>
              <mesh position={[x, (y0 + y1) / 2, z]} raycast={() => null}>
                <boxGeometry args={[0.24, y1 - y0, 0.24]} />
                <meshStandardMaterial color="#94a3b8" transparent opacity={0.12} depthWrite={false} />
              </mesh>
              <mesh
                position={[x, carY, z]}
                onClick={(e) => {
                  stop(e);
                  onSelect({ kind: 'asset', id: l.id });
                }}
                onPointerOver={() => (document.body.style.cursor = 'pointer')}
                onPointerOut={() => (document.body.style.cursor = '')}
              >
                <boxGeometry args={[0.2, 0.3, 0.2]} />
                <meshStandardMaterial color={bad} emissive={sel ? '#ffffff' : '#000'} emissiveIntensity={sel ? 0.5 : 0} />
              </mesh>
            </group>
          );
        })}
    </>
  );
}

const Building = forwardRef<BuildingHandle, SceneProps>(function Building(props, ref) {
  const controls = useRef<OrbitControlsImpl | null>(null);
  const labels = useRef<HTMLDivElement>(null);
  useImperativeHandle(ref, () => ({ reset: () => controls.current?.reset() }), []);
  return (
    <div className="relative h-full w-full">
      <Canvas
        camera={{ position: [12, 12, 16], fov: 42 }}
        dpr={[1, 2]}
        frameloop="demand"
        gl={{ antialias: true, preserveDrawingBuffer: true }}
        onPointerMissed={() => props.onSelect(null)}
        aria-label="3D schematic model of the hospital"
      >
        <color attach="background" args={['#0d1117']} />
        <LabelLayer.Provider value={labels}>
          <Scene {...props} controls={controls} />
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
