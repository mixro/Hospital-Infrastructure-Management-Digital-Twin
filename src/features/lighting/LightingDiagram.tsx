import type { ControlBank } from '@/engine/controls';
import type { LightingModel, LightState } from '@/engine/subsystems/lighting';
import { fmtNum } from '@/lib/format';
import { EMERGENCY_LIGHTS, LIGHT_CTL, LIGHT_ZONES } from '@/seed/services';
import { Controller, Diagram, Hit, ManualTag, Signal, Tag, Vessel } from '../schematic/symbols';
import type { DiagramProps } from '../system/SystemPage';

type Props = DiagramProps & { m: LightingModel; ctl: ControlBank; hour: number };
const GLOW = '#ffe9a8';

/** Sky colour from night to full day. */
const sky = (lux: number) => {
  const k = Math.min(1, Math.sqrt(lux / 40000));
  return `color-mix(in srgb, #7fb6e0 ${Math.round(k * 100)}%, #101a2c)`;
};

function Person({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`} fill="var(--ink)" opacity={0.85} aria-hidden>
      <circle cy={-33} r={5.5} />
      <path d="M-6 -26 h12 v13 h-2.4 v13 h-3 v-12 h-1.2 v12 h-3 v-13 h-2.4 Z" />
    </g>
  );
}

function Room({ z, i, m, ctl, x, y, sel, onSelect, point, onPoint }: { z: LightState; i: number; x: number; y: number } & Omit<Props, 'hour'>) {
  const spec = LIGHT_ZONES[i];
  const outside = spec.control === 'dusk';
  const window = spec.daylight > 0 && !outside;
  const lit = z.level / 100;
  // Eye response: brightness of the room picture against the wanted level.
  const target = spec.control === 'always' || outside ? spec.sp : ctl.sp(`${z.id}.sp`);
  const bright = Math.min(1, Math.sqrt(z.lux / (target * 1.3)));
  const em = m.emergency.on && !z.powered && !outside;
  const low = z.lowS > 25;
  const manual = ctl.overridden(z.id).length > 0;
  const lamps = outside ? [70, 270] : [60, 130, 200, 270];
  return (
    <g>
      <Hit label={`${spec.name}, lamps ${fmtNum(z.level)}%, ${fmtNum(z.lux)} lux`} selected={sel === z.id} onClick={() => onSelect(z.id)} box={[x - 5, y - 5, 350, 158]}>
        <rect x={x} y={y} width={340} height={148} rx={4} fill={outside ? sky(m.outdoorLux) : `color-mix(in srgb, ${GLOW} ${Math.round(bright * 42)}%, #14181a)`} stroke={low ? '#ef5350' : 'var(--eq-line)'} strokeWidth={low ? 3 : 1.8} />
        {window && (
          <g>
            <rect x={x + 288} y={y + 40} width={40} height={62} fill={sky(m.outdoorLux)} stroke="#8fa0a8" strokeWidth={3} />
            <path d={`M${x + 308} ${y + 40} v62 M${x + 288} ${y + 71} h40`} stroke="#8fa0a8" strokeWidth={2} />
            <path d={`M${x + 288} ${y + 102} L${x + 200} ${y + 134} H${x + 290} L${x + 328} ${y + 102} Z`} fill="#dff0ff" opacity={Math.min(0.5, z.dayLux / 800)} />
          </g>
        )}
        <path d={`M${x} ${y + 134} H${x + 340}`} stroke="#8fa0a8" strokeWidth={2} />
        {lamps.map((lx, k) => {
          const dead = z.lampsFailed && k % 2 === 1;
          const on = dead ? 0 : lit;
          return outside ? (
            <g key={lx}>
              <path d={`M${x + lx} ${y + 134} V${y + 44} q0 -12 14 -12 h10`} stroke="#8fa0a8" strokeWidth={4} fill="none" />
              <path d={`M${x + lx + 14} ${y + 36} h22 l32 98 h-86 Z`} fill={GLOW} opacity={0.42 * on} />
              <rect x={x + lx + 12} y={y + 29} width={26} height={7} rx={3} fill={on > 0.05 ? '#fff3c9' : '#59666c'} />
            </g>
          ) : (
            <g key={lx}>
              <path d={`M${x + lx - 18} ${y + 12} h36 l26 122 h-88 Z`} fill={GLOW} opacity={0.38 * on} />
              <rect x={x + lx - 20} y={y + 4} width={40} height={7} rx={2} fill={on > 0.05 ? '#fff3c9' : dead ? '#7a4a48' : '#59666c'} />
            </g>
          );
        })}
        {em && (
          <g>
            <path d={`M${x + 160} ${y + 16} h20 l30 118 h-80 Z`} fill="#8fe0a8" opacity={0.4} />
            <rect x={x + 150} y={y + 5} width={40} height={14} rx={2} fill="#2f9d5a" />
            <text x={x + 170} y={y + 16} textAnchor="middle" className="tag-l" style={{ fill: '#fff' }}>
              EXIT
            </text>
          </g>
        )}
        {!outside && <path d={`M${x + 30} ${y + 112} h70 v22 M${x + 34} ${y + 112} v22`} stroke="#8fa0a8" strokeWidth={4} fill="none" />}
        {z.occupied && <Person x={x + (outside ? 190 : 150)} y={y + 134} />}
        {spec.control === 'occupancy' && (
          <text x={x + 12} y={y + 30} className="tag-l" style={{ fill: '#dfe6e8' }}>
            sensor: {z.occupied ? 'people present' : 'nobody here'}
          </text>
        )}
        {manual && <ManualTag x={x + 330} y={y + 10} />}
      </Hit>
      <text x={x} y={y + 172} className="lbl">
        {spec.name}
      </text>
      <text x={x} y={y + 207} className="val">
        {!z.powered ? 'no supply' : spec.how}
      </text>
      <Tag x={x + 184} y={y + 158} w={74} label="Lamps" value={fmtNum(z.level)} unit="%" onClick={() => onPoint(`${z.id}.level`)} selected={point === `${z.id}.level`} />
      <Tag x={x + 264} y={y + 158} w={78} label="Light" value={z.sensorLux > 9999 ? `${fmtNum(z.sensorLux / 1000)}k` : fmtNum(z.sensorLux)} unit="lux" tone={low ? 'crit' : undefined} onClick={() => onPoint(`${z.id}.lux`)} selected={point === `${z.id}.lux`} />
    </g>
  );
}

export default function LightingDiagram(p: Props) {
  const { m, ctl, hour, sel, onSelect, point, onPoint } = p;
  const day = hour > 6 && hour < 18;
  const k = day ? (hour - 6) / 12 : ((hour + 6) % 24) / 12;
  const sx = 60 + k * 1080;
  const sy = 62 - Math.sin(k * Math.PI) * 38;
  const e = m.emergency;
  return (
    <Diagram w={1200} h={620} minW={800} label="Lighting zones">
      <rect x={10} y={6} width={1180} height={70} rx={5} fill={sky(m.outdoorLux)} stroke="var(--line-2)" />
      <circle cx={sx} cy={sy} r={day ? 13 : 9} fill={day ? '#ffd25e' : '#dfe6ee'} />
      <Tag x={24} y={30} w={128} label="Outdoor light" value={fmtNum(m.outdoorLux)} unit="lux" onClick={() => onPoint(`${LIGHT_CTL}.outdoor`)} selected={point === `${LIGHT_CTL}.outdoor`} />
      {m.zones.map((z, i) => (
        <Room key={z.id} {...p} z={z} i={i} x={20 + (i % 3) * 400} y={96 + Math.floor(i / 3) * 218} />
      ))}
      <Hit label="Lighting controller" box={[16, 544, 308, 56]}>
        <Controller x={20} y={548} w={300} name={`${LIGHT_CTL} lighting controller`} text={`all lighting now ${fmtNum(m.kw, 1)} kW`} />
      </Hit>
      <Signal d="M320 571 H420" />
      <Hit label={`Emergency lighting battery ${fmtNum(e.batteryPct)}%`} selected={sel === EMERGENCY_LIGHTS} onClick={() => onSelect(EMERGENCY_LIGHTS)} box={[420, 540, 420, 64]}>
        <Vessel x={430} y={548} w={90} h={46} pct={e.batteryPct} color="#4fb477" health={e.batteryPct < 20 ? 'crit' : e.batteryPct < 50 ? 'warn' : 'ok'} moving={false} round={4} />
        <rect x={520} y={562} width={6} height={18} fill="var(--eq-line)" />
        <text x={538} y={566} className="lbl">
          {EMERGENCY_LIGHTS} emergency lighting battery {fmtNum(e.batteryPct)}%
        </text>
        <text x={538} y={584} className="val" style={e.on ? { fill: '#e3a32b', fontWeight: 700 } : undefined}>
          {e.on ? (e.testing ? 'TEST: exit lights on' : 'NORMAL LIGHTING LOST: exit lights on') : 'charged and waiting'}
        </text>
        {ctl.overridden(EMERGENCY_LIGHTS).length > 0 && <ManualTag x={830} y={552} />}
      </Hit>
      <text x={1180} y={608} textAnchor="end" className="val">SIMULATED · click a zone to operate it</text>
    </Diagram>
  );
}
