import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  AccountingEntry,
  AuditLogRecord,
  BillAdjustmentRecord,
  BillRecord,
  ComplaintRecord,
  ConsumerLedgerEntry,
  ConsumerRecord,
  DisconnectionRecord,
  EmployeeRecord,
  EmployeeRoleConfig,
  InstallationRecord,
  InventoryItem,
  MeterReadingRecord,
  NotificationItem,
  OperationalTask,
  PaymentRecord,
  PenaltyRecord,
  ReconnectionRecord,
  ServerUserRecord,
  SystemSettings,
  UserRecord,
  WaterRateConfig,
} from '../src/shared/types.ts';
import { formatAccountNumber } from '../src/shared/permissions.ts';
import { enqueueMysqlSync, initMysqlPersistence, syncMysqlNow } from './mysql-store.ts';
import { hashPassword, revokeNonAdminSessions } from './security.ts';

export interface WbcsDatabase {
  users: ServerUserRecord[];
  employees: EmployeeRecord[];
  employeeRoles: EmployeeRoleConfig[];
  consumers: ConsumerRecord[];
  waterRates: WaterRateConfig[];
  meterReadings: MeterReadingRecord[];
  bills: BillRecord[];
  billAdjustments: BillAdjustmentRecord[];
  payments: PaymentRecord[];
  installations: InstallationRecord[];
  inventoryItems: InventoryItem[];
  disconnections: DisconnectionRecord[];
  reconnections: ReconnectionRecord[];
  penalties: PenaltyRecord[];
  ledgerEntries: ConsumerLedgerEntry[];
  complaints: ComplaintRecord[];
  accountingEntries: AccountingEntry[];
  notifications: NotificationItem[];
  auditLogs: AuditLogRecord[];
  settings: SystemSettings;
  tasks: OperationalTask[];
  counters: {
    billSeq: number;
    receiptSeq: number;
    installSeq: number;
    complaintSeq: number;
    taskSeq: number;
    accountSeq: number;
    employeeSeq: number;
    inventorySeq: number;
  };
  adminClaimed: boolean;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.join(DATA_DIR, 'wbcs-store.json');

export function defaultSettings(): SystemSettings {
  return {
    providerName: 'San Isidro Rural Waterworks & Service Cooperative',
    providerAddress: 'Poblacion East, San Isidro',
    receiptPrefix: 'OR-2026',
    billPrefix: 'WB-2026',
    minimumInstallmentCents: 10000, // ₱100.00
    allowAdvancePaymentCredit: true,
    paymentAllocationPolicy: 'oldest_first',
    penaltyPercentage: 5,
    penaltyBasis: 'original_bill',
    penaltyFrequency: 'once',
    penaltyGracePeriodDays: 5,
    maxPenaltyCents: 50000, // ₱500.00 cap
    reconnectionFeeCents: 10000, // ₱100.00
    standardInstallationFeeCents: 150000, // ₱1,500.00
    disconnectionOverdueDaysThreshold: 30,
    disconnectionUnpaidBillsThreshold: 2,
    dueDateDaysAfterBilling: 15,
    billingCycle: 'Monthly',
    abnormalConsumptionMultiplier: 1.75,
    sessionTimeoutMinutes: 30,
    consumerTypes: [
      'Residential',
      'Commercial',
      'Industrial',
      'Government',
      'Institutional',
      'Agricultural/Farming',
    ],
  };
}

export function defaultEmployeeRoles(): EmployeeRoleConfig[] {
  const now = '2026-01-01T08:00:00.000Z';
  return [
    { id: 'erole-1', name: 'Manager', description: 'Operations and field supervision', createdAt: now },
    { id: 'erole-2', name: 'Clerk', description: 'Consumer registration and ledger office support', createdAt: now },
    { id: 'erole-3', name: 'Cashier', description: 'Payment counter and receipt collection', createdAt: now },
    { id: 'erole-4', name: 'Meter Reader', description: 'Field meter reading and inspection', createdAt: now },
    { id: 'erole-5', name: 'Maintenance Personnel', description: 'Pipe repairs, installations, and disconnections', createdAt: now },
  ];
}

export function defaultWaterRates(): WaterRateConfig[] {
  return [
    {
      id: 'rate-res-2026',
      consumerType: 'Residential',
      minimumCubicMeters: 10,
      minimumChargeCents: 9000, // ₱90.00
      excessRatePerCubicCents: 1100, // ₱11.00 / m³
      effectiveDate: '2026-01-01',
      isActive: true,
      updatedBy: 'System Default',
      updatedAt: '2026-01-01T08:00:00.000Z',
    },
    {
      id: 'rate-com-2026',
      consumerType: 'Commercial',
      minimumCubicMeters: 15,
      minimumChargeCents: 25000, // ₱250.00
      excessRatePerCubicCents: 1800, // ₱18.00 / m³
      effectiveDate: '2026-01-01',
      isActive: true,
      updatedBy: 'System Default',
      updatedAt: '2026-01-01T08:00:00.000Z',
    },
    {
      id: 'rate-ind-2026',
      consumerType: 'Industrial',
      minimumCubicMeters: 25,
      minimumChargeCents: 45000, // ₱450.00
      excessRatePerCubicCents: 2400, // ₱24.00 / m³
      effectiveDate: '2026-01-01',
      isActive: true,
      updatedBy: 'System Default',
      updatedAt: '2026-01-01T08:00:00.000Z',
    },
    {
      id: 'rate-gov-2026',
      consumerType: 'Government',
      minimumCubicMeters: 15,
      minimumChargeCents: 20000, // ₱200.00
      excessRatePerCubicCents: 1500, // ₱15.00 / m³
      effectiveDate: '2026-01-01',
      isActive: true,
      updatedBy: 'System Default',
      updatedAt: '2026-01-01T08:00:00.000Z',
    },
    {
      id: 'rate-ins-2026',
      consumerType: 'Institutional',
      minimumCubicMeters: 15,
      minimumChargeCents: 22000, // ₱220.00
      excessRatePerCubicCents: 1600, // ₱16.00 / m³
      effectiveDate: '2026-01-01',
      isActive: true,
      updatedBy: 'System Default',
      updatedAt: '2026-01-01T08:00:00.000Z',
    },
    {
      id: 'rate-agr-2026',
      consumerType: 'Agricultural/Farming',
      minimumCubicMeters: 20,
      minimumChargeCents: 18000, // ₱180.00
      excessRatePerCubicCents: 1200, // ₱12.00 / m³
      effectiveDate: '2026-01-01',
      isActive: true,
      updatedBy: 'System Default',
      updatedAt: '2026-01-01T08:00:00.000Z',
    },
  ];
}

export function defaultWaterworksInventoryPresets(): Omit<InventoryItem, 'id' | 'itemCode' | 'createdAt' | 'updatedAt'>[] {
  return [
    {
      name: 'Installation Service Fee',
      category: 'Service',
      unit: 'service',
      unitPriceCents: 350000, // ₱3,500.00
      stockQty: 999,
      isActive: true,
      description: 'Standard new water service connection & tapping labor',
    },
    {
      name: 'HDPE Water Hose (1/2")',
      category: 'Pipe & Hose',
      unit: 'meter',
      unitPriceCents: 2000, // ₱20.00 per meter
      stockQty: 500,
      isActive: true,
      description: 'Flexible distribution hose billed per meter',
    },
    {
      name: 'GI / PVC Elbow (1/2")',
      category: 'Fittings & Valves',
      unit: 'piece',
      unitPriceCents: 3500, // ₱35.00
      stockQty: 200,
      isActive: true,
      description: '90-degree pipe elbow fitting',
    },
    {
      name: 'Tee Connector / Coupling (1/2")',
      category: 'Fittings & Valves',
      unit: 'piece',
      unitPriceCents: 4500, // ₱45.00
      stockQty: 150,
      isActive: true,
      description: 'Inline tee or straight connector',
    },
    {
      name: 'Brass Gate Valve (1/2")',
      category: 'Fittings & Valves',
      unit: 'piece',
      unitPriceCents: 28000, // ₱280.00
      stockQty: 60,
      isActive: true,
      description: 'Main line shutoff gate valve',
    },
    {
      name: 'Teflon Thread Seal Tape',
      category: 'Tools & Hardware',
      unit: 'piece',
      unitPriceCents: 2500, // ₱25.00
      stockQty: 300,
      isActive: true,
      description: 'PTFE thread sealing tape roll',
    },
    {
      name: 'Saddle Clamp & Meter Tailpiece Set',
      category: 'Meter & Accessories',
      unit: 'set',
      unitPriceCents: 18000, // ₱180.00
      stockQty: 80,
      isActive: true,
      description: 'Mainline saddle clamp and meter coupling set',
    },
  ];
}

export function createEmptyOperationalData(): Omit<WbcsDatabase, 'users' | 'adminClaimed'> {
  return {
    employees: [],
    employeeRoles: defaultEmployeeRoles(),
    consumers: [],
    waterRates: defaultWaterRates(),
    meterReadings: [],
    bills: [],
    billAdjustments: [],
    payments: [],
    installations: [],
    inventoryItems: [],
    disconnections: [],
    reconnections: [],
    penalties: [],
    ledgerEntries: [],
    complaints: [],
    accountingEntries: [],
    notifications: [],
    auditLogs: [],
    settings: defaultSettings(),
    tasks: [],
    counters: {
      billSeq: 1,
      receiptSeq: 1,
      installSeq: 1,
      complaintSeq: 1,
      taskSeq: 1,
      accountSeq: 1,
      employeeSeq: 1,
      inventorySeq: 1,
    },
  };
}

export function createSampleSeedData(): Omit<WbcsDatabase, 'users' | 'adminClaimed'> {
  const settings = defaultSettings();
  const employeeRoles = defaultEmployeeRoles();

  const employees: EmployeeRecord[] = [
    {
      id: 'emp-1',
      employeeCode: 'EMP-001',
      firstName: 'Diana',
      lastName: 'Cruz',
      contactNumber: '0917-400-1001',
      email: 'diana.cruz@aqualedger.local',
      address: 'Poblacion East, San Isidro',
      roleId: 'erole-1',
      roleName: 'Manager',
      status: 'Active',
      hireDate: '2022-02-01',
      createdAt: '2026-01-01T08:00:00.000Z',
      updatedAt: '2026-01-01T08:00:00.000Z',
    },
    {
      id: 'emp-2',
      employeeCode: 'EMP-002',
      firstName: 'Marco',
      lastName: 'Mendoza',
      contactNumber: '0918-400-1002',
      email: 'marco.mendoza@aqualedger.local',
      address: 'Purok 2, Brgy. San Roque',
      roleId: 'erole-4',
      roleName: 'Meter Reader',
      status: 'Active',
      hireDate: '2023-04-15',
      createdAt: '2026-01-01T08:00:00.000Z',
      updatedAt: '2026-01-01T08:00:00.000Z',
    },
    {
      id: 'emp-3',
      employeeCode: 'EMP-003',
      firstName: 'Clarisse',
      lastName: 'Reyes',
      contactNumber: '0917-400-1003',
      email: 'clarisse.reyes@aqualedger.local',
      address: 'Purok 1, Poblacion',
      roleId: 'erole-3',
      roleName: 'Cashier',
      status: 'Active',
      hireDate: '2023-08-10',
      createdAt: '2026-01-01T08:00:00.000Z',
      updatedAt: '2026-01-01T08:00:00.000Z',
    },
    {
      id: 'emp-4',
      employeeCode: 'EMP-004',
      firstName: 'Grace',
      lastName: 'Lim',
      contactNumber: '0919-400-1004',
      email: 'grace.lim@aqualedger.local',
      address: 'Purok 3, San Isidro',
      roleId: 'erole-2',
      roleName: 'Clerk',
      status: 'Active',
      hireDate: '2024-01-20',
      createdAt: '2026-01-01T08:00:00.000Z',
      updatedAt: '2026-01-01T08:00:00.000Z',
    },
    {
      id: 'emp-5',
      employeeCode: 'EMP-005',
      firstName: 'Ramon',
      lastName: 'Dela Torre',
      contactNumber: '0920-400-1005',
      email: 'ramon.delatorre@aqualedger.local',
      address: 'Purok 4, Sitio Pag-asa',
      roleId: 'erole-5',
      roleName: 'Maintenance Personnel',
      status: 'Active',
      hireDate: '2024-05-05',
      createdAt: '2026-01-01T08:00:00.000Z',
      updatedAt: '2026-01-01T08:00:00.000Z',
    },
  ];

  const waterRates: WaterRateConfig[] = defaultWaterRates();

  const consumers: ConsumerRecord[] = [
    {
      id: 'con-1',
      accountNumber: 'ACCT-1001',
      firstName: 'Elena',
      middleName: 'M.',
      lastName: 'Santos',
      contactNumber: '0917-555-0101',
      address: '14 Mabini St., Brgy. Poblacion',
      purokZone: 'Purok 1',
      consumerType: 'Residential',
      meterNumber: 'MTR-4401',
      installationDate: '2023-03-15',
      accountStatus: 'Active',
      dateRegistered: '2023-03-10',
      creditBalanceCents: 0,
      isArchived: false,
      isSampleData: true,
    },
    {
      id: 'con-2',
      accountNumber: 'ACCT-1002',
      firstName: 'Roberto',
      middleName: 'D.',
      lastName: 'Villanueva',
      contactNumber: '0918-555-0142',
      address: '82 Rizal Ave., Brgy. Poblacion',
      purokZone: 'Purok 1',
      consumerType: 'Residential',
      meterNumber: 'MTR-4402',
      installationDate: '2023-05-22',
      accountStatus: 'Active',
      dateRegistered: '2023-05-18',
      creditBalanceCents: 0,
      isArchived: false,
      isSampleData: true,
    },
    {
      id: 'con-3',
      accountNumber: 'ACCT-1003',
      firstName: 'Marisol',
      lastName: 'Bautista',
      contactNumber: '0917-555-0188',
      address: '5 Market Road, Commercial Block',
      purokZone: 'Purok 2',
      consumerType: 'Commercial',
      meterNumber: 'MTR-4403',
      installationDate: '2022-11-04',
      accountStatus: 'Active',
      dateRegistered: '2022-11-01',
      creditBalanceCents: 0,
      isArchived: false,
      isSampleData: true,
    },
    {
      id: 'con-4',
      accountNumber: 'ACCT-1004',
      firstName: 'Dante',
      middleName: 'R.',
      lastName: 'Magpantay',
      contactNumber: '0920-555-0193',
      address: 'Sitio Bukid, Zone 3',
      purokZone: 'Purok 3',
      consumerType: 'Agricultural/Farming',
      meterNumber: 'MTR-4404',
      installationDate: '2024-01-12',
      accountStatus: 'Disconnected',
      dateRegistered: '2024-01-08',
      creditBalanceCents: 0,
      isArchived: false,
      isSampleData: true,
    },
    {
      id: 'con-5',
      accountNumber: 'ACCT-1005',
      firstName: 'Lourdes',
      lastName: 'Castillo',
      contactNumber: '0919-555-0210',
      address: '29 Bonifacio Ext., Brgy. San Roque',
      purokZone: 'Purok 2',
      consumerType: 'Residential',
      meterNumber: 'MTR-4405',
      installationDate: '2024-07-19',
      accountStatus: 'Active',
      dateRegistered: '2024-07-15',
      creditBalanceCents: 0,
      isArchived: false,
      isSampleData: true,
    },
    {
      id: 'con-6',
      accountNumber: 'ACCT-1006',
      firstName: 'Arnel',
      lastName: 'Dizon',
      contactNumber: '0927-555-0255',
      address: 'Lot 7 Phase 2, Sitio Pag-asa',
      purokZone: 'Purok 4',
      consumerType: 'Residential',
      meterNumber: 'MTR-PENDING-06',
      installationDate: '',
      accountStatus: 'Pending Installation',
      dateRegistered: '2026-11-20',
      creditBalanceCents: 0,
      isArchived: false,
      isSampleData: true,
    },
  ];

  const resSnapshot = {
    consumerType: 'Residential',
    minimumCubicMeters: 10,
    minimumChargeCents: 9000,
    excessRatePerCubicCents: 1100,
    effectiveDate: '2026-01-01',
  };

  const comSnapshot = {
    consumerType: 'Commercial',
    minimumCubicMeters: 15,
    minimumChargeCents: 25000,
    excessRatePerCubicCents: 1800,
    effectiveDate: '2026-01-01',
  };

  const agrSnapshot = {
    consumerType: 'Agricultural/Farming',
    minimumCubicMeters: 20,
    minimumChargeCents: 18000,
    excessRatePerCubicCents: 1200,
    effectiveDate: '2026-01-01',
  };

  const meterReadings: MeterReadingRecord[] = [
    // Elena Santos (con-1): 56 -> 75 = 19 m³ (Section 5.3 example)
    {
      id: 'read-1',
      consumerId: 'con-1',
      accountNumber: 'ACCT-1001',
      meterNumber: 'MTR-4401',
      billingPeriod: '2026-11',
      previousReading: 56,
      presentReading: 75,
      consumption: 19,
      readingDate: '2026-11-01',
      readerId: 'seed-reader',
      readerName: 'Marco Mendoza (Reader)',
      remarks: 'Normal residential meter reading',
      isRolloverOrCorrection: false,
      isAbnormal: false,
      createdAt: '2026-11-01T09:15:00.000Z',
    },
    // Roberto Villanueva (con-2): 3 months normal (12, 14, 13) then Nov abnormal 40 m³ (Section 6 example)
    {
      id: 'read-2a',
      consumerId: 'con-2',
      accountNumber: 'ACCT-1002',
      meterNumber: 'MTR-4402',
      billingPeriod: '2026-08',
      previousReading: 100,
      presentReading: 112,
      consumption: 12,
      readingDate: '2026-08-01',
      readerId: 'seed-reader',
      readerName: 'Marco Mendoza (Reader)',
      remarks: 'Regular reading',
      isRolloverOrCorrection: false,
      isAbnormal: false,
      createdAt: '2026-08-01T09:00:00.000Z',
    },
    {
      id: 'read-2b',
      consumerId: 'con-2',
      accountNumber: 'ACCT-1002',
      meterNumber: 'MTR-4402',
      billingPeriod: '2026-09',
      previousReading: 112,
      presentReading: 126,
      consumption: 14,
      readingDate: '2026-09-01',
      readerId: 'seed-reader',
      readerName: 'Marco Mendoza (Reader)',
      remarks: 'Regular reading',
      isRolloverOrCorrection: false,
      isAbnormal: false,
      createdAt: '2026-09-01T09:00:00.000Z',
    },
    {
      id: 'read-2c',
      consumerId: 'con-2',
      accountNumber: 'ACCT-1002',
      meterNumber: 'MTR-4402',
      billingPeriod: '2026-10',
      previousReading: 126,
      presentReading: 139,
      consumption: 13,
      readingDate: '2026-10-01',
      readerId: 'seed-reader',
      readerName: 'Marco Mendoza (Reader)',
      remarks: 'Regular reading',
      isRolloverOrCorrection: false,
      isAbnormal: false,
      createdAt: '2026-10-01T09:00:00.000Z',
    },
    {
      id: 'read-2d',
      consumerId: 'con-2',
      accountNumber: 'ACCT-1002',
      meterNumber: 'MTR-4402',
      billingPeriod: '2026-11',
      previousReading: 139,
      presentReading: 179,
      consumption: 40,
      readingDate: '2026-11-02',
      readerId: 'seed-reader',
      readerName: 'Marco Mendoza (Reader)',
      remarks: 'Suspected underground service pipe leak reported by homeowner',
      isRolloverOrCorrection: false,
      isAbnormal: true,
      abnormalReason: 'Consumption 40 m³ exceeds 1.75× 3-month average (13 m³)',
      createdAt: '2026-11-02T10:20:00.000Z',
    },
    // Marisol Bautista (con-3): Commercial 30 m³ = ₱250 + 15*18 = ₱520
    {
      id: 'read-3',
      consumerId: 'con-3',
      accountNumber: 'ACCT-1003',
      meterNumber: 'MTR-4403',
      billingPeriod: '2026-11',
      previousReading: 210,
      presentReading: 240,
      consumption: 30,
      readingDate: '2026-11-02',
      readerId: 'seed-reader',
      readerName: 'Marco Mendoza (Reader)',
      remarks: 'Commercial stall meter read',
      isRolloverOrCorrection: false,
      isAbnormal: false,
      createdAt: '2026-11-02T11:05:00.000Z',
    },
    // Lourdes Castillo (con-5): Staggered payment example (₱500 bill -> ₱200 + ₱150 paid, ₱150 remaining)
    {
      id: 'read-5',
      consumerId: 'con-5',
      accountNumber: 'ACCT-1005',
      meterNumber: 'MTR-4405',
      billingPeriod: '2026-11',
      previousReading: 40,
      presentReading: 87,
      consumption: 47,
      readingDate: '2026-11-01',
      readerId: 'seed-reader',
      readerName: 'Marco Mendoza (Reader)',
      remarks: 'Verified high garden usage',
      isRolloverOrCorrection: false,
      isAbnormal: false,
      createdAt: '2026-11-01T14:10:00.000Z',
    },
  ];

  const bills: BillRecord[] = [
    {
      id: 'bill-1',
      billNumber: 'WB-2026-0001',
      consumerId: 'con-1',
      accountNumber: 'ACCT-1001',
      consumerName: 'Elena M. Santos',
      consumerType: 'Residential',
      meterNumber: 'MTR-4401',
      readingId: 'read-1',
      billingPeriod: '2026-11',
      previousReading: 56,
      presentReading: 75,
      consumption: 19,
      minimumChargeCents: 9000,
      excessChargeCents: 9900, // 9 * ₱11 = ₱99
      additionalChargesCents: 0,
      penaltyCents: 0,
      adjustmentDeltaCents: 0,
      totalAmountDueCents: 18900, // ₱189.00
      amountPaidCents: 0,
      remainingBalanceCents: 18900,
      rateSnapshot: resSnapshot,
      readingDate: '2026-11-01',
      billingDate: '2026-11-02',
      dueDate: '2026-11-17',
      status: 'Unpaid',
      isAbnormalFlagged: false,
      isSampleData: true,
      createdBy: 'Marco Mendoza',
      createdAt: '2026-11-02T09:00:00.000Z',
    },
    {
      id: 'bill-2a',
      billNumber: 'WB-2026-0002',
      consumerId: 'con-2',
      accountNumber: 'ACCT-1002',
      consumerName: 'Roberto D. Villanueva',
      consumerType: 'Residential',
      meterNumber: 'MTR-4402',
      readingId: 'read-2a',
      billingPeriod: '2026-08',
      previousReading: 100,
      presentReading: 112,
      consumption: 12,
      minimumChargeCents: 9000,
      excessChargeCents: 2200,
      additionalChargesCents: 0,
      penaltyCents: 0,
      adjustmentDeltaCents: 0,
      totalAmountDueCents: 11200,
      amountPaidCents: 11200,
      remainingBalanceCents: 0,
      rateSnapshot: resSnapshot,
      readingDate: '2026-08-01',
      billingDate: '2026-08-02',
      dueDate: '2026-08-17',
      status: 'Paid',
      isAbnormalFlagged: false,
      isSampleData: true,
      createdBy: 'Marco Mendoza',
      createdAt: '2026-08-02T09:00:00.000Z',
    },
    {
      id: 'bill-2b',
      billNumber: 'WB-2026-0003',
      consumerId: 'con-2',
      accountNumber: 'ACCT-1002',
      consumerName: 'Roberto D. Villanueva',
      consumerType: 'Residential',
      meterNumber: 'MTR-4402',
      readingId: 'read-2b',
      billingPeriod: '2026-09',
      previousReading: 112,
      presentReading: 126,
      consumption: 14,
      minimumChargeCents: 9000,
      excessChargeCents: 4400,
      additionalChargesCents: 0,
      penaltyCents: 0,
      adjustmentDeltaCents: 0,
      totalAmountDueCents: 13400,
      amountPaidCents: 13400,
      remainingBalanceCents: 0,
      rateSnapshot: resSnapshot,
      readingDate: '2026-09-01',
      billingDate: '2026-09-02',
      dueDate: '2026-09-17',
      status: 'Paid',
      isAbnormalFlagged: false,
      isSampleData: true,
      createdBy: 'Marco Mendoza',
      createdAt: '2026-09-02T09:00:00.000Z',
    },
    {
      id: 'bill-2c',
      billNumber: 'WB-2026-0004',
      consumerId: 'con-2',
      accountNumber: 'ACCT-1002',
      consumerName: 'Roberto D. Villanueva',
      consumerType: 'Residential',
      meterNumber: 'MTR-4402',
      readingId: 'read-2c',
      billingPeriod: '2026-10',
      previousReading: 126,
      presentReading: 139,
      consumption: 13,
      minimumChargeCents: 9000,
      excessChargeCents: 3300,
      additionalChargesCents: 0,
      penaltyCents: 0,
      adjustmentDeltaCents: 0,
      totalAmountDueCents: 12300,
      amountPaidCents: 12300,
      remainingBalanceCents: 0,
      rateSnapshot: resSnapshot,
      readingDate: '2026-10-01',
      billingDate: '2026-10-02',
      dueDate: '2026-10-17',
      status: 'Paid',
      isAbnormalFlagged: false,
      isSampleData: true,
      createdBy: 'Marco Mendoza',
      createdAt: '2026-10-02T09:00:00.000Z',
    },
    {
      id: 'bill-2d',
      billNumber: 'WB-2026-0005',
      consumerId: 'con-2',
      accountNumber: 'ACCT-1002',
      consumerName: 'Roberto D. Villanueva',
      consumerType: 'Residential',
      meterNumber: 'MTR-4402',
      readingId: 'read-2d',
      billingPeriod: '2026-11',
      previousReading: 139,
      presentReading: 179,
      consumption: 40,
      minimumChargeCents: 9000,
      excessChargeCents: 33000, // 30 * ₱11 = ₱330 -> total ₱420
      additionalChargesCents: 0,
      penaltyCents: 0,
      adjustmentDeltaCents: 0,
      totalAmountDueCents: 42000,
      amountPaidCents: 0,
      remainingBalanceCents: 42000,
      rateSnapshot: resSnapshot,
      readingDate: '2026-11-02',
      billingDate: '2026-11-03',
      dueDate: '2026-11-18',
      status: 'Unpaid',
      isAbnormalFlagged: true,
      isSampleData: true,
      createdBy: 'Marco Mendoza',
      createdAt: '2026-11-03T09:00:00.000Z',
    },
    {
      id: 'bill-3',
      billNumber: 'WB-2026-0006',
      consumerId: 'con-3',
      accountNumber: 'ACCT-1003',
      consumerName: 'Marisol Bautista',
      consumerType: 'Commercial',
      meterNumber: 'MTR-4403',
      readingId: 'read-3',
      billingPeriod: '2026-11',
      previousReading: 210,
      presentReading: 240,
      consumption: 30,
      minimumChargeCents: 25000,
      excessChargeCents: 27000, // 15 * ₱18
      additionalChargesCents: 0,
      penaltyCents: 0,
      adjustmentDeltaCents: 0,
      totalAmountDueCents: 52000, // ₱520.00
      amountPaidCents: 52000,
      remainingBalanceCents: 0,
      rateSnapshot: comSnapshot,
      readingDate: '2026-11-02',
      billingDate: '2026-11-03',
      dueDate: '2026-11-18',
      status: 'Paid',
      isAbnormalFlagged: false,
      isSampleData: true,
      createdBy: 'Marco Mendoza',
      createdAt: '2026-11-03T10:00:00.000Z',
    },
    {
      id: 'bill-4',
      billNumber: 'WB-2026-0007',
      consumerId: 'con-4',
      accountNumber: 'ACCT-1004',
      consumerName: 'Dante R. Magpantay',
      consumerType: 'Agricultural/Farming',
      meterNumber: 'MTR-4404',
      readingId: 'read-4',
      billingPeriod: '2026-10',
      previousReading: 300,
      presentReading: 346,
      consumption: 46,
      minimumChargeCents: 18000,
      excessChargeCents: 31200, // 26 * 12 = 312 -> total 492 -> adjusted/rounded sample ₱500
      additionalChargesCents: 800,
      penaltyCents: 2500, // 5% penalty ₱25.00
      adjustmentDeltaCents: 0,
      totalAmountDueCents: 52500,
      amountPaidCents: 0,
      remainingBalanceCents: 52500,
      rateSnapshot: agrSnapshot,
      readingDate: '2026-10-01',
      billingDate: '2026-10-02',
      dueDate: '2026-10-17',
      status: 'Overdue',
      isAbnormalFlagged: false,
      isSampleData: true,
      createdBy: 'Marco Mendoza',
      createdAt: '2026-10-02T10:00:00.000Z',
    },
    {
      id: 'bill-5',
      billNumber: 'WB-2026-0008',
      consumerId: 'con-5',
      accountNumber: 'ACCT-1005',
      consumerName: 'Lourdes Castillo',
      consumerType: 'Residential',
      meterNumber: 'MTR-4405',
      readingId: 'read-5',
      billingPeriod: '2026-11',
      previousReading: 40,
      presentReading: 87,
      consumption: 47,
      minimumChargeCents: 9000,
      excessChargeCents: 40700, // 37 * ₱11 = ₱407 -> ₱497 + ₱3 meter maintenance = ₱500
      additionalChargesCents: 300,
      penaltyCents: 0,
      adjustmentDeltaCents: 0,
      totalAmountDueCents: 50000,
      amountPaidCents: 35000, // ₱200 + ₱150
      remainingBalanceCents: 15000, // ₱150 remaining
      rateSnapshot: resSnapshot,
      readingDate: '2026-11-01',
      billingDate: '2026-11-02',
      dueDate: '2026-11-17',
      status: 'Partially Paid',
      isAbnormalFlagged: false,
      isSampleData: true,
      createdBy: 'Marco Mendoza',
      createdAt: '2026-11-02T11:00:00.000Z',
    },
  ];

  const billAdjustments: BillAdjustmentRecord[] = [
    {
      id: 'adj-1',
      billId: 'bill-2d',
      billNumber: 'WB-2026-0005',
      consumerId: 'con-2',
      consumerName: 'Roberto D. Villanueva',
      billingPeriod: '2026-11',
      originalConsumption: 40,
      proposedConsumption: 13,
      threeMonthHistory: [
        { period: '2026-08', consumption: 12 },
        { period: '2026-09', consumption: 14 },
        { period: '2026-10', consumption: 13 },
      ],
      originalChargeCents: 42000, // ₱420.00
      proposedChargeCents: 12300, // ₱123.00 (10m³ ₱90 + 3m³ × ₱11)
      reason: 'Unnoticed underground service pipe leak verified during field inspection',
      notes: 'Consumer repaired pipe valve on Nov 4. Requesting 3-month average adjustment per policy.',
      status: 'Pending',
      requestedById: 'seed-reader',
      requestedByName: 'Marco Mendoza (Reader)',
      requestedAt: '2026-11-04T11:30:00.000Z',
    },
  ];

  const payments: PaymentRecord[] = [
    {
      id: 'pay-1',
      receiptNumber: 'OR-2026-00001',
      consumerId: 'con-3',
      accountNumber: 'ACCT-1003',
      consumerName: 'Marisol Bautista',
      amountCents: 52000,
      method: 'GCash',
      providerReference: 'GC-998124501',
      providerTransactionId: 'TXN-GC-20261105-01',
      verifiedViaProvider: true,
      allocations: [
        {
          targetType: 'bill',
          targetId: 'bill-3',
          label: 'WB-2026-0006 (2026-11)',
          amountCents: 52000,
        },
      ],
      remainingConsumerBalanceCents: 0,
      processedById: 'seed-teller',
      processedByName: 'Clarisse Reyes (Teller)',
      paymentDate: '2026-11-05T09:45:00.000Z',
      status: 'Confirmed',
      isSampleData: true,
    },
    {
      id: 'pay-2',
      receiptNumber: 'OR-2026-00002',
      consumerId: 'con-5',
      accountNumber: 'ACCT-1005',
      consumerName: 'Lourdes Castillo',
      amountCents: 20000,
      method: 'Cash',
      verifiedViaProvider: true,
      allocations: [
        {
          targetType: 'bill',
          targetId: 'bill-5',
          label: 'WB-2026-0008 (2026-11)',
          amountCents: 20000,
        },
      ],
      remainingConsumerBalanceCents: 30000,
      processedById: 'seed-teller',
      processedByName: 'Clarisse Reyes (Teller)',
      paymentDate: '2026-11-06T14:15:00.000Z',
      status: 'Confirmed',
      isSampleData: true,
    },
    {
      id: 'pay-3',
      receiptNumber: 'OR-2026-00003',
      consumerId: 'con-5',
      accountNumber: 'ACCT-1005',
      consumerName: 'Lourdes Castillo',
      amountCents: 15000,
      method: 'Cash',
      verifiedViaProvider: true,
      allocations: [
        {
          targetType: 'bill',
          targetId: 'bill-5',
          label: 'WB-2026-0008 (2026-11)',
          amountCents: 15000,
        },
      ],
      remainingConsumerBalanceCents: 15000,
      processedById: 'seed-teller',
      processedByName: 'Clarisse Reyes (Teller)',
      paymentDate: '2026-11-12T10:05:00.000Z',
      status: 'Confirmed',
      isSampleData: true,
    },
  ];

  const installations: InstallationRecord[] = [
    {
      id: 'inst-1',
      referenceNumber: 'INS-2026-001',
      consumerId: 'con-6',
      applicantName: 'Arnel Dizon',
      contactNumber: '0927-555-0255',
      installationAddress: 'Lot 7 Phase 2, Sitio Pag-asa',
      purokZone: 'Purok 4',
      consumerType: 'Residential',
      requestedDate: '2026-11-20',
      scheduledDate: '2026-11-29',
      installationFeeCents: 150000,
      additionalChargesCents: 25000, // extra 10m mainline saddle clamp
      amountPaidCents: 0,
      status: 'Approved',
      notes: 'Site inspection cleared. Awaiting installation fee payment and meter assignment.',
      createdByName: 'Office Clerk',
      createdAt: '2026-11-20T09:30:00.000Z',
    },
  ];

  const disconnections: DisconnectionRecord[] = [
    {
      id: 'disc-1',
      consumerId: 'con-4',
      accountNumber: 'ACCT-1004',
      consumerName: 'Dante R. Magpantay',
      disconnectionDate: '2026-11-22',
      reason: 'Exceeded 30-day overdue threshold after 5% penalty notice',
      overdueAmountCents: 52500,
      responsiblePersonnel: 'Field Crew / Manager Approved',
      createdAt: '2026-11-22T15:00:00.000Z',
    },
  ];

  const reconnections: ReconnectionRecord[] = [
    {
      id: 'rec-1',
      consumerId: 'con-4',
      accountNumber: 'ACCT-1004',
      consumerName: 'Dante R. Magpantay',
      unpaidBillsCents: 50000,
      penaltiesCents: 2500,
      reconnectionFeeCents: 10000,
      otherChargesCents: 0,
      totalPayableCents: 62500, // ₱625.00 (Section 9.2 example)
      amountPaidCents: 0,
      status: 'Pending Payment',
      createdAt: '2026-11-25T10:00:00.000Z',
    },
  ];

  const penalties: PenaltyRecord[] = [
    {
      id: 'pen-1',
      billId: 'bill-4',
      billNumber: 'WB-2026-0007',
      consumerId: 'con-4',
      consumerName: 'Dante R. Magpantay',
      amountCents: 2500,
      basisAmountCents: 50000,
      percentageApplied: 5,
      appliedDate: '2026-11-10',
      appliedByName: 'Bookkeeper / Automated Policy',
    },
  ];

  const ledgerEntries: ConsumerLedgerEntry[] = [
    {
      id: 'led-1',
      consumerId: 'con-1',
      date: '2026-11-02',
      type: 'Water Bill',
      description: 'Water bill WB-2026-0001 (19 m³)',
      sourceReference: 'WB-2026-0001',
      debitCents: 18900,
      creditCents: 0,
      runningBalanceCents: 18900,
    },
    {
      id: 'led-2',
      consumerId: 'con-2',
      date: '2026-11-03',
      type: 'Water Bill',
      description: 'Water bill WB-2026-0005 (40 m³ - Flagged Abnormal)',
      sourceReference: 'WB-2026-0005',
      debitCents: 42000,
      creditCents: 0,
      runningBalanceCents: 42000,
    },
    {
      id: 'led-3',
      consumerId: 'con-3',
      date: '2026-11-03',
      type: 'Water Bill',
      description: 'Water bill WB-2026-0006 (30 m³ Commercial)',
      sourceReference: 'WB-2026-0006',
      debitCents: 52000,
      creditCents: 0,
      runningBalanceCents: 52000,
    },
    {
      id: 'led-4',
      consumerId: 'con-3',
      date: '2026-11-05',
      type: 'Payment',
      description: 'GCash payment (Ref: GC-998124501)',
      sourceReference: 'OR-2026-00001',
      debitCents: 0,
      creditCents: 52000,
      runningBalanceCents: 0,
    },
    {
      id: 'led-5',
      consumerId: 'con-4',
      date: '2026-10-02',
      type: 'Water Bill',
      description: 'Water bill WB-2026-0007 (46 m³)',
      sourceReference: 'WB-2026-0007',
      debitCents: 50000,
      creditCents: 0,
      runningBalanceCents: 50000,
    },
    {
      id: 'led-6',
      consumerId: 'con-4',
      date: '2026-11-10',
      type: 'Penalty',
      description: '5% Overdue Penalty on WB-2026-0007',
      sourceReference: 'PEN-001',
      debitCents: 2500,
      creditCents: 0,
      runningBalanceCents: 52500,
    },
    {
      id: 'led-7',
      consumerId: 'con-4',
      date: '2026-11-25',
      type: 'Reconnection Fee',
      description: 'Reconnection assessment fee (Disconnected account)',
      sourceReference: 'REC-001',
      debitCents: 10000,
      creditCents: 0,
      runningBalanceCents: 62500,
    },
    {
      id: 'led-8',
      consumerId: 'con-5',
      date: '2026-11-02',
      type: 'Water Bill',
      description: 'Water bill WB-2026-0008 (47 m³)',
      sourceReference: 'WB-2026-0008',
      debitCents: 50000,
      creditCents: 0,
      runningBalanceCents: 50000,
    },
    {
      id: 'led-9',
      consumerId: 'con-5',
      date: '2026-11-06',
      type: 'Payment',
      description: 'First staggered cash payment',
      sourceReference: 'OR-2026-00002',
      debitCents: 0,
      creditCents: 20000,
      runningBalanceCents: 30000,
    },
    {
      id: 'led-10',
      consumerId: 'con-5',
      date: '2026-11-12',
      type: 'Payment',
      description: 'Second staggered cash payment',
      sourceReference: 'OR-2026-00003',
      debitCents: 0,
      creditCents: 15000,
      runningBalanceCents: 15000,
    },
  ];

  const complaints: ComplaintRecord[] = [
    {
      id: 'cmp-1',
      referenceNumber: 'CMP-2026-001',
      consumerId: 'con-2',
      accountNumber: 'ACCT-1002',
      consumerName: 'Roberto D. Villanueva',
      category: 'Abnormal Consumption',
      description: 'November reading jumped to 40 m³ due to buried service line leak before house shutoff.',
      dateFiled: '2026-11-04',
      assignedPersonnelName: 'Manager Operations',
      status: 'Under Review',
    },
    {
      id: 'cmp-2',
      referenceNumber: 'CMP-2026-002',
      consumerId: 'con-1',
      accountNumber: 'ACCT-1001',
      consumerName: 'Elena M. Santos',
      category: 'Low Water Pressure',
      description: 'Low pressure during 6:00 AM–8:00 AM peak hours along Mabini St.',
      dateFiled: '2026-11-24',
      assignedPersonnelName: 'Marco Mendoza (Reader)',
      status: 'In Progress',
    },
  ];

  const accountingEntries: AccountingEntry[] = [
    {
      id: 'acc-1',
      date: '2026-11-02',
      category: 'Billed Charges',
      referenceNumber: 'WB-2026-0001',
      consumerName: 'Elena M. Santos',
      amountCents: 18900,
      direction: 'debit',
      notes: 'Nov 2026 Water Bill',
    },
    {
      id: 'acc-2',
      date: '2026-11-03',
      category: 'Billed Charges',
      referenceNumber: 'WB-2026-0005',
      consumerName: 'Roberto D. Villanueva',
      amountCents: 42000,
      direction: 'debit',
      notes: 'Nov 2026 Water Bill (Pending Adjustment)',
    },
    {
      id: 'acc-3',
      date: '2026-11-03',
      category: 'Billed Charges',
      referenceNumber: 'WB-2026-0006',
      consumerName: 'Marisol Bautista',
      amountCents: 52000,
      direction: 'debit',
      notes: 'Nov 2026 Commercial Water Bill',
    },
    {
      id: 'acc-4',
      date: '2026-11-05',
      category: 'Collections',
      referenceNumber: 'OR-2026-00001',
      consumerName: 'Marisol Bautista',
      amountCents: 52000,
      direction: 'credit',
      notes: 'GCash Verified Payment',
    },
    {
      id: 'acc-5',
      date: '2026-10-02',
      category: 'Billed Charges',
      referenceNumber: 'WB-2026-0007',
      consumerName: 'Dante R. Magpantay',
      amountCents: 50000,
      direction: 'debit',
      notes: 'Oct 2026 Agricultural Water Bill',
    },
    {
      id: 'acc-6',
      date: '2026-11-10',
      category: 'Penalty Income',
      referenceNumber: 'PEN-001',
      consumerName: 'Dante R. Magpantay',
      amountCents: 2500,
      direction: 'debit',
      notes: '5% Overdue Penalty',
    },
    {
      id: 'acc-7',
      date: '2026-11-25',
      category: 'Reconnection Income',
      referenceNumber: 'REC-001',
      consumerName: 'Dante R. Magpantay',
      amountCents: 10000,
      direction: 'debit',
      notes: 'Reconnection Fee Assessment',
    },
    {
      id: 'acc-8',
      date: '2026-11-02',
      category: 'Billed Charges',
      referenceNumber: 'WB-2026-0008',
      consumerName: 'Lourdes Castillo',
      amountCents: 50000,
      direction: 'debit',
      notes: 'Nov 2026 Water Bill',
    },
    {
      id: 'acc-9',
      date: '2026-11-06',
      category: 'Collections',
      referenceNumber: 'OR-2026-00002',
      consumerName: 'Lourdes Castillo',
      amountCents: 20000,
      direction: 'credit',
      notes: 'Partial Cash Installment #1',
    },
    {
      id: 'acc-10',
      date: '2026-11-12',
      category: 'Collections',
      referenceNumber: 'OR-2026-00003',
      consumerName: 'Lourdes Castillo',
      amountCents: 15000,
      direction: 'credit',
      notes: 'Partial Cash Installment #2',
    },
  ];

  const tasks: OperationalTask[] = [
    {
      id: 'task-1',
      taskCode: 'TSK-101',
      title: 'Approve 3-Month Avg Adjustment for Roberto D. Villanueva',
      description:
        'Abnormal consumption flagged (40 m³ vs 13 m³ 3-month average). Proposed adjusted charge ₱123.00 (down from ₱420.00). Requires Manager or Admin approval.',
      sourceType: 'abnormal_reading',
      linkedModule: 'bills',
      linkedRecordId: 'adj-1',
      linkedReference: 'WB-2026-0005',
      consumerId: 'con-2',
      consumerName: 'Roberto D. Villanueva',
      assignedRole: 'Manager',
      assignedEmployeeId: 'emp-1',
      assignedEmployeeName: 'Diana Cruz',
      status: 'Needs Approval',
      priority: 'High',
      dueDate: '2026-11-28',
      autoGenerated: true,
      comments: [
        {
          id: 'cmt-1',
          authorId: 'seed-reader',
          authorName: 'Marco Mendoza',
          authorRole: 'Reader',
          body: 'Checked meter MTR-4402 on site. Leak repaired by consumer; 3-month average is 13 m³.',
          createdAt: '2026-11-04T11:32:00.000Z',
        },
      ],
      createdAt: '2026-11-04T11:30:00.000Z',
      updatedAt: '2026-11-04T11:32:00.000Z',
    },
    {
      id: 'task-2',
      taskCode: 'TSK-102',
      title: 'Collect Reconnection Settlement for Dante R. Magpantay',
      description:
        'Disconnected account ACCT-1004 requesting reconnection. Total payable ₱625.00 (₱500 bill + ₱25 penalty + ₱100 reconnection fee).',
      sourceType: 'reconnection',
      linkedModule: 'payments',
      linkedRecordId: 'rec-1',
      linkedReference: 'ACCT-1004',
      consumerId: 'con-4',
      consumerName: 'Dante R. Magpantay',
      assignedRole: 'Teller',
      assignedEmployeeId: 'emp-3',
      assignedEmployeeName: 'Clarisse Reyes',
      status: 'Pending',
      priority: 'High',
      dueDate: '2026-11-29',
      autoGenerated: true,
      comments: [],
      createdAt: '2026-11-25T10:00:00.000Z',
      updatedAt: '2026-11-25T10:00:00.000Z',
    },
    {
      id: 'task-3',
      taskCode: 'TSK-103',
      title: 'Collect Installation Fee & Assign Meter for Arnel Dizon',
      description:
        'New connection INS-2026-001 approved for Purok 4. Installation fee ₱1,500.00 + ₱250.00 clamp charge pending settlement before Nov 29 schedule.',
      sourceType: 'installation',
      linkedModule: 'installations',
      linkedRecordId: 'inst-1',
      linkedReference: 'INS-2026-001',
      consumerId: 'con-6',
      consumerName: 'Arnel Dizon',
      assignedRole: 'Office Clerk',
      assignedEmployeeId: 'emp-4',
      assignedEmployeeName: 'Grace Lim',
      status: 'In Progress',
      priority: 'Normal',
      dueDate: '2026-11-29',
      autoGenerated: true,
      comments: [],
      createdAt: '2026-11-20T09:30:00.000Z',
      updatedAt: '2026-11-20T09:30:00.000Z',
    },
    {
      id: 'task-4',
      taskCode: 'TSK-104',
      title: 'Investigate Low Water Pressure Complaint — Purok 1',
      description:
        'Complaint CMP-2026-002 from Elena M. Santos reporting morning pressure drop along Mabini St.',
      sourceType: 'complaint',
      linkedModule: 'complaints',
      linkedRecordId: 'cmp-2',
      linkedReference: 'CMP-2026-002',
      consumerId: 'con-1',
      consumerName: 'Elena M. Santos',
      assignedRole: 'Reader',
      assignedEmployeeId: 'emp-2',
      assignedEmployeeName: 'Marco Mendoza',
      status: 'In Progress',
      priority: 'Normal',
      dueDate: '2026-11-30',
      autoGenerated: true,
      comments: [],
      createdAt: '2026-11-24T08:15:00.000Z',
      updatedAt: '2026-11-24T08:15:00.000Z',
    },
  ];

  const notifications: NotificationItem[] = [
    {
      id: 'notif-1',
      title: 'Abnormal Consumption Alert',
      message: 'ACCT-1002 (Roberto D. Villanueva) logged 40 m³ vs 13 m³ 3-month average. Adjustment awaiting approval.',
      category: 'abnormal',
      targetModule: 'bills',
      targetRoles: ['Admin', 'Manager', 'Reader'],
      readByUserIds: [],
      createdAt: '2026-11-04T11:30:00.000Z',
    },
    {
      id: 'notif-2',
      title: 'Reconnection Settlement Pending',
      message: 'ACCT-1004 (Dante R. Magpantay) has ₱625.00 reconnection balance awaiting Teller settlement.',
      category: 'disconnection',
      targetModule: 'installations',
      targetRoles: ['Admin', 'Manager', 'Teller', 'Office Clerk'],
      readByUserIds: [],
      createdAt: '2026-11-25T10:00:00.000Z',
    },
    {
      id: 'notif-3',
      title: 'Staggered Payment Reminder',
      message: 'ACCT-1005 (Lourdes Castillo) has ₱150.00 remaining balance on WB-2026-0008.',
      category: 'overdue',
      targetModule: 'payments',
      targetRoles: ['Admin', 'Manager', 'Teller', 'Bookkeeper'],
      readByUserIds: [],
      createdAt: '2026-11-12T10:10:00.000Z',
    },
  ];

  const auditLogs: AuditLogRecord[] = [
    {
      id: 'aud-1',
      userId: 'system-seed',
      userName: 'System Initializer',
      userRole: 'Admin',
      action: 'Seeded Representative Sample Dataset',
      module: 'Settings',
      affectedRecord: 'WBCS Sample Records (Section 8)',
      newValue: '6 consumers, 8 bills, 3 payments, 4 automated tasks',
      timestamp: '2026-11-27T08:00:00.000Z',
    },
  ];

  return {
    employees,
    employeeRoles,
    consumers,
    waterRates,
    meterReadings,
    bills,
    billAdjustments,
    payments,
    installations,
    inventoryItems: [],
    disconnections,
    reconnections,
    penalties,
    ledgerEntries,
    complaints,
    accountingEntries,
    notifications,
    auditLogs,
    settings,
    tasks,
    counters: {
      billSeq: 9,
      receiptSeq: 4,
      installSeq: 2,
      complaintSeq: 3,
      taskSeq: 105,
      accountSeq: 7,
      employeeSeq: 6,
      inventorySeq: 1,
    },
  };
}

class StoreManager {
  public db: WbcsDatabase;

