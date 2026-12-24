import { ArrowUpDown, BedDouble, Bell, BellOff, CheckCheck, Cpu, Droplets, Flag, Flame, FlaskConical, Info, Lightbulb, MousePointerClick, PlugZap, RefreshCw, ShieldCheck, Snowflake, Wind, Zap, type LucideIcon } from 'lucide-react';
import type { EventKind, Subsystem } from '@/domain/types';

export const SUBSYSTEM_ICON: Record<Subsystem | 'system', LucideIcon> = {
  electrical: Zap,
  hvac: Wind,
  medical_gas: FlaskConical,
  water: Droplets,
  lifts: ArrowUpDown,
  fire: Flame,
  security: ShieldCheck,
  cold: Snowflake,
  lighting: Lightbulb,
  energy: PlugZap,
  beds: BedDouble,
  system: Cpu,
};

/** Accent colour per subsystem, used for icon chips (status still comes from tone colours and text). */
export const SUBSYSTEM_COLOR: Record<Subsystem | 'system', string> = {
  electrical: '#f5c542',
  hvac: '#38bdf8',
  medical_gas: '#a78bfa',
  water: '#60a5fa',
  lifts: '#cbd5e1',
  fire: '#fb7185',
  security: '#94b8d0',
  cold: '#7dd3fc',
  lighting: '#fde68a',
  energy: '#86efac',
  beds: '#34d399',
  system: '#94a3b8',
};

export const SUBSYSTEM_LABEL: Record<Subsystem | 'system', string> = {
  electrical: 'Electrical',
  hvac: 'HVAC',
  medical_gas: 'Medical gas',
  water: 'Water',
  lifts: 'Lifts',
  fire: 'Fire',
  security: 'Security',
  cold: 'Cold storage',
  lighting: 'Lighting',
  energy: 'Energy',
  beds: 'Beds',
  system: 'System',
};

/** Small rounded chip with the subsystem's icon. */
export function SubsystemIcon({ subsystem, size = 14, chip = true }: { subsystem: Subsystem | 'system'; size?: number; chip?: boolean }) {
  const I = SUBSYSTEM_ICON[subsystem] ?? Cpu;
  const c = SUBSYSTEM_COLOR[subsystem] ?? '#94a3b8';
  if (!chip) return <I size={size} aria-hidden style={{ color: c }} className="shrink-0" />;
  return (
    <span className="inline-flex shrink-0 items-center justify-center rounded-md" style={{ width: size + 10, height: size + 10, background: `${c}22`, color: c }} title={SUBSYSTEM_LABEL[subsystem]}>
      <I size={size} aria-hidden />
      <span className="sr-only">{SUBSYSTEM_LABEL[subsystem]}</span>
    </span>
  );
}

export const EVENT_ICON: Record<EventKind, LucideIcon> = {
  stage: Flag,
  state: RefreshCw,
  alarm: Bell,
  clear: BellOff,
  command: MousePointerClick,
  info: Info,
};
export { CheckCheck };
