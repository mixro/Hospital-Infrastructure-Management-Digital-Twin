import type { CallLevel, Door, SecurityModel } from '@/engine/subsystems/security';
import { fmtNum } from '@/lib/format';
import { WARDS } from '@/seed/hospital';
import { DOORS } from '@/seed/services';
import { Controller, Diagram, Hit, Signal, Tag } from '../schematic/symbols';
import type { DiagramProps } from '../system/SystemPage';

type Props = DiagramProps & { m: SecurityModel };
const TEXT: Record<Door['st'], string> = { LOCKED: 'locked', OPEN: 'open, badge accepted', HELD: 'OPEN TOO LONG', FORCED: 'FORCED OPEN', RELEASED: 'released by fire alarm' };
const LINE: Record<Door['st'], string> = { LOCKED: 'var(--eq-line)', OPEN: 'var(--eq-line)', HELD: '#e3a32b', FORCED: '#ef5350', RELEASED: '#e3a32b' };

/** A door seen from the front: the leaf narrows as it swings open. */
function DoorFront({ d, x, y, h = 78 }: { d: Door; x: number; y: number; h?: number }) {
  const w = h * 0.5;
  const line = LINE[d.st];
  return (
    <g>
      <rect x={x - 3} y={y - 3} width={w + 6} height={h + 3} fill="var(--panel)" stroke={line} strokeWidth={3} />
      <g className="glide" style={{ transform: `translate(${x}px, ${y}px) scaleX(${(1 - 0.78 * d.pos).toFixed(2)})` }}>
        <rect width={w} height={h} fill="var(--eq-on)" stroke={line} strokeWidth={1.6} />
        <circle cx={w - 7} cy={h / 2} r={2.6} fill={line} />
      </g>
    </g>
  );
}