  constructor() {
    this.db = this.loadOrInit();
  }

  private normalizeLoadedDb(parsed: WbcsDatabase): { db: WbcsDatabase; mutated: boolean } {
    let mutated = false;
    if (!Array.isArray(parsed.employeeRoles)) {
      parsed.employeeRoles = defaultEmployeeRoles();
      mutated = true;
    }
    if (!Array.isArray(parsed.employees)) {
      parsed.employees = [];
      mutated = true;
    }
    if (!Array.isArray(parsed.inventoryItems)) {
      parsed.inventoryItems = [];
      mutated = true;
    }
    if (parsed.counters && typeof parsed.counters.employeeSeq !== 'number') {
      parsed.counters.employeeSeq = parsed.employees.length + 1;
      mutated = true;
    }
    if (parsed.counters && typeof parsed.counters.inventorySeq !== 'number') {
      parsed.counters.inventorySeq = parsed.inventoryItems.length + 1;
      mutated = true;
    }
    for (const requiredType of ['Residential', 'Commercial', 'Industrial', 'Government', 'Institutional']) {
      if (!parsed.settings.consumerTypes.includes(requiredType)) {
        parsed.settings.consumerTypes.push(requiredType);
        mutated = true;
      }
    }
    return { db: parsed, mutated };
  }

