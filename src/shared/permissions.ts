import type { AccessLevel, ModuleId, PermissionAction, UserRecord, UserRole } from './types.ts';

export const ALL_ROLES: UserRole[] = [
  'Admin',
  'Manager',
  'Teller',
  'Bookkeeper',
  'Reader',
  'Office Clerk',
];

export const ROLE_ACCESS_MATRIX: Record<UserRole, Record<ModuleId, AccessLevel>> = {
  Admin: {
    dashboard: 'Full',
    tasks: 'Full',
    employees: 'Full',
    users: 'Full',
    consumers: 'Full',
    readings: 'Full',
    bills: 'Full',
    payments: 'Full',
    installations: 'Full',
    inventory: 'Full',
    ledger: 'Full',
    reports: 'Full',
    accounting: 'Full',
    complaints: 'Full',
    settings: 'Full',
    'audit-logs': 'Full',
  },
  Manager: {
    dashboard: 'Full',
    tasks: 'Full',
    employees: 'View',
    users: 'Manage', // Manage existing non-Admin users; cannot create users or modify protected Admin
    consumers: 'Full',
    readings: 'Full',
    bills: 'Full',
    payments: 'Full',
    installations: 'Full',
    inventory: 'Full',
    ledger: 'Full',
    reports: 'Full',
    accounting: 'Full',
    complaints: 'Full',
    settings: 'Limited',
    'audit-logs': 'View',
  },
  Teller: {
    dashboard: 'Limited',
    tasks: 'Limited',
    employees: 'No',
    users: 'No',
    consumers: 'View',
    readings: 'No',
    bills: 'View',
    payments: 'Full',
    installations: 'View',
    inventory: 'View',
    ledger: 'View',
    reports: 'Limited',
    accounting: 'No',
    complaints: 'Limited',
    settings: 'No',
    'audit-logs': 'No',
  },
  Bookkeeper: {
    dashboard: 'Limited',
    tasks: 'Limited',
    employees: 'No',
    users: 'No',
    consumers: 'View',
    readings: 'No',
    bills: 'View',
    payments: 'View',
    installations: 'View',
    inventory: 'View',
    ledger: 'View',
    reports: 'Full',
    accounting: 'Full',
    complaints: 'View',
    settings: 'No',
    'audit-logs': 'No',
  },
  Reader: {
    dashboard: 'Limited',
    tasks: 'Limited',
    employees: 'No',
    users: 'No',
    consumers: 'Limited',
    readings: 'Full',
    bills: 'Full',
    payments: 'No',
    installations: 'No',
    inventory: 'No',
    ledger: 'No',
    reports: 'Limited',
    accounting: 'No',
    complaints: 'Limited',
    settings: 'No',
    'audit-logs': 'No',
  },
  'Office Clerk': {
    dashboard: 'Limited',
    tasks: 'Limited',
    employees: 'No',
    users: 'No',
    consumers: 'Full',
    readings: 'View',
    bills: 'View',
    payments: 'View',
    installations: 'Limited',
    inventory: 'Limited',
    ledger: 'Full',
    reports: 'No',
    accounting: 'No',
    complaints: 'Limited',
    settings: 'No',
    'audit-logs': 'No',
  },
};

export function getModuleAccess(role: UserRole, moduleId: ModuleId): AccessLevel {
  return ROLE_ACCESS_MATRIX[role]?.[moduleId] ?? 'No';
}

export function canAccessModule(role: UserRole, moduleId: ModuleId): boolean {
  return getModuleAccess(role, moduleId) !== 'No';
}