function Walker({ x, y, s = 1 }: { x: number; y: number; s?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`} fill="var(--ink)" opacity={0.8} aria-hidden>
      <circle cy={-38} r={6.5} />
      <path d="M-7 -29 h14 v15 h-3 v14 h-3.4 v-13 h-1.2 v13 h-3.4 v-14 h-3 Z" />
    </g>
  );
}

export function DoorDiagram({ m, sel, onSelect, point, onPoint }: Props) {
  return (
    <Diagram w={1200} h={560} minW={800} label="Controlled doors">
      <Signal d="M60 278 H1150 M600 278 V492" on={m.power} />
      {m.doors.map((d, i) => {
        const spec = DOORS[i];
        const x = 40 + (i % 4) * 290;
        const y = 34 + Math.floor(i / 4) * 264;
        const lit = d.readS < 3;
        return (
          <g key={d.id}>
            <Signal d={i < 4 ? `M${x + 116} ${y + 178} V278` : `M${x + 116} 278 V${y - 8}`} on={m.power} />
            <Hit label={`${spec.name}, ${TEXT[d.st]}`} selected={sel === d.id} onClick={() => onSelect(d.id)} box={[x - 8, y - 8, 262, 188]}>
              <rect x={x} y={y} width={246} height={172} rx={5} fill="var(--panel-2)" stroke={LINE[d.st]} strokeWidth={d.st === 'HELD' || d.st === 'FORCED' ? 2.8 : 1.4} />
              <text x={x + 12} y={y + 22} className="lbl">
                {spec.name}
              </text>
              <path d={`M${x + 12} ${y + 146} H${x + 234}`} stroke="var(--eq-line)" strokeWidth={2} />
              <DoorFront d={d} x={x + 92} y={y + 50} h={95} />
              {d.st === 'OPEN' && <Walker x={x + 118} y={y + 145} />}
              {d.st === 'RELEASED' && <Walker x={x + 196} y={y + 145} />}
              {/* badge reader */}
              <rect x={x + 156} y={y + 84} width={16} height={26} rx={3} fill="var(--panel)" stroke="var(--eq-line)" strokeWidth={1.6} />
              <circle cx={x + 164} cy={y + 91} r={3.6} fill={lit ? (d.readOk ? '#4fb477' : '#ef5350') : 'var(--line-2)'} />
              <text x={x + 156} y={y + 78} className="tag-l">
                {lit ? (d.readOk ? 'accepted' : 'refused') : 'reader'}
              </text>
              <text x={x + 12} y={y + 163} className="val" style={d.st === 'LOCKED' || d.st === 'OPEN' ? undefined : { fill: LINE[d.st], fontWeight: 700 }}>
                {TEXT[d.st]}
              </text>
              <text x={x + 234} y={y + 163} textAnchor="end" className="val">
                {d.entries} in
              </text>
            </Hit>
          </g>
        );
      })}
      <Hit label="Access control panel" selected={sel === 'ACS-1'} onClick={() => onSelect('ACS-1')} box={[446, 490, 308, 54]}>
        <Controller x={450} y={494} w={300} name="ACS-1 access control panel" text={!m.power ? 'no supply' : m.released ? 'fire alarm: locks released' : 'checks each badge against its list'} />
      </Hit>
      <Tag x={780} y={498} w={120} label="Doors locked" value={`${m.doors.filter((d) => d.st === 'LOCKED').length} of ${m.doors.length}`} onClick={() => onPoint('ACS-1.secure')} selected={point === 'ACS-1.secure'} />
      <text x={20} y={548} className="val">SIMULATED · click a door for its details</text>
    </Diagram>
  );
}

/** Drawn camera pictures. They repeat what the door model does; nobody is really filmed. */
export function CameraDiagram({ m, sel, onSelect }: Props) {
  return (
    <Diagram w={1200} h={520} minW={800} label="Camera pictures">
      {m.cameras.map((c, i) => {
        const d = m.doors[i];
        const x = 20 + (i % 4) * 296;
        const y = 20 + Math.floor(i / 4) * 214;
        const moving = d.st !== 'LOCKED';
        return (
          <Hit key={c.id} label={`${c.id}, ${c.online ? 'online' : 'no picture'}`} selected={sel === c.id} onClick={() => onSelect(c.id)} box={[x - 4, y - 4, 284, 200]}>
            <rect x={x} y={y} width={276} height={166} rx={3} fill={c.online ? 'color-mix(in srgb, #6f8791 26%, var(--panel))' : '#101214'} stroke={c.online ? 'var(--eq-line)' : '#e3a32b'} strokeWidth={c.online ? 1.6 : 2.6} />
            {c.online ? (
              <>
                {/* corridor in perspective */}
                <path d={`M${x} ${y} L${x + 92} ${y + 42} M${x + 276} ${y} L${x + 184} ${y + 42} M${x} ${y + 166} L${x + 92} ${y + 132} M${x + 276} ${y + 166} L${x + 184} ${y + 132}`} stroke="var(--eq-line)" strokeWidth={1.4} opacity={0.7} />
                <rect x={x + 92} y={y + 42} width={92} height={90} fill="var(--panel-2)" stroke="var(--eq-line)" strokeWidth={1.4} />
                <DoorFront d={d} x={x + 118} y={y + 62} h={70} />
                {moving && <Walker x={x + 150 + Math.sin(d.openS * 1.1) * 26} y={y + 150} s={1.15} />}
                {moving && <rect x={x + 100} y={y + 84} width={96} height={72} fill="none" stroke={d.st === 'FORCED' ? '#ef5350' : '#5b9dff'} strokeWidth={2} strokeDasharray="10 8" />}
                <circle cx={x + 262} cy={y + 14} r={4.5} fill="#ef5350" className="blink" />
              </>
            ) : (
              <text x={x + 138} y={y + 90} textAnchor="middle" className="lbl" style={{ fill: '#e3a32b' }}>
                NO PICTURE
              </text>
            )}
            <text x={x + 2} y={y + 184} className="val">
              {c.id} {DOORS[i].name.toLowerCase()}
              {c.online && moving ? ' · movement' : ''}
            </text>
          </Hit>
        );
      })}
      <Hit label="Video recorder" selected={sel === 'NVR-1'} onClick={() => onSelect('NVR-1')} box={[16, 452, 308, 54]}>
        <Controller x={20} y={456} w={300} name="NVR-1 video recorder" text={`${m.cameras.filter((c) => c.online).length} cameras, ${fmtNum(m.storagePct)}% of disk used`} />
      </Hit>
      <text x={344} y={484} className="val">SIMULATED · pictures are drawings. The BMS checks that cameras work, security staff watch them.</text>
    </Diagram>
  );
}

const CALL: Record<CallLevel, { color: string; label: string }> = {
  normal: { color: '#5b9dff', label: 'call' },
  assist: { color: '#e3a32b', label: 'staff assist' },
  emergency: { color: '#ef5350', label: 'emergency' },
};

export function NurseDiagram({ m, sel, onSelect, point, onPoint }: Props) {
  return (
    <Diagram w={1200} h={540} minW={800} label="Nurse call by ward">
      {WARDS.map((w, i) => {
        const x = 20 + (i % 6) * 196;
        const y = 16 + Math.floor(i / 6) * 112;
        const id = `NC-${w.id}`;
        const calls = m.calls.filter((c) => c.wardId === w.id).slice(0, 7);
        const open = calls.filter((c) => c.attendS === null);
        const longest = open.reduce((n, c) => Math.max(n, c.waitS), 0);
        const top = open.some((c) => c.level === 'emergency') ? 'emergency' : open.some((c) => c.level === 'assist') ? 'assist' : open.length ? 'normal' : null;
        return (
          <Hit key={id} label={`${w.name}, ${open.length} waiting`} selected={sel === id} onClick={() => onSelect(id)} box={[x - 4, y - 4, 190, 104]}>
            <rect x={x} y={y} width={182} height={96} rx={5} fill="var(--panel-2)" stroke={longest > 300 || (top === 'emergency' && longest > 45) ? '#ef5350' : 'var(--eq-line)'} strokeWidth={1.6} />
            <text x={x + 10} y={y + 19} className="lbl">
              {w.name}
            </text>
            {/* lamp above the ward door */}
            <circle cx={x + 168} cy={y + 14} r={6} fill={top ? CALL[top].color : 'var(--line-2)'} className={top && top !== 'normal' ? 'blink' : undefined} />
            {calls.map((c, k) => (
              <g key={c.id} transform={`translate(${x + 12 + k * 23} ${y + 36})`}>
                <rect width={18} height={26} rx={2.5} fill={c.attendS === null ? CALL[c.level].color : 'var(--eq-on)'} stroke="var(--eq-line)" strokeWidth={1.2} />
                <rect x={3} y={3} width={12} height={6} rx={2} fill="var(--panel)" />
                {c.attendS !== null && <path d="M5 17 l3.4 4 l6 -8" stroke="#4fb477" strokeWidth={2.6} fill="none" />}
              </g>
            ))}
            <text x={x + 10} y={y + 84} className="val">
              {open.length ? `${open.length} waiting, longest ${fmtNum(longest)} s` : calls.length ? 'nurse at the bed' : 'no calls'}
            </text>
          </Hit>
        );
      })}
      <Hit label="Nurse call system" selected={sel === 'NCS-1'} onClick={() => onSelect('NCS-1')} box={[16, 474, 308, 54]}>
        <Controller x={20} y={478} w={300} name="NCS-1 nurse call" text={m.power ? 'sends calls to phones and door lamps' : 'no supply'} />
      </Hit>
      <Tag x={344} y={482} w={130} label="Average answer" value={fmtNum(m.avgAnswerS)} unit="s" onClick={() => onPoint('NCS-1.answer')} selected={point === 'NCS-1.answer'} />
      {(Object.keys(CALL) as CallLevel[]).map((k, i) => (
        <g key={k}>
          <rect x={500 + i * 130} y={490} width={12} height={18} rx={2} fill={CALL[k].color} />
          <text x={518 + i * 130} y={504} className="val">
            {CALL[k].label}
          </text>
        </g>
      ))}
      <text x={900} y={504} className="val">SIMULATED · tick: a nurse is there</text>
    </Diagram>
  );
}