  private loadOrInit(): WbcsDatabase {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (fs.existsSync(STORE_PATH)) {
      try {
        const raw = fs.readFileSync(STORE_PATH, 'utf8');
        const parsed = JSON.parse(raw) as WbcsDatabase;
        if (parsed && Array.isArray(parsed.users) && parsed.settings) {
          const { db, mutated } = this.normalizeLoadedDb(parsed);
          if (mutated) this.save(db);
          return db;
        }
      } catch {
        // Fallback to fresh store if file is unreadable
      }
    }

    const empty = createEmptyOperationalData();
    const fresh: WbcsDatabase = {
      users: [],
      ...empty,
      adminClaimed: false,
    };
    this.save(fresh);
    return fresh;
  }

  async initStorage(): Promise<void> {
    const mysqlDb = await initMysqlPersistence(this.db);
    if (mysqlDb && Array.isArray(mysqlDb.users) && mysqlDb.settings) {
      const { db } = this.normalizeLoadedDb(mysqlDb);
      this.db = db;
    }
  }

  private writeJsonFile(target: WbcsDatabase): void {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tmpPath = `${STORE_PATH}.${crypto.randomUUID()}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(target, null, 2), 'utf8');
    fs.renameSync(tmpPath, STORE_PATH);
  }

  save(target: WbcsDatabase = this.db): void {
    this.writeJsonFile(target);
    enqueueMysqlSync(target);
  }

  isSystemBootstrapped(): boolean {
    const hasEnvPasscode = Boolean(process.env.WBCS_ADMIN_PASSCODE?.trim());
    return hasEnvPasscode || (this.db.adminClaimed && this.db.users.some((u) => u.role === 'Admin'));
  }

  ensureEnvAdminUser(): ServerUserRecord | null {
    const envPasscode = process.env.WBCS_ADMIN_PASSCODE?.trim();
    if (!envPasscode) return null;

    let admin = this.db.users.find((u) => u.isProtectedAdmin);
    if (!admin) {
      const { salt, hash } = hashPassword(envPasscode);
      admin = {
        id: 'usr-admin-1',
        username: 'admin',
        fullName: 'System Administrator',
        email: 'admin@aqualedger.local',
        role: 'Admin',
        isProtectedAdmin: true,
        isActive: true,
        assignedZones: ['All Zones'],
        extraPermissions: [],
        createdAt: new Date().toISOString(),
        passwordHash: hash,
        passwordSalt: salt,
      };
      this.db.users.unshift(admin);
      this.db.adminClaimed = true;
      this.save();
    }
    return admin;
  }

  bootstrapWorkspace(params: {
    adminUsername: string;
    adminFullName: string;
    adminEmail: string;
    adminPassword: string;
    provisionTeamRoles: boolean;
    teamPassword?: string;
    loadSampleData: boolean;
  }): UserRecord {
    const adminCreds = hashPassword(params.adminPassword);
    const adminUser: ServerUserRecord = {
      id: 'usr-admin-1',
      username: params.adminUsername.trim().toLowerCase(),
      fullName: params.adminFullName.trim(),
      email: params.adminEmail.trim(),
      role: 'Admin',
      isProtectedAdmin: true,
      isActive: true,
      assignedZones: ['All Zones'],
      extraPermissions: [],
      createdAt: new Date().toISOString(),
      passwordHash: adminCreds.hash,
      passwordSalt: adminCreds.salt,
    };

    const users: ServerUserRecord[] = [adminUser];

    if (params.provisionTeamRoles) {
      const staffSecret = params.teamPassword?.trim() || params.adminPassword;
      const teamTemplates: Array<{
        id: string;
        username: string;
        fullName: string;
        email: string;
        role: ServerUserRecord['role'];
        zones: string[];
      }> = [
        {
          id: 'usr-manager-1',
          username: 'manager',
          fullName: 'Diana Cruz (Operations Manager)',
          email: 'manager@aqualedger.local',
          role: 'Manager',
          zones: ['All Zones'],
        },
        {
          id: 'usr-teller-1',
          username: 'teller',
          fullName: 'Clarisse Reyes (Collection Teller)',
          email: 'teller@aqualedger.local',
          role: 'Teller',
          zones: ['Main Counter'],
        },
        {
          id: 'usr-bookkeeper-1',
          username: 'bookkeeper',
          fullName: 'Rafael Navarro (Bookkeeper)',
          email: 'bookkeeper@aqualedger.local',
          role: 'Bookkeeper',
          zones: ['Finance'],
        },
        {
          id: 'usr-reader-1',
          username: 'reader',
          fullName: 'Marco Mendoza (Meter Reader)',
          email: 'reader@aqualedger.local',
          role: 'Reader',
          zones: ['Purok 1', 'Purok 2', 'Purok 3', 'Purok 4'],
        },
        {
          id: 'usr-clerk-1',
          username: 'clerk',
          fullName: 'Grace Lim (Office Clerk)',
          email: 'clerk@aqualedger.local',
          role: 'Office Clerk',
          zones: ['Front Desk'],
        },
      ];

      for (const tpl of teamTemplates) {
        const creds = hashPassword(staffSecret);
        users.push({
          id: tpl.id,
          username: tpl.username,
          fullName: tpl.fullName,
          email: tpl.email,
          role: tpl.role,
          isProtectedAdmin: false,
          isActive: true,
          assignedZones: tpl.zones,
          extraPermissions: [],
          createdAt: new Date().toISOString(),
          passwordHash: creds.hash,
          passwordSalt: creds.salt,
        });
      }
    }

    if (!params.loadSampleData) {
      const empty = createEmptyOperationalData();
      this.db = {
        users,
        ...empty,
        adminClaimed: true,
      };
    } else {
      const seed = createSampleSeedData();
      this.db = {
        users,
        ...seed,
        adminClaimed: true,
      };
    }

    this.addAudit({
      userId: adminUser.id,
      userName: adminUser.fullName,
      userRole: 'Admin',
      action: 'Initialized WBCS Workspace',
      module: 'Authentication',
      affectedRecord: adminUser.username,
      newValue: params.provisionTeamRoles ? 'Admin + 5 Team Roles provisioned' : 'Admin account provisioned',
    });

    this.save();
    return this.sanitizeUser(adminUser);
  }

  resetOperationalData(): void {
    const empty = createEmptyOperationalData();
    this.db = {
      users: this.db.users,
      ...empty,
      adminClaimed: this.db.adminClaimed,
    };
    this.save();
  }

  async resetDatabaseAndSync(options?: { keepOnlyAdminUsers?: boolean }): Promise<{
    jsonCleared: boolean;
    mysqlEnabled: boolean;
    mysqlSynced: boolean;
    mysqlError?: string;
    preservedUsersCount: number;
    deletedUsersCount: number;
    revokedSessionsCount: number;
  }> {
    const keepOnlyAdminUsers = options?.keepOnlyAdminUsers !== false;
    const previousUsers = this.db.users;
    const preservedUsers = keepOnlyAdminUsers
      ? previousUsers.filter((u) => u.role === 'Admin' || u.isProtectedAdmin)
      : previousUsers;
    const deletedUsersCount = previousUsers.length - preservedUsers.length;
    const revokedSessionsCount = keepOnlyAdminUsers ? revokeNonAdminSessions() : 0;

    const empty = createEmptyOperationalData();
    this.db = {
      users: preservedUsers,
      ...empty,
      adminClaimed: preservedUsers.some((u) => u.role === 'Admin' || u.isProtectedAdmin) || this.db.adminClaimed,
    };

    this.writeJsonFile(this.db);
    const mysqlResult = await syncMysqlNow(this.db);

    return {
      jsonCleared: true,
      mysqlEnabled: mysqlResult.enabled,
      mysqlSynced: mysqlResult.synced,
      mysqlError: mysqlResult.error,
      preservedUsersCount: preservedUsers.length,
      deletedUsersCount,
      revokedSessionsCount,
    };
  }

  sanitizeUser(user: ServerUserRecord): UserRecord {
    const { passwordHash: _h, passwordSalt: _s, ...publicUser } = user;
    return publicUser;
  }

  addAudit(entry: Omit<AuditLogRecord, 'id' | 'timestamp'>): AuditLogRecord {
    const record: AuditLogRecord = {
      id: `aud-${crypto.randomUUID().slice(0, 8)}`,
      ...entry,
      timestamp: new Date().toISOString(),
    };
    this.db.auditLogs.unshift(record);
    return record;
  }

  addNotification(entry: Omit<NotificationItem, 'id' | 'createdAt' | 'readByUserIds'>): NotificationItem {
    const item: NotificationItem = {
      id: `notif-${crypto.randomUUID().slice(0, 8)}`,
      ...entry,
      readByUserIds: [],
      createdAt: new Date().toISOString(),
    };
    this.db.notifications.unshift(item);
    return item;
  }

  nextBillNumber(): string {
    const seq = String(this.db.counters.billSeq++).padStart(4, '0');
    return `${this.db.settings.billPrefix}-${seq}`;
  }

  nextReceiptNumber(): string {
    const seq = String(this.db.counters.receiptSeq++).padStart(5, '0');
    return `${this.db.settings.receiptPrefix}-${seq}`;
  }

  nextInstallRef(): string {
    const seq = String(this.db.counters.installSeq++).padStart(3, '0');
    return `INS-2026-${seq}`;
  }

  nextComplaintRef(): string {
    const seq = String(this.db.counters.complaintSeq++).padStart(3, '0');
    return `CMP-2026-${seq}`;
  }

  nextTaskCode(): string {
    const seq = String(this.db.counters.taskSeq++);
    return `TSK-${seq}`;
  }

  nextAccountNumber(zoneName = 'Zone 011', consumerType = 'Residential'): string {
    const seq = this.db.counters.accountSeq++;
    return formatAccountNumber(zoneName, consumerType, seq);
  }

  peekNextAccountRef(): string {
    return String(this.db.counters.accountSeq).padStart(5, '0');
  }

  nextEmployeeCode(): string {
    const seq = String(this.db.counters.employeeSeq++).padStart(3, '0');
    return `EMP-${seq}`;
  }

  nextInventoryCode(): string {
    const seq = String(this.db.counters.inventorySeq++).padStart(3, '0');
    return `INV-${seq}`;
  }

  getConsumerRunningBalance(consumerId: string): number {
    const entries = this.db.ledgerEntries.filter((l) => l.consumerId === consumerId);
    if (entries.length === 0) return 0;
    return entries[entries.length - 1].runningBalanceCents;
  }

  recalculateConsumerLedger(consumerId: string): void {
    let running = 0;
    for (const entry of this.db.ledgerEntries) {
      if (entry.consumerId === consumerId) {
        running = running + entry.debitCents - entry.creditCents;
        entry.runningBalanceCents = running;
      }
    }
  }

  appendLedgerEntry(params: {
    consumerId: string;
    date: string;
    type: ConsumerLedgerEntry['type'];
    description: string;
    sourceReference: string;
    debitCents: number;
    creditCents: number;
  }): ConsumerLedgerEntry {
    const prev = this.getConsumerRunningBalance(params.consumerId);
    const nextBalance = prev + params.debitCents - params.creditCents;
    const entry: ConsumerLedgerEntry = {
      id: `led-${crypto.randomUUID().slice(0, 8)}`,
      consumerId: params.consumerId,
      date: params.date,
      type: params.type,
      description: params.description,
      sourceReference: params.sourceReference,
      debitCents: params.debitCents,
      creditCents: params.creditCents,
      runningBalanceCents: nextBalance,
    };
    this.db.ledgerEntries.push(entry);
    return entry;
  }
}

export const store = new StoreManager();
