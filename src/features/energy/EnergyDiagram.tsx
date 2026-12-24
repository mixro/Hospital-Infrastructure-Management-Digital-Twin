import type { EnergyModel, UseId } from '@/engine/subsystems/energy';
import { USES } from '@/engine/subsystems/energy';
import { fmtNum } from '@/lib/format';
import { ENERGY } from '@/seed/services';
import { useRef } from 'react';
import { useMotion } from '../schematic/anim';
import { Diagram, Hit } from '../schematic/symbols';
import type { DiagramProps } from '../system/SystemPage';

export const USE_COLOR: Record<UseId, string> = { cooling: '#5a8fc0', air: '#8aa3ad', hot: '#c4866a', light: '#cdb768', medical: '#9b8cc2', kitchen: '#8fa877', other: '#7a868b' };

/** A band whose thickness is the power that flows in it. */
function Band({ x1, y1, x2, y2, w, color, on = true }: { x1: number; y1: number; x2: number; y2: number; w: number; color: string; on?: boolean }) {
  const ref = useRef<SVGPathElement>(null);
  const o = useRef(0);
  useMotion((dt) => {
    o.current = (o.current - dt * 46) % 64;
    ref.current?.setAttribute('stroke-dashoffset', o.current.toFixed(1));
  }, on && w > 0.6);
  const mx = (x1 + x2) / 2;
  const d = `M${x1} ${y1} C${mx} ${y1} ${mx} ${y2} ${x2} ${y2}`;
  return (
    <g aria-hidden>
      <path d={d} fill="none" stroke={color} strokeWidth={Math.max(1, w)} opacity={0.55} />
      {w > 0.6 && <path ref={ref} d={d} fill="none" stroke="#fff" strokeWidth={Math.max(1, w * 0.86)} strokeDasharray="10 54" opacity={0.16} />}
    </g>
  );
}

export default function EnergyDiagram({ m, sel, onSelect, point, onPoint }: DiagramProps & { m: EnergyModel }) {
  const total = Math.max(1, m.totalKw);
  const H = 400;
  const scale = Math.min(H / total, H / 1000);
  const top = 60;
  const th = total * scale;
  const gridW = m.gridKw * scale;
  const genW = m.genKw * scale;
  const gap = 16;
  const gridBox = Math.max(72, gridW);
  let left = top;
  let right = top;
  return (
    <Diagram w={1200} h={600} minW={800} label="Where the electricity goes">
      <text x={20} y={30} className="val">SUPPLY</text>
      <text x={430} y={30} className="val">HOSPITAL, NOW</text>
      <text x={860} y={30} className="val">USE</text>
      {[
        { id: 'GRID', name: 'National grid', kw: m.gridKw, w: gridW, y: top + gridW / 2, color: '#97a5ab', cy: top + gridBox / 2 },
        { id: 'GEN', name: 'Generators', kw: m.genKw, w: genW, y: top + gridW + genW / 2, color: '#5b9dff', cy: top + gridBox + 24 + Math.max(72, genW) / 2 },
      ].map((s) => (
        <g key={s.id}>
          <Band x1={190} y1={s.cy} x2={430} y2={s.y} w={s.w} color={s.color} on={s.kw > 1} />
          <rect x={20} y={s.cy - Math.max(36, s.w / 2)} width={170} height={Math.max(72, s.w)} rx={5} fill={s.kw > 1 ? 'var(--eq-on)' : 'var(--panel-2)'} stroke="var(--eq-line)" strokeWidth={1.8} />
          <text x={34} y={s.cy - 6} className="lbl">
            {s.name}
          </text>
          <text x={34} y={s.cy + 14} className="val" style={{ fill: 'var(--ink)' }}>
            {s.kw > 1 ? `${fmtNum(s.kw)} kW` : 'not in use'}
          </text>
        </g>
      ))}
      {USES.map((u) => {
        const w = m.use[u.id] * scale;
        const y1 = left + w / 2;
        left += w;
        const h = Math.max(w, 38);
        const y2 = right + h / 2;
        right += h + gap;
        const exp = m.expected(u.id);
        const over = exp > 0 && m.avg[u.id] > exp * 1.25 + 5;
        const id = `${ENERGY}.${u.id}`;
        return (
          <g key={u.id}>
            <Band x1={560} y1={y1} x2={860} y2={y2} w={w} color={USE_COLOR[u.id]} />
            <Hit label={`${u.label} ${fmtNum(m.use[u.id])} kW`} selected={point === id} onClick={() => onPoint(id)} box={[856, y2 - h / 2 - 3, 334, h + 6]}>
              <rect x={860} y={y2 - h / 2} width={12} height={h} rx={2} fill={USE_COLOR[u.id]} />
              <text x={884} y={y2 - 2} className="lbl">
                {u.label} <tspan className="val">{fmtNum((m.use[u.id] / total) * 100)}%</tspan>
              </text>
              <text x={884} y={y2 + 14} className="val">
                {u.hint}
              </text>
              <text x={1184} y={y2 - 2} textAnchor="end" className="lbl">
                {fmtNum(m.use[u.id])} kW
              </text>
              {exp > 0 && (
                <text x={1184} y={y2 + 14} textAnchor="end" className="val" style={over ? { fill: '#e3a32b', fontWeight: 700 } : undefined}>
                  usual {fmtNum(exp)}
                </text>
              )}
            </Hit>
          </g>
        );
      })}
      <Hit label={`Total ${fmtNum(total)} kW`} selected={sel === ENERGY && point === `${ENERGY}.total`} onClick={() => (onSelect(ENERGY), onPoint(`${ENERGY}.total`))} box={[426, top - 4, 138, th + 8]}>
        <rect x={430} y={top} width={130} height={th} rx={4} fill="var(--eq-on)" stroke="var(--eq-line)" strokeWidth={2} />
        <text x={495} y={top + th / 2 - 4} textAnchor="middle" className="lbl" style={{ fontSize: 26 }}>
          {fmtNum(total)}
        </text>
        <text x={495} y={top + th / 2 + 18} textAnchor="middle" className="val" style={{ fill: 'var(--ink)' }}>
          kW
        </text>
      </Hit>
      <text x={20} y={588} className="val">SIMULATED · thicker bands carry more power · usual: what this hospital normally uses at this hour</text>
    </Diagram>
  );
}