export function hasActionPermission(
  user: Pick<UserRecord, 'role' | 'extraPermissions'>,
  moduleId: ModuleId,
  action: PermissionAction
): boolean {
  if (user.role === 'Admin') return true;
  const level = getModuleAccess(user.role, moduleId);
  if (level === 'No') return false;

  const extraKey = `${moduleId}:${action}`;
  if (user.extraPermissions?.includes(extraKey)) return true;

  if (action === 'read') return true;

  switch (moduleId) {
    case 'users':
      if (user.role === 'Manager') {
        return action === 'update';
      }
      return false;

    case 'employees':
      return false; // Only Admin may create, update, or delete employee records and roles

    case 'consumers':
      if (level === 'Full') return true; // Server enforces archiving over permanent deletion when history exists
      return false;

    case 'readings':
      if (user.role === 'Manager' || user.role === 'Reader') {
        return action === 'create' || action === 'update';
      }
      return false;

    case 'bills':
      if (user.role === 'Manager') return true;
      if (user.role === 'Reader') {
        // Reader records readings, edits/deletes bills, submits adjustments
        return action === 'create' || action === 'update' || action === 'delete';
      }
      return false;

    case 'payments':
      if (user.role === 'Manager') return action !== 'delete';
      if (user.role === 'Teller') {
        return action === 'create' || action === 'export';
      }
      return false;

    case 'installations':
      if (level === 'Full') return true;
      if (user.role === 'Office Clerk') return action === 'create' || action === 'update';
      return false;

    case 'inventory':
      if (level === 'Full') return true;
      if (level === 'Limited') return action === 'create' || action === 'update';
      return false;

    case 'ledger':
      return level === 'Full' ? action !== 'delete' : action === 'export';

    case 'complaints':
      if (level === 'Full') return true;
      if (level === 'Limited') return action === 'create' || action === 'update';
      return false;

    case 'reports':
      return level === 'Full' || level === 'Limited' ? action === 'export' : false;

    case 'accounting':
      return level === 'Full' ? action === 'create' || action === 'export' || action === 'update' : false;

    case 'settings':
      if (user.role === 'Manager') return action === 'update';
      return false;

    case 'tasks':
      if (level === 'Full') return true;
      return action === 'create' || action === 'update' || action === 'delete';

    case 'audit-logs':
      return action === 'export' && user.role === 'Manager';

    default:
      return false;
  }
}

export function formatPeso(cents: number): string {
  const isNegative = cents < 0;
  const abs = Math.abs(cents);
  const whole = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, '0');
  return `${isNegative ? '-' : ''}₱${whole.toLocaleString('en-US')}.${frac}`;
}

export function toCents(amount: number): number {
  return Math.round(Number(amount) * 100);
}

export const CONSUMER_TYPE_CODES: Record<string, string> = {
  Commercial: '11',
  Residential: '12',
  Industrial: '13',
  Government: '14',
  Institutional: '15',
  'Agricultural/Farming': '16',
};

export function getConsumerTypeCode(consumerType: string): string {
  return CONSUMER_TYPE_CODES[consumerType] || '19';
}

export const STANDARD_ZONES = [
  'Zone 011',
  'Zone 021',
  'Zone 031',
  'Zone 041',
  'Zone 051',
  'Zone 061',
  'Zone 071',
  'Zone 081',
  'Zone 091',
  'Zone 110',
  'Zone 112',
  'Zone 113',
  'Zone 114',
  'Zone 115',
  'Zone 116',
  'Zone 117',
  'Zone 118',
  'Zone 119',
] as const;

export function getZoneCode(zoneName: string): string {
  const match = zoneName.match(/\d+/);
  if (!match) return '011';
  return match[0].slice(-3).padStart(3, '0');
}

export function formatAccountNumber(zoneName: string, consumerType: string, refDigits: string | number): string {
  const zoneCode = getZoneCode(zoneName);
  const typeCode = getConsumerTypeCode(consumerType);
  const cleanDigits = String(refDigits).replace(/\D/g, '').slice(-5).padStart(5, '0');
  return `${zoneCode}-${typeCode}-${cleanDigits}`;
}

export function formatBillingPeriodMonth(period: string): string {
  const trimmed = (period || '').trim();
  const match = trimmed.match(/^(\d{4})-(\d{2})$/);
  if (!match) return trimmed;
  const year = Number(match[1]);
  const monthIdx = Number(match[2]) - 1;
  if (monthIdx < 0 || monthIdx > 11) return trimmed;
  const dt = new Date(Date.UTC(year, monthIdx, 1));
  return dt.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}
