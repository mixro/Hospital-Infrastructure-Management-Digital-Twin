import type { Permission, Role } from './types';

export const ROLE_LABEL: Record<Role, string> = {
  admin: 'System administrator',
  engineer: 'Hospital engineer',
  facility_manager: 'Facility manager',
  ward_manager: 'Ward manager',
  viewer: 'Read-only viewer',
};

/**
 * Role → permission matrix.
 *
 * IMPORTANT: this prototype is frontend-only. These checks run in the browser
 * command layer (SimulatedSource), which mirrors where a backend would enforce
 * them, but anyone can switch role in the demo. They are NOT a security control.
 * A real deployment must enforce them server-side.
 */
export const ROLE_PERMISSIONS: Record<Role, Permission[]> = {
  admin: ['sim.run', 'sim.run_restricted', 'alarm.ack', 'alarm.comment', 'bed.update', 'config.edit', 'user.manage', 'audit.view', 'maintenance.edit', 'control.operate'],
  engineer: ['sim.run', 'sim.run_restricted', 'alarm.ack', 'alarm.comment', 'maintenance.edit', 'control.operate'],
  facility_manager: ['sim.run', 'alarm.comment', 'maintenance.edit'],
  ward_manager: ['bed.update', 'alarm.comment'],
  viewer: [],
};

export function can(role: Role, p: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(p);
}

export const PERMISSION_LABEL: Record<Permission, string> = {
  'sim.run': 'Run standard simulations',
  'sim.run_restricted': 'Run fault-injection simulations',
  'alarm.ack': 'Acknowledge alarms',
  'alarm.comment': 'Comment on alarms',
  'bed.update': 'Update bed status',
  'config.edit': 'Edit configuration',
  'user.manage': 'Manage users and roles',
  'audit.view': 'View audit log',
  'maintenance.edit': 'Edit maintenance work orders',
  'control.operate': 'Operate simulated plant controls',
};
