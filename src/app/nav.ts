import { Activity, ArrowUpDown, BedDouble, Box, Droplets, FileBarChart, Flame, FlaskConical, Gauge, GraduationCap, Lightbulb, LineChart, PlugZap, Settings, ShieldAlert, ShieldCheck, Snowflake, Wind, Wrench, Zap, type LucideIcon } from 'lucide-react';

export interface NavItem {
  to: string;
  label: string;
  /** Short label for the phone bar. */
  short: string;
  icon: LucideIcon;
}
/** Pages grouped the way a control room works: watch, then a system, then learning and records. */
export const NAV_GROUPS: { title: string; items: NavItem[] }[] = [
  {
    title: 'Operate',
    items: [
      { to: '/', label: 'Overview', short: 'Overview', icon: Gauge },
      { to: '/alarms', label: 'Alarms & events', short: 'Alarms', icon: ShieldAlert },
      { to: '/trends', label: 'Trends', short: 'Trends', icon: LineChart },
      { to: '/3d', label: '3D hospital model', short: '3D model', icon: Box },
    ],
  },
  {
    title: 'Building systems',
    items: [
      { to: '/electrical', label: 'Electrical', short: 'Electrical', icon: Zap },
      { to: '/hvac', label: 'HVAC', short: 'HVAC', icon: Wind },
      { to: '/water', label: 'Water', short: 'Water', icon: Droplets },
      { to: '/medical-gas', label: 'Medical gas', short: 'Med gas', icon: FlaskConical },
      { to: '/lifts', label: 'Lifts', short: 'Lifts', icon: ArrowUpDown },
      { to: '/fire', label: 'Fire & safety', short: 'Fire', icon: Flame },
      { to: '/security', label: 'Security & nurse call', short: 'Security', icon: ShieldCheck },
      { to: '/cold', label: 'Cold storage & IT room', short: 'Cold', icon: Snowflake },
      { to: '/lighting', label: 'Lighting', short: 'Lighting', icon: Lightbulb },
      { to: '/energy', label: 'Energy', short: 'Energy', icon: PlugZap },
    ],
  },
  {
    title: 'Learn',
    items: [
      { to: '/learn', label: 'Learning center', short: 'Learn', icon: GraduationCap },
      { to: '/simulation', label: 'Simulation Center', short: 'Simulation', icon: Activity },
    ],
  },
  {
    title: 'Hospital & records',
    items: [
      { to: '/beds', label: 'Beds & wards', short: 'Beds', icon: BedDouble },
      { to: '/assets', label: 'Assets & maintenance', short: 'Assets', icon: Wrench },
      { to: '/reports', label: 'Reports & analytics', short: 'Reports', icon: FileBarChart },
      { to: '/admin', label: 'Administration', short: 'Admin', icon: Settings },
    ],
  },
];
export const NAV: NavItem[] = NAV_GROUPS.flatMap((g) => g.items);
export const NAV_ICON: Record<string, LucideIcon> = Object.fromEntries(NAV.map((n) => [n.to, n.icon]));
