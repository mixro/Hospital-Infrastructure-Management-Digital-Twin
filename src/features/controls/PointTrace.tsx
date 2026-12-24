import { Cable, Cpu, Monitor, Thermometer, ToggleRight, type LucideIcon } from 'lucide-react';
import { effectiveQuality } from '@/domain/status';
import type { IoKind, TelemetryPoint } from '@/domain/types';
import { useTwin } from '@/store/twinStore';
import { Empty, Value } from '@/ui';
import { TrendChart } from '@/ui/charts';

export const IO_LABEL: Record<IoKind, string> = { AI: 'Analogue input', AO: 'Analogue output', DI: 'Digital input', DO: 'Digital output', AV: 'Value held in the controller' };

/** The kind of field device behind a point, worked out from its unit and direction. */
export function deviceOf(p: TelemetryPoint): string {
  if (p.controller === 'GW-ELEC' && p.io !== 'AV') return p.io === 'DO' ? 'Control relay in the panel' : p.io === 'DI' ? 'Status contact in the panel' : ({ V: 'Voltage measured by the meter', kV: 'Voltage transformer', A: 'Current transformer' } as Record<string, string>)[p.unit] ?? 'Power meter or panel link';
  if (p.controller === 'LGC-1' && p.io !== 'AV') return 'Link to the lift controller';
  if (p.controller === 'MON-MGAS' && p.io === 'AI') return ({ '%': 'Contents gauge with transmitter', 'L/min': 'Gas flow meter' } as Record<string, string>)[p.unit] ?? 'Gas pressure sensor';
  if (p.controller === 'EMS-1' && p.io === 'AI') return 'Energy meters on the boards';
  if (p.controller === 'LCP-1' && p.io !== 'AV') return ({ AO: 'Dimmer', DO: 'Test relay', DI: p.key === 'occupied' ? 'People sensor on the ceiling' : 'Battery cabinet contact', AI: p.unit === 'lux' ? 'Light sensor' : p.unit === '%' ? 'Battery monitor' : 'Power meter' } as Record<string, string>)[p.io!];
  if (p.controller === 'ACS-1' && p.io === 'DI') return 'Door contact and lock';
  if (p.controller === 'NVR-1') return p.io === 'AV' ? 'No device: counted in software' : p.key === 'storage' ? 'Recorder disk' : 'Camera network link';
  if (p.controller === 'DDC-COLD' && p.io === 'DI') return p.key === 'door' ? 'Door switch' : 'Compressor status contact';
  if (p.controller === 'DDC-COLD' && p.key === 'product') return 'Sensor in a bottle of liquid';
  if (p.controller === 'FACP-1' && p.io === 'DI') return 'Contact in the fire panel';
  if (p.controller === 'FACP-1' && p.unit === '%') return p.key === 'pos' ? 'Damper end switches' : 'Smoke detectors';
  if (p.io === 'AO') return p.key === 'heater' ? 'Heater power controller' : p.key.includes('valve') ? 'Valve actuator' : p.key.includes('damper') ? 'Damper actuator' : p.key === 'reheat' ? 'Heater power controller' : 'Variable speed drive';
  if (p.io === 'DO') return 'Motor starter relay';
  if (p.io === 'DI') return 'Run status contact';
  if (p.io === 'AV') return 'No device: calculated or set in software';
  if (p.key === 'clg_fb') return 'Actuator position feedback';
  if (p.key === 'load') return 'Chiller communication link';
  if (p.key.includes('level')) return 'Level sensor';
  return ({ bar: 'Pressure sensor', 'm³/h': 'Flow meter', '°C': 'Temperature sensor', '%': 'Humidity sensor', Pa: 'Differential pressure sensor', kPa: 'Differential pressure sensor', 'L/s': 'Flow meter', 'm³/s': 'Air flow sensor', kW: 'Power meter' } as Record<string, string>)[p.unit] ?? 'Sensor';
}

function Stage({ icon: I, level, title, children }: { icon: LucideIcon; level: string; title: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0 flex-1 basis-[135px] rounded-md border border-line-2 bg-panel-2 p-2.5">
      <div className="flex items-center gap-1.5 text-[12px] text-mute">
        <I size={14} aria-hidden /> {level}
      </div>
      <div className="mt-0.5 font-display text-[16px] font-semibold leading-tight">{title}</div>
      <div className="mt-1 text-[12.5px] text-mute">{children}</div>
    </div>
  );
}

function Link({ back }: { back: boolean }) {
  return (
    <svg viewBox="0 0 40 16" className="hidden w-6 shrink-0 self-center md:block" aria-hidden>
      <path d="M2 8 H38" stroke="var(--line-2)" strokeWidth={3} />
      <path d={back ? 'M38 8 H2' : 'M2 8 H38'} className="flowfx" style={{ stroke: 'var(--acc)' }} />
    </svg>
  );
}

/** Follows one reading or command through the three levels of a building management system. */
export default function PointTrace({ pointId }: { pointId: string }) {
  const { twin } = useTwin();
  const p = twin.tel.points.get(pointId);
  if (!p?.io) return <Empty>Click a reading on the diagram, or a row in the points list, to follow it from the device to this screen.</Empty>;
  const out = p.io === 'AO' || p.io === 'DO';
  const r = twin.tel.readings.get(pointId);
  const stale = effectiveQuality(r, p, twin.t) === 'stale';
  const spKey = `${pointId}_sp`;
  const withSp = twin.tel.points.has(spKey);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-stretch gap-2">
        <Stage icon={out ? ToggleRight : Thermometer} level="Field level" title={deviceOf(p)}>
          {p.io === 'AV' ? 'Lives only in the controller program.' : out ? 'Does what the controller tells it.' : 'Turns a physical condition into an electrical signal.'}
        </Stage>
        <Link back={out} />
        <Stage icon={Cpu} level="Control level" title={p.controller ?? 'Controller'}>
          <span className="font-mono text-ink">{p.io}</span> {IO_LABEL[p.io].toLowerCase()}. {out ? 'The program calculates this command.' : 'The program reads this to decide what to do.'}
        </Stage>
        <Link back={out} />
        <Stage icon={Cable} level="Network" title="Building network">
          {stale ? <span className="text-crit">No new data. The controller keeps working, but this screen cannot see it.</span> : 'For example BACnet/IP. Shares the point with the operator station.'}
        </Stage>
        <Link back={out} />
        <Stage icon={Monitor} level="Management level" title="This screen">
          <Value pointId={pointId} className="text-[16px]" />
          <span className="block font-mono text-[11.5px]">{pointId}</span>
        </Stage>
      </div>
      <div>
        <div className="mb-1 text-[13px] text-mute">
          {p.label}
          {p.unit && `, ${p.unit}`}
        </div>
        {typeof r?.value === 'number' ? (
          <TrendChart height={170} windowS={1800} unit={p.unit} series={[{ pointId, label: p.label }, ...(withSp ? [{ pointId: spKey, label: 'Setpoint', color: '#96a2a6' }] : [])]} />
        ) : (
          <p className="text-[13px] text-faint">On/off points have no trend line. Their changes are in Alarms &amp; events.</p>
        )}
      </div>
    </div>
  );
}
