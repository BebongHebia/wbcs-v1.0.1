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
import {
  countDatabaseRecords,
  enqueueMysqlSync,
  ensureMysqlConnected,
  initMysqlPersistence,
  readDatabaseFromMysql,
  refreshStatePayloadInMysql,
  syncMysqlNow,
  type DatabaseModuleCounts,
} from './mysql-store.ts';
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
    autoSyncMysqlToJson: true,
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
    if (typeof parsed.settings.autoSyncMysqlToJson !== 'boolean') {
      parsed.settings.autoSyncMysqlToJson = true;
      mutated = true;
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
      this.writeJsonFile(this.db);
    }
  }

  async syncMysqlToJson(): Promise<{
    enabled: boolean;
    synced: boolean;
    error?: string;
    syncedAt: string;
    counts: DatabaseModuleCounts;
  }> {
    const syncedAt = new Date().toISOString();
    const connected = await ensureMysqlConnected(this.db);
    if (!connected) {
      return {
        enabled: false,
        synced: false,
        error: 'MySQL database is not connected. Verify MYSQL_HOST, MYSQL_PORT, MYSQL_USER, MYSQL_PASSWORD, and MYSQL_DATABASE in .env.',
        syncedAt,
        counts: countDatabaseRecords(this.db),
      };
    }

    try {
      const result = await readDatabaseFromMysql(this.db);
      if (!result) {
        return {
          enabled: false,
          synced: false,
          error: 'Unable to read records from MySQL.',
          syncedAt,
          counts: countDatabaseRecords(this.db),
        };
      }

      const { db } = this.normalizeLoadedDb(result.db);
      this.db = db;
      this.writeJsonFile(this.db);

      if (result.relationalModifiedState) {
        await refreshStatePayloadInMysql(this.db);
      }

      return {
        enabled: true,
        synced: true,
        syncedAt: new Date().toISOString(),
        counts: countDatabaseRecords(this.db),
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        enabled: true,
        synced: false,
        error: message,
        syncedAt,
        counts: countDatabaseRecords(this.db),
      };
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

    const empty = createEmptyOperationalData();
    this.db = {
      users,
      ...empty,
      adminClaimed: true,
    };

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
