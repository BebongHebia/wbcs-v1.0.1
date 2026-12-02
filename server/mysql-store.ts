import mysql, { type Pool, type PoolConnection, type RowDataPacket } from 'mysql2/promise';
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
  UserRole,
  WaterRateConfig,
} from '../src/shared/types.ts';
import type { WbcsDatabase } from './store.ts';

export interface MysqlConfig {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
}

export function getMysqlConfigFromEnv(): MysqlConfig | null {
  const host = process.env.MYSQL_HOST?.trim();
  if (!host) return null;

  const portRaw = Number(process.env.MYSQL_PORT || '3306');
  const port = Number.isFinite(portRaw) && portRaw > 0 ? portRaw : 3306;
  const user = process.env.MYSQL_USER?.trim() || 'root';
  const password = process.env.MYSQL_PASSWORD ?? '';
  const databaseRaw = process.env.MYSQL_DATABASE?.trim() || 'wbcs';

  if (!/^[a-zA-Z0-9_]+$/.test(databaseRaw)) {
    throw new Error('MYSQL_DATABASE must contain only letters, numbers, and underscores.');
  }

  return {
    host,
    port,
    user,
    password,
    database: databaseRaw,
  };
}

export interface DatabaseModuleCounts {
  users: number;
  employees: number;
  consumers: number;
  readings: number;
  bills: number;
  payments: number;
  installations: number;
  inventoryItems: number;
  complaints: number;
  tasks: number;
}

export function countDatabaseRecords(db: WbcsDatabase): DatabaseModuleCounts {
  return {
    users: db.users.length,
    employees: db.employees.length,
    consumers: db.consumers.length,
    readings: db.meterReadings.length,
    bills: db.bills.length,
    payments: db.payments.length,
    installations: db.installations.length,
    inventoryItems: (db.inventoryItems || []).length,
    complaints: db.complaints.length,
    tasks: db.tasks.length,
  };
}

let pool: Pool | null = null;
let activeMysqlConfig: MysqlConfig | null = null;
let writeQueue: Promise<void> = Promise.resolve();
let isWritingToMysql = false;
let lastSyncAt: string | null = null;
let lastSyncDirection: 'mysql-to-json' | 'json-to-mysql' | null = null;
let lastSyncError: string | null = null;
let lastMysqlUpdatedAtMs: number | null = null;

const SCHEMA_STATEMENTS: string[] = [
  `CREATE TABLE IF NOT EXISTS wbcs_state (
    id VARCHAR(64) PRIMARY KEY,
    payload LONGTEXT NOT NULL,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS wbcs_system_settings (
    id VARCHAR(32) PRIMARY KEY,
    provider_name VARCHAR(255) NOT NULL,
    provider_address VARCHAR(255) NOT NULL,
    bill_prefix VARCHAR(32) NOT NULL,
    receipt_prefix VARCHAR(32) NOT NULL,
    minimum_installment_cents INT NOT NULL,
    reconnection_fee_cents INT NOT NULL,
    standard_installation_fee_cents INT NOT NULL,
    penalty_percentage DECIMAL(6,2) NOT NULL,
    billing_cycle VARCHAR(32) NOT NULL,
    payload LONGTEXT NOT NULL,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS wbcs_users (
    id VARCHAR(64) PRIMARY KEY,
    username VARCHAR(80) NOT NULL,
    full_name VARCHAR(160) NOT NULL,
    email VARCHAR(160) NOT NULL,
    role VARCHAR(40) NOT NULL,
    is_protected_admin TINYINT(1) NOT NULL DEFAULT 0,
    is_active TINYINT(1) NOT NULL DEFAULT 1,
    created_at VARCHAR(40) NOT NULL,
    last_login_at VARCHAR(40) NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS wbcs_employee_roles (
    id VARCHAR(64) PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    description TEXT NOT NULL,
    created_at VARCHAR(40) NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS wbcs_employees (
    id VARCHAR(64) PRIMARY KEY,
    employee_code VARCHAR(40) NOT NULL,
    first_name VARCHAR(80) NOT NULL,
    middle_name VARCHAR(80) NULL,
    last_name VARCHAR(80) NOT NULL,
    contact_number VARCHAR(40) NOT NULL,
    email VARCHAR(160) NOT NULL,
    address TEXT NOT NULL,
    role_id VARCHAR(64) NOT NULL,
    role_name VARCHAR(100) NOT NULL,
    status VARCHAR(20) NOT NULL,
    hire_date VARCHAR(20) NOT NULL,
    created_at VARCHAR(40) NOT NULL,
    updated_at VARCHAR(40) NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS wbcs_consumers (
    id VARCHAR(64) PRIMARY KEY,
    account_number VARCHAR(64) NOT NULL,
    first_name VARCHAR(80) NOT NULL,
    middle_name VARCHAR(80) NULL,
    last_name VARCHAR(80) NOT NULL,
    contact_number VARCHAR(40) NOT NULL,
    address TEXT NOT NULL,
    purok_zone VARCHAR(80) NOT NULL,
    consumer_type VARCHAR(80) NOT NULL,
    meter_number VARCHAR(64) NOT NULL,
    installation_date VARCHAR(20) NOT NULL,
    account_status VARCHAR(40) NOT NULL,
    date_registered VARCHAR(20) NOT NULL,
    credit_balance_cents INT NOT NULL DEFAULT 0,
    is_archived TINYINT(1) NOT NULL DEFAULT 0
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS wbcs_water_rates (
    id VARCHAR(64) PRIMARY KEY,
    consumer_type VARCHAR(80) NOT NULL,
    minimum_cubic_meters INT NOT NULL,
    minimum_charge_cents INT NOT NULL,
    excess_rate_per_cubic_cents INT NOT NULL,
    effective_date VARCHAR(20) NOT NULL,
    is_active TINYINT(1) NOT NULL DEFAULT 1,
    updated_by VARCHAR(120) NOT NULL,
    updated_at VARCHAR(40) NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS wbcs_meter_readings (
    id VARCHAR(64) PRIMARY KEY,
    consumer_id VARCHAR(64) NOT NULL,
    account_number VARCHAR(64) NOT NULL,
    meter_number VARCHAR(64) NOT NULL,
    billing_period VARCHAR(16) NOT NULL,
    previous_reading INT NOT NULL,
    present_reading INT NOT NULL,
    consumption INT NOT NULL,
    reading_date VARCHAR(20) NOT NULL,
    reader_id VARCHAR(64) NOT NULL,
    reader_name VARCHAR(120) NOT NULL,
    remarks TEXT NOT NULL,
    is_rollover_or_correction TINYINT(1) NOT NULL DEFAULT 0,
    is_abnormal TINYINT(1) NOT NULL DEFAULT 0,
    abnormal_reason TEXT NULL,
    created_at VARCHAR(40) NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS wbcs_bills (
    id VARCHAR(64) PRIMARY KEY,
    bill_number VARCHAR(64) NOT NULL,
    consumer_id VARCHAR(64) NOT NULL,
    account_number VARCHAR(64) NOT NULL,
    consumer_name VARCHAR(180) NOT NULL,
    consumer_type VARCHAR(80) NOT NULL,
    purok_zone VARCHAR(80) NULL,
    meter_number VARCHAR(64) NOT NULL,
    reading_id VARCHAR(64) NOT NULL,
    billing_period VARCHAR(16) NOT NULL,
    previous_reading INT NOT NULL,
    present_reading INT NOT NULL,
    consumption INT NOT NULL,
    minimum_charge_cents INT NOT NULL,
    excess_charge_cents INT NOT NULL,
    additional_charges_cents INT NOT NULL,
    penalty_cents INT NOT NULL,
    adjustment_delta_cents INT NOT NULL,
    total_amount_due_cents INT NOT NULL,
    amount_paid_cents INT NOT NULL,
    remaining_balance_cents INT NOT NULL,
    reading_date VARCHAR(20) NOT NULL,
    billing_date VARCHAR(20) NOT NULL,
    due_date VARCHAR(20) NOT NULL,
    status VARCHAR(32) NOT NULL,
    is_abnormal_flagged TINYINT(1) NOT NULL DEFAULT 0,
    created_by VARCHAR(120) NOT NULL,
    created_at VARCHAR(40) NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS wbcs_bill_adjustments (
    id VARCHAR(64) PRIMARY KEY,
    bill_id VARCHAR(64) NOT NULL,
    bill_number VARCHAR(64) NOT NULL,
    consumer_id VARCHAR(64) NOT NULL,
    consumer_name VARCHAR(180) NOT NULL,
    billing_period VARCHAR(16) NOT NULL,
    original_consumption INT NOT NULL,
    proposed_consumption INT NOT NULL,
    original_charge_cents INT NOT NULL,
    proposed_charge_cents INT NOT NULL,
    reason TEXT NOT NULL,
    notes TEXT NOT NULL,
    status VARCHAR(24) NOT NULL,
    requested_by_name VARCHAR(120) NOT NULL,
    requested_at VARCHAR(40) NOT NULL,
    reviewed_by_name VARCHAR(120) NULL,
    reviewed_at VARCHAR(40) NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS wbcs_payments (
    id VARCHAR(64) PRIMARY KEY,
    receipt_number VARCHAR(64) NOT NULL,
    consumer_id VARCHAR(64) NOT NULL,
    account_number VARCHAR(64) NOT NULL,
    consumer_name VARCHAR(180) NOT NULL,
    amount_cents INT NOT NULL,
    method VARCHAR(40) NOT NULL,
    provider_reference VARCHAR(120) NULL,
    provider_transaction_id VARCHAR(120) NULL,
    verified_via_provider TINYINT(1) NOT NULL DEFAULT 0,
    remaining_consumer_balance_cents INT NOT NULL,
    processed_by_name VARCHAR(120) NOT NULL,
    payment_date VARCHAR(40) NOT NULL,
    status VARCHAR(32) NOT NULL,
    void_reason TEXT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS wbcs_installations (
    id VARCHAR(64) PRIMARY KEY,
    reference_number VARCHAR(64) NOT NULL,
    consumer_id VARCHAR(64) NULL,
    applicant_name VARCHAR(180) NOT NULL,
    contact_number VARCHAR(40) NOT NULL,
    installation_address TEXT NOT NULL,
    purok_zone VARCHAR(80) NOT NULL,
    consumer_type VARCHAR(80) NOT NULL,
    requested_date VARCHAR(20) NOT NULL,
    scheduled_date VARCHAR(20) NULL,
    completed_date VARCHAR(20) NULL,
    installation_fee_cents INT NOT NULL,
    additional_charges_cents INT NOT NULL,
    amount_paid_cents INT NOT NULL,
    status VARCHAR(32) NOT NULL,
    meter_number_assigned VARCHAR(64) NULL,
    notes TEXT NOT NULL,
    created_by_name VARCHAR(120) NOT NULL,
    created_at VARCHAR(40) NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS wbcs_inventory_items (
    id VARCHAR(64) PRIMARY KEY,
    item_code VARCHAR(40) NOT NULL,
    name VARCHAR(180) NOT NULL,
    category VARCHAR(80) NOT NULL,
    unit VARCHAR(40) NOT NULL,
    unit_price_cents INT NOT NULL,
    stock_qty INT NOT NULL,
    is_active TINYINT(1) NOT NULL DEFAULT 1,
    description TEXT NOT NULL,
    created_at VARCHAR(40) NOT NULL,
    updated_at VARCHAR(40) NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS wbcs_disconnections (
    id VARCHAR(64) PRIMARY KEY,
    consumer_id VARCHAR(64) NOT NULL,
    account_number VARCHAR(64) NOT NULL,
    consumer_name VARCHAR(180) NOT NULL,
    disconnection_date VARCHAR(20) NOT NULL,
    reason TEXT NOT NULL,
    overdue_amount_cents INT NOT NULL,
    responsible_personnel VARCHAR(120) NOT NULL,
    created_at VARCHAR(40) NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS wbcs_reconnections (
    id VARCHAR(64) PRIMARY KEY,
    consumer_id VARCHAR(64) NOT NULL,
    account_number VARCHAR(64) NOT NULL,
    consumer_name VARCHAR(180) NOT NULL,
    unpaid_bills_cents INT NOT NULL,
    penalties_cents INT NOT NULL,
    reconnection_fee_cents INT NOT NULL,
    other_charges_cents INT NOT NULL,
    total_payable_cents INT NOT NULL,
    amount_paid_cents INT NOT NULL,
    status VARCHAR(32) NOT NULL,
    reconnection_date VARCHAR(20) NULL,
    authorized_personnel VARCHAR(120) NULL,
    created_at VARCHAR(40) NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS wbcs_penalties (
    id VARCHAR(64) PRIMARY KEY,
    bill_id VARCHAR(64) NOT NULL,
    bill_number VARCHAR(64) NOT NULL,
    consumer_id VARCHAR(64) NOT NULL,
    consumer_name VARCHAR(180) NOT NULL,
    amount_cents INT NOT NULL,
    basis_amount_cents INT NOT NULL,
    percentage_applied DECIMAL(6,2) NOT NULL,
    applied_date VARCHAR(20) NOT NULL,
    applied_by_name VARCHAR(120) NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS wbcs_ledger_entries (
    id VARCHAR(64) PRIMARY KEY,
    consumer_id VARCHAR(64) NOT NULL,
    entry_date VARCHAR(20) NOT NULL,
    entry_type VARCHAR(40) NOT NULL,
    description TEXT NOT NULL,
    source_reference VARCHAR(80) NOT NULL,
    debit_cents INT NOT NULL,
    credit_cents INT NOT NULL,
    running_balance_cents INT NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS wbcs_complaints (
    id VARCHAR(64) PRIMARY KEY,
    reference_number VARCHAR(64) NOT NULL,
    consumer_id VARCHAR(64) NOT NULL,
    account_number VARCHAR(64) NOT NULL,
    consumer_name VARCHAR(180) NOT NULL,
    category VARCHAR(80) NOT NULL,
    description TEXT NOT NULL,
    date_filed VARCHAR(20) NOT NULL,
    assigned_personnel_id VARCHAR(64) NULL,
    assigned_personnel_name VARCHAR(120) NULL,
    status VARCHAR(32) NOT NULL,
    resolution TEXT NULL,
    date_resolved VARCHAR(20) NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS wbcs_accounting_entries (
    id VARCHAR(64) PRIMARY KEY,
    entry_date VARCHAR(20) NOT NULL,
    category VARCHAR(64) NOT NULL,
    reference_number VARCHAR(80) NOT NULL,
    consumer_name VARCHAR(180) NOT NULL,
    amount_cents INT NOT NULL,
    direction VARCHAR(16) NOT NULL,
    notes TEXT NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS wbcs_tasks (
    id VARCHAR(64) PRIMARY KEY,
    task_code VARCHAR(32) NOT NULL,
    title VARCHAR(255) NOT NULL,
    description TEXT NOT NULL,
    source_type VARCHAR(40) NOT NULL,
    linked_module VARCHAR(40) NOT NULL,
    linked_record_id VARCHAR(64) NULL,
    linked_reference VARCHAR(80) NULL,
    consumer_id VARCHAR(64) NULL,
    consumer_name VARCHAR(180) NULL,
    assigned_role VARCHAR(40) NOT NULL,
    assigned_employee_id VARCHAR(64) NULL,
    assigned_employee_name VARCHAR(160) NULL,
    status VARCHAR(32) NOT NULL,
    priority VARCHAR(24) NOT NULL,
    due_date VARCHAR(20) NOT NULL,
    auto_generated TINYINT(1) NOT NULL DEFAULT 0,
    created_at VARCHAR(40) NOT NULL,
    updated_at VARCHAR(40) NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS wbcs_notifications (
    id VARCHAR(64) PRIMARY KEY,
    title VARCHAR(200) NOT NULL,
    message TEXT NOT NULL,
    category VARCHAR(40) NOT NULL,
    target_module VARCHAR(40) NOT NULL,
    created_at VARCHAR(40) NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS wbcs_audit_logs (
    id VARCHAR(64) PRIMARY KEY,
    user_id VARCHAR(64) NOT NULL,
    user_name VARCHAR(160) NOT NULL,
    user_role VARCHAR(40) NOT NULL,
    action VARCHAR(200) NOT NULL,
    module VARCHAR(64) NOT NULL,
    affected_record VARCHAR(200) NOT NULL,
    transaction_reference VARCHAR(120) NULL,
    previous_value TEXT NULL,
    new_value TEXT NULL,
    timestamp VARCHAR(40) NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
];

async function replaceTableRows(
  conn: PoolConnection,
  table: string,
  columns: string[],
  rows: unknown[][]
): Promise<void> {
  await conn.query(`DELETE FROM \`${table}\``);
  if (rows.length === 0) return;

  const colList = columns.map((c) => `\`${c}\``).join(', ');
  const chunkSize = 200;
  for (let i = 0; i < rows.length; i += chunkSize) {
    const chunk = rows.slice(i, i + chunkSize);
    const placeholders = chunk
      .map(() => `(${columns.map(() => '?').join(', ')})`)
      .join(', ');
    const flatValues = chunk.flat();
    await conn.query(`INSERT INTO \`${table}\` (${colList}) VALUES ${placeholders}`, flatValues);
  }
}

async function writeDatabaseToMysql(db: WbcsDatabase): Promise<void> {
  if (!pool) return;
  isWritingToMysql = true;
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    await conn.query(
      `INSERT INTO wbcs_state (id, payload) VALUES (?, ?) ON DUPLICATE KEY UPDATE payload = VALUES(payload)`,
      ['primary', JSON.stringify(db)]
    );

    await replaceTableRows(
      conn,
      'wbcs_system_settings',
      [
        'id',
        'provider_name',
        'provider_address',
        'bill_prefix',
        'receipt_prefix',
        'minimum_installment_cents',
        'reconnection_fee_cents',
        'standard_installation_fee_cents',
        'penalty_percentage',
        'billing_cycle',
        'payload',
      ],
      [
        [
          'default',
          db.settings.providerName,
          db.settings.providerAddress,
          db.settings.billPrefix,
          db.settings.receiptPrefix,
          db.settings.minimumInstallmentCents,
          db.settings.reconnectionFeeCents,
          db.settings.standardInstallationFeeCents,
          db.settings.penaltyPercentage,
          db.settings.billingCycle,
          JSON.stringify(db.settings),
        ],
      ]
    );

    await replaceTableRows(
      conn,
      'wbcs_users',
      ['id', 'username', 'full_name', 'email', 'role', 'is_protected_admin', 'is_active', 'created_at', 'last_login_at'],
      db.users.map((u) => [
        u.id,
        u.username,
        u.fullName,
        u.email,
        u.role,
        u.isProtectedAdmin ? 1 : 0,
        u.isActive ? 1 : 0,
        u.createdAt,
        u.lastLoginAt ?? null,
      ])
    );

    await replaceTableRows(
      conn,
      'wbcs_employee_roles',
      ['id', 'name', 'description', 'created_at'],
      db.employeeRoles.map((r) => [r.id, r.name, r.description, r.createdAt])
    );

    await replaceTableRows(
      conn,
      'wbcs_employees',
      [
        'id',
        'employee_code',
        'first_name',
        'middle_name',
        'last_name',
        'contact_number',
        'email',
        'address',
        'role_id',
        'role_name',
        'status',
        'hire_date',
        'created_at',
        'updated_at',
      ],
      db.employees.map((e) => [
        e.id,
        e.employeeCode,
        e.firstName,
        e.middleName ?? null,
        e.lastName,
        e.contactNumber,
        e.email,
        e.address,
        e.roleId,
        e.roleName,
        e.status,
        e.hireDate,
        e.createdAt,
        e.updatedAt,
      ])
    );

    await replaceTableRows(
      conn,
      'wbcs_consumers',
      [
        'id',
        'account_number',
        'first_name',
        'middle_name',
        'last_name',
        'contact_number',
        'address',
        'purok_zone',
        'consumer_type',
        'meter_number',
        'installation_date',
        'account_status',
        'date_registered',
        'credit_balance_cents',
        'is_archived',
      ],
      db.consumers.map((c) => [
        c.id,
        c.accountNumber,
        c.firstName,
        c.middleName ?? null,
        c.lastName,
        c.contactNumber,
        c.address,
        c.purokZone,
        c.consumerType,
        c.meterNumber,
        c.installationDate,
        c.accountStatus,
        c.dateRegistered,
        c.creditBalanceCents,
        c.isArchived ? 1 : 0,
      ])
    );

    await replaceTableRows(
      conn,
      'wbcs_water_rates',
      [
        'id',
        'consumer_type',
        'minimum_cubic_meters',
        'minimum_charge_cents',
        'excess_rate_per_cubic_cents',
        'effective_date',
        'is_active',
        'updated_by',
        'updated_at',
      ],
      db.waterRates.map((r) => [
        r.id,
        r.consumerType,
        r.minimumCubicMeters,
        r.minimumChargeCents,
        r.excessRatePerCubicCents,
        r.effectiveDate,
        r.isActive ? 1 : 0,
        r.updatedBy,
        r.updatedAt,
      ])
    );

    await replaceTableRows(
      conn,
      'wbcs_meter_readings',
      [
        'id',
        'consumer_id',
        'account_number',
        'meter_number',
        'billing_period',
        'previous_reading',
        'present_reading',
        'consumption',
        'reading_date',
        'reader_id',
        'reader_name',
        'remarks',
        'is_rollover_or_correction',
        'is_abnormal',
        'abnormal_reason',
        'created_at',
      ],
      db.meterReadings.map((m) => [
        m.id,
        m.consumerId,
        m.accountNumber,
        m.meterNumber,
        m.billingPeriod,
        m.previousReading,
        m.presentReading,
        m.consumption,
        m.readingDate,
        m.readerId,
        m.readerName,
        m.remarks,
        m.isRolloverOrCorrection ? 1 : 0,
        m.isAbnormal ? 1 : 0,
        m.abnormalReason ?? null,
        m.createdAt,
      ])
    );

    await replaceTableRows(
      conn,
      'wbcs_bills',
      [
        'id',
        'bill_number',
        'consumer_id',
        'account_number',
        'consumer_name',
        'consumer_type',
        'purok_zone',
        'meter_number',
        'reading_id',
        'billing_period',
        'previous_reading',
        'present_reading',
        'consumption',
        'minimum_charge_cents',
        'excess_charge_cents',
        'additional_charges_cents',
        'penalty_cents',
        'adjustment_delta_cents',
        'total_amount_due_cents',
        'amount_paid_cents',
        'remaining_balance_cents',
        'reading_date',
        'billing_date',
        'due_date',
        'status',
        'is_abnormal_flagged',
        'created_by',
        'created_at',
      ],
      db.bills.map((b) => [
        b.id,
        b.billNumber,
        b.consumerId,
        b.accountNumber,
        b.consumerName,
        b.consumerType,
        b.purokZone ?? null,
        b.meterNumber,
        b.readingId,
        b.billingPeriod,
        b.previousReading,
        b.presentReading,
        b.consumption,
        b.minimumChargeCents,
        b.excessChargeCents,
        b.additionalChargesCents,
        b.penaltyCents,
        b.adjustmentDeltaCents,
        b.totalAmountDueCents,
        b.amountPaidCents,
        b.remainingBalanceCents,
        b.readingDate,
        b.billingDate,
        b.dueDate,
        b.status,
        b.isAbnormalFlagged ? 1 : 0,
        b.createdBy,
        b.createdAt,
      ])
    );

    await replaceTableRows(
      conn,
      'wbcs_bill_adjustments',
      [
        'id',
        'bill_id',
        'bill_number',
        'consumer_id',
        'consumer_name',
        'billing_period',
        'original_consumption',
        'proposed_consumption',
        'original_charge_cents',
        'proposed_charge_cents',
        'reason',
        'notes',
        'status',
        'requested_by_name',
        'requested_at',
        'reviewed_by_name',
        'reviewed_at',
      ],
      db.billAdjustments.map((a) => [
        a.id,
        a.billId,
        a.billNumber,
        a.consumerId,
        a.consumerName,
        a.billingPeriod,
        a.originalConsumption,
        a.proposedConsumption,
        a.originalChargeCents,
        a.proposedChargeCents,
        a.reason,
        a.notes,
        a.status,
        a.requestedByName,
        a.requestedAt,
        a.reviewedByName ?? null,
        a.reviewedAt ?? null,
      ])
    );

    await replaceTableRows(
      conn,
      'wbcs_payments',
      [
        'id',
        'receipt_number',
        'consumer_id',
        'account_number',
        'consumer_name',
        'amount_cents',
        'method',
        'provider_reference',
        'provider_transaction_id',
        'verified_via_provider',
        'remaining_consumer_balance_cents',
        'processed_by_name',
        'payment_date',
        'status',
        'void_reason',
      ],
      db.payments.map((p) => [
        p.id,
        p.receiptNumber,
        p.consumerId,
        p.accountNumber,
        p.consumerName,
        p.amountCents,
        p.method,
        p.providerReference ?? null,
        p.providerTransactionId ?? null,
        p.verifiedViaProvider ? 1 : 0,
        p.remainingConsumerBalanceCents,
        p.processedByName,
        p.paymentDate,
        p.status,
        p.voidReason ?? null,
      ])
    );

    await replaceTableRows(
      conn,
      'wbcs_installations',
      [
        'id',
        'reference_number',
        'consumer_id',
        'applicant_name',
        'contact_number',
        'installation_address',
        'purok_zone',
        'consumer_type',
        'requested_date',
        'scheduled_date',
        'completed_date',
        'installation_fee_cents',
        'additional_charges_cents',
        'amount_paid_cents',
        'status',
        'meter_number_assigned',
        'notes',
        'created_by_name',
        'created_at',
      ],
      db.installations.map((i) => [
        i.id,
        i.referenceNumber,
        i.consumerId ?? null,
        i.applicantName,
        i.contactNumber,
        i.installationAddress,
        i.purokZone,
        i.consumerType,
        i.requestedDate,
        i.scheduledDate ?? null,
        i.completedDate ?? null,
        i.installationFeeCents,
        i.additionalChargesCents,
        i.amountPaidCents,
        i.status,
        i.meterNumberAssigned ?? null,
        i.notes,
        i.createdByName,
        i.createdAt,
      ])
    );

    await replaceTableRows(
      conn,
      'wbcs_inventory_items',
      [
        'id',
        'item_code',
        'name',
        'category',
        'unit',
        'unit_price_cents',
        'stock_qty',
        'is_active',
        'description',
        'created_at',
        'updated_at',
      ],
      (db.inventoryItems || []).map((item) => [
        item.id,
        item.itemCode,
        item.name,
        item.category,
        item.unit,
        item.unitPriceCents,
        item.stockQty,
        item.isActive ? 1 : 0,
        item.description,
        item.createdAt,
        item.updatedAt,
      ])
    );

    await replaceTableRows(
      conn,
      'wbcs_disconnections',
      ['id', 'consumer_id', 'account_number', 'consumer_name', 'disconnection_date', 'reason', 'overdue_amount_cents', 'responsible_personnel', 'created_at'],
      db.disconnections.map((d) => [
        d.id,
        d.consumerId,
        d.accountNumber,
        d.consumerName,
        d.disconnectionDate,
        d.reason,
        d.overdueAmountCents,
        d.responsiblePersonnel,
        d.createdAt,
      ])
    );

    await replaceTableRows(
      conn,
      'wbcs_reconnections',
      [
        'id',
        'consumer_id',
        'account_number',
        'consumer_name',
        'unpaid_bills_cents',
        'penalties_cents',
        'reconnection_fee_cents',
        'other_charges_cents',
        'total_payable_cents',
        'amount_paid_cents',
        'status',
        'reconnection_date',
        'authorized_personnel',
        'created_at',
      ],
      db.reconnections.map((r) => [
        r.id,
        r.consumerId,
        r.accountNumber,
        r.consumerName,
        r.unpaidBillsCents,
        r.penaltiesCents,
        r.reconnectionFeeCents,
        r.otherChargesCents,
        r.totalPayableCents,
        r.amountPaidCents,
        r.status,
        r.reconnectionDate ?? null,
        r.authorizedPersonnel ?? null,
        r.createdAt,
      ])
    );

    await replaceTableRows(
      conn,
      'wbcs_penalties',
      ['id', 'bill_id', 'bill_number', 'consumer_id', 'consumer_name', 'amount_cents', 'basis_amount_cents', 'percentage_applied', 'applied_date', 'applied_by_name'],
      db.penalties.map((p) => [
        p.id,
        p.billId,
        p.billNumber,
        p.consumerId,
        p.consumerName,
        p.amountCents,
        p.basisAmountCents,
        p.percentageApplied,
        p.appliedDate,
        p.appliedByName,
      ])
    );

    await replaceTableRows(
      conn,
      'wbcs_ledger_entries',
      ['id', 'consumer_id', 'entry_date', 'entry_type', 'description', 'source_reference', 'debit_cents', 'credit_cents', 'running_balance_cents'],
      db.ledgerEntries.map((l) => [
        l.id,
        l.consumerId,
        l.date,
        l.type,
        l.description,
        l.sourceReference,
        l.debitCents,
        l.creditCents,
        l.runningBalanceCents,
      ])
    );

    await replaceTableRows(
      conn,
      'wbcs_complaints',
      [
        'id',
        'reference_number',
        'consumer_id',
        'account_number',
        'consumer_name',
        'category',
        'description',
        'date_filed',
        'assigned_personnel_id',
        'assigned_personnel_name',
        'status',
        'resolution',
        'date_resolved',
      ],
      db.complaints.map((c) => [
        c.id,
        c.referenceNumber,
        c.consumerId,
        c.accountNumber,
        c.consumerName,
        c.category,
        c.description,
        c.dateFiled,
        c.assignedPersonnelId ?? null,
        c.assignedPersonnelName ?? null,
        c.status,
        c.resolution ?? null,
        c.dateResolved ?? null,
      ])
    );

    await replaceTableRows(
      conn,
      'wbcs_accounting_entries',
      ['id', 'entry_date', 'category', 'reference_number', 'consumer_name', 'amount_cents', 'direction', 'notes'],
      db.accountingEntries.map((a) => [
        a.id,
        a.date,
        a.category,
        a.referenceNumber,
        a.consumerName,
        a.amountCents,
        a.direction,
        a.notes,
      ])
    );

    await replaceTableRows(
      conn,
      'wbcs_tasks',
      [
        'id',
        'task_code',
        'title',
        'description',
        'source_type',
        'linked_module',
        'linked_record_id',
        'linked_reference',
        'consumer_id',
        'consumer_name',
        'assigned_role',
        'assigned_employee_id',
        'assigned_employee_name',
        'status',
        'priority',
        'due_date',
        'auto_generated',
        'created_at',
        'updated_at',
      ],
      db.tasks.map((t) => [
        t.id,
        t.taskCode,
        t.title,
        t.description,
        t.sourceType,
        t.linkedModule,
        t.linkedRecordId ?? null,
        t.linkedReference ?? null,
        t.consumerId ?? null,
        t.consumerName ?? null,
        t.assignedRole,
        t.assignedEmployeeId ?? null,
        t.assignedEmployeeName ?? null,
        t.status,
        t.priority,
        t.dueDate,
        t.autoGenerated ? 1 : 0,
        t.createdAt,
        t.updatedAt,
      ])
    );

    await replaceTableRows(
      conn,
      'wbcs_notifications',
      ['id', 'title', 'message', 'category', 'target_module', 'created_at'],
      db.notifications.map((n) => [n.id, n.title, n.message, n.category, n.targetModule, n.createdAt])
    );

    await replaceTableRows(
      conn,
      'wbcs_audit_logs',
      ['id', 'user_id', 'user_name', 'user_role', 'action', 'module', 'affected_record', 'transaction_reference', 'previous_value', 'new_value', 'timestamp'],
      db.auditLogs.map((a) => [
        a.id,
        a.userId,
        a.userName,
        a.userRole,
        a.action,
        a.module,
        a.affectedRecord,
        a.transactionReference ?? null,
        a.previousValue ?? null,
        a.newValue ?? null,
        a.timestamp,
      ])
    );

    await conn.commit();

    try {
      const [tsRows] = await conn.query<RowDataPacket[]>(
        `SELECT FLOOR(UNIX_TIMESTAMP(updated_at) * 1000) AS updated_ms FROM wbcs_state WHERE id = 'primary' LIMIT 1`
      );
      if (tsRows[0]?.updated_ms != null) {
        lastMysqlUpdatedAtMs = Number(tsRows[0].updated_ms);
      }
    } catch {
      // ignore timestamp check failure
    }
    lastSyncAt = new Date().toISOString();
    lastSyncDirection = 'json-to-mysql';
    lastSyncError = null;
  } catch (err) {
    await conn.rollback();
    lastSyncError = err instanceof Error ? err.message : String(err);
    throw err;
  } finally {
    isWritingToMysql = false;
    conn.release();
  }
}

function extractTrailingNumber(value: string | undefined): number {
  if (!value) return 0;
  const match = value.match(/(\d+)$/);
  return match ? Number(match[1]) || 0 : 0;
}

function computeNextCounters(db: WbcsDatabase, fallbackCounters: WbcsDatabase['counters']): WbcsDatabase['counters'] {
  const maxBill = Math.max(0, ...db.bills.map((b) => extractTrailingNumber(b.billNumber)));
  const maxReceipt = Math.max(0, ...db.payments.map((p) => extractTrailingNumber(p.receiptNumber)));
  const maxInstall = Math.max(0, ...db.installations.map((i) => extractTrailingNumber(i.referenceNumber)));
  const maxComplaint = Math.max(0, ...db.complaints.map((c) => extractTrailingNumber(c.referenceNumber)));
  const maxTask = Math.max(0, ...db.tasks.map((t) => extractTrailingNumber(t.taskCode)));
  const maxAccount = Math.max(0, ...db.consumers.map((c) => extractTrailingNumber(c.accountNumber)));
  const maxEmployee = Math.max(0, ...db.employees.map((e) => extractTrailingNumber(e.employeeCode)));
  const maxInventory = Math.max(0, ...(db.inventoryItems || []).map((i) => extractTrailingNumber(i.itemCode)));

  return {
    billSeq: Math.max(fallbackCounters.billSeq || 1, maxBill + 1),
    receiptSeq: Math.max(fallbackCounters.receiptSeq || 1, maxReceipt + 1),
    installSeq: Math.max(fallbackCounters.installSeq || 1, maxInstall + 1),
    complaintSeq: Math.max(fallbackCounters.complaintSeq || 1, maxComplaint + 1),
    taskSeq: Math.max(fallbackCounters.taskSeq || 1, maxTask + 1),
    accountSeq: Math.max(fallbackCounters.accountSeq || 1, maxAccount + 1),
    employeeSeq: Math.max(fallbackCounters.employeeSeq || 1, maxEmployee + 1),
    inventorySeq: Math.max(fallbackCounters.inventorySeq || 1, maxInventory + 1),
  };
}

function createBlankDbFromTemplate(template: WbcsDatabase): WbcsDatabase {
  return {
    users: [],
    employees: [],
    employeeRoles: template.employeeRoles,
    consumers: [],
    waterRates: template.waterRates,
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
    settings: { ...template.settings },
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
    adminClaimed: false,
  };
}

export async function readDatabaseFromMysql(fallbackDb: WbcsDatabase): Promise<{
  db: WbcsDatabase;
  relationalModifiedState: boolean;
  counts: DatabaseModuleCounts;
} | null> {
  if (!pool) return null;
  await writeQueue;

  const activePool = pool;
  if (!activePool) return null;

  const [stateRows] = await activePool.query<RowDataPacket[]>(
    `SELECT payload, FLOOR(UNIX_TIMESTAMP(updated_at) * 1000) AS updated_ms FROM wbcs_state WHERE id = 'primary' LIMIT 1`
  );

  let hasStatePayload = false;
  let stateDb: WbcsDatabase = createBlankDbFromTemplate(fallbackDb);
  if (stateRows.length > 0 && stateRows[0]?.payload) {
    try {
      const parsed = JSON.parse(String(stateRows[0].payload)) as WbcsDatabase;
      if (parsed && typeof parsed === 'object' && parsed.settings) {
        stateDb = parsed;
        hasStatePayload = true;
      }
    } catch {
      hasStatePayload = false;
    }
    if (stateRows[0]?.updated_ms != null) {
      lastMysqlUpdatedAtMs = Number(stateRows[0].updated_ms);
    }
  }

  const [
    [settingsRows],
    [userRows],
    [employeeRoleRows],
    [employeeRows],
    [consumerRows],
    [waterRateRows],
    [readingRows],
    [billRows],
    [adjustmentRows],
    [paymentRows],
    [installationRows],
    [inventoryRows],
    [disconnectionRows],
    [reconnectionRows],
    [penaltyRows],
    [ledgerRows],
    [complaintRows],
    [accountingRows],
    [taskRows],
    [notificationRows],
    [auditRows],
  ] = await Promise.all([
    activePool.query<RowDataPacket[]>(`SELECT * FROM wbcs_system_settings WHERE id = 'default' LIMIT 1`),
    activePool.query<RowDataPacket[]>(`SELECT * FROM wbcs_users`),
    activePool.query<RowDataPacket[]>(`SELECT * FROM wbcs_employee_roles`),
    activePool.query<RowDataPacket[]>(`SELECT * FROM wbcs_employees`),
    activePool.query<RowDataPacket[]>(`SELECT * FROM wbcs_consumers`),
    activePool.query<RowDataPacket[]>(`SELECT * FROM wbcs_water_rates`),
    activePool.query<RowDataPacket[]>(`SELECT * FROM wbcs_meter_readings`),
    activePool.query<RowDataPacket[]>(`SELECT * FROM wbcs_bills`),
    activePool.query<RowDataPacket[]>(`SELECT * FROM wbcs_bill_adjustments`),
    activePool.query<RowDataPacket[]>(`SELECT * FROM wbcs_payments`),
    activePool.query<RowDataPacket[]>(`SELECT * FROM wbcs_installations`),
    activePool.query<RowDataPacket[]>(`SELECT * FROM wbcs_inventory_items`),
    activePool.query<RowDataPacket[]>(`SELECT * FROM wbcs_disconnections`),
    activePool.query<RowDataPacket[]>(`SELECT * FROM wbcs_reconnections`),
    activePool.query<RowDataPacket[]>(`SELECT * FROM wbcs_penalties`),
    activePool.query<RowDataPacket[]>(`SELECT * FROM wbcs_ledger_entries`),
    activePool.query<RowDataPacket[]>(`SELECT * FROM wbcs_complaints`),
    activePool.query<RowDataPacket[]>(`SELECT * FROM wbcs_accounting_entries`),
    activePool.query<RowDataPacket[]>(`SELECT * FROM wbcs_tasks`),
    activePool.query<RowDataPacket[]>(`SELECT * FROM wbcs_notifications`),
    activePool.query<RowDataPacket[]>(`SELECT * FROM wbcs_audit_logs`),
  ]);

  let settings: SystemSettings = { ...stateDb.settings };
  if (settingsRows.length > 0) {
    const sr = settingsRows[0];
    if (sr.payload) {
      try {
        settings = { ...settings, ...(JSON.parse(String(sr.payload)) as SystemSettings) };
      } catch {
        // ignore invalid settings payload json
      }
    }
    settings = {
      ...settings,
      providerName: String(sr.provider_name ?? settings.providerName),
      providerAddress: String(sr.provider_address ?? settings.providerAddress),
      billPrefix: String(sr.bill_prefix ?? settings.billPrefix),
      receiptPrefix: String(sr.receipt_prefix ?? settings.receiptPrefix),
      minimumInstallmentCents: Number(sr.minimum_installment_cents ?? settings.minimumInstallmentCents),
      reconnectionFeeCents: Number(sr.reconnection_fee_cents ?? settings.reconnectionFeeCents),
      standardInstallationFeeCents: Number(sr.standard_installation_fee_cents ?? settings.standardInstallationFeeCents),
      penaltyPercentage: Number(sr.penalty_percentage ?? settings.penaltyPercentage),
      billingCycle: (sr.billing_cycle as SystemSettings['billingCycle']) || settings.billingCycle,
    };
  }

  const stateUserMap = new Map((stateDb.users || []).map((u) => [u.id, u]));
  const fallbackUserMap = new Map((fallbackDb.users || []).map((u) => [u.id, u]));
  const users: ServerUserRecord[] = userRows.map((r) => {
    const id = String(r.id);
    const existing = stateUserMap.get(id) || fallbackUserMap.get(id);
    return {
      id,
      username: String(r.username),
      fullName: String(r.full_name),
      email: String(r.email),
      role: String(r.role) as UserRole,
      isProtectedAdmin: Boolean(r.is_protected_admin),
      isActive: Boolean(r.is_active),
      assignedZones: existing?.assignedZones || ['All Zones'],
      extraPermissions: existing?.extraPermissions || [],
      createdAt: String(r.created_at),
      lastLoginAt: r.last_login_at ? String(r.last_login_at) : undefined,
      passwordHash: existing?.passwordHash || '',
      passwordSalt: existing?.passwordSalt || '',
    };
  });

  const employeeRoles: EmployeeRoleConfig[] =
    employeeRoleRows.length > 0 || hasStatePayload
      ? employeeRoleRows.map((r) => ({
          id: String(r.id),
          name: String(r.name),
          description: String(r.description),
          createdAt: String(r.created_at),
        }))
      : stateDb.employeeRoles;

  const stateEmployeeMap = new Map((stateDb.employees || []).map((e) => [e.id, e]));
  const employees: EmployeeRecord[] = employeeRows.map((r) => {
    const id = String(r.id);
    const existing = stateEmployeeMap.get(id);
    return {
      ...(existing || {}),
      id,
      employeeCode: String(r.employee_code),
      firstName: String(r.first_name),
      middleName: r.middle_name ? String(r.middle_name) : undefined,
      lastName: String(r.last_name),
      contactNumber: String(r.contact_number),
      email: String(r.email),
      address: String(r.address),
      roleId: String(r.role_id),
      roleName: String(r.role_name),
      status: String(r.status) as EmployeeRecord['status'],
      hireDate: String(r.hire_date),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  });

  const stateConsumerMap = new Map((stateDb.consumers || []).map((c) => [c.id, c]));
  const consumers: ConsumerRecord[] = consumerRows.map((r) => {
    const id = String(r.id);
    const existing = stateConsumerMap.get(id);
    return {
      ...(existing || {}),
      id,
      accountNumber: String(r.account_number),
      firstName: String(r.first_name),
      middleName: r.middle_name ? String(r.middle_name) : undefined,
      lastName: String(r.last_name),
      contactNumber: String(r.contact_number),
      address: String(r.address),
      purokZone: String(r.purok_zone),
      consumerType: String(r.consumer_type),
      meterNumber: String(r.meter_number),
      installationDate: String(r.installation_date),
      accountStatus: String(r.account_status) as ConsumerRecord['accountStatus'],
      dateRegistered: String(r.date_registered),
      creditBalanceCents: Number(r.credit_balance_cents || 0),
      isArchived: Boolean(r.is_archived),
    };
  });

  const waterRates: WaterRateConfig[] =
    waterRateRows.length > 0 || hasStatePayload
      ? waterRateRows.map((r) => ({
          id: String(r.id),
          consumerType: String(r.consumer_type),
          minimumCubicMeters: Number(r.minimum_cubic_meters),
          minimumChargeCents: Number(r.minimum_charge_cents),
          excessRatePerCubicCents: Number(r.excess_rate_per_cubic_cents),
          effectiveDate: String(r.effective_date),
          isActive: Boolean(r.is_active),
          updatedBy: String(r.updated_by),
          updatedAt: String(r.updated_at),
        }))
      : stateDb.waterRates;

  const meterReadings: MeterReadingRecord[] = readingRows.map((r) => ({
    id: String(r.id),
    consumerId: String(r.consumer_id),
    accountNumber: String(r.account_number),
    meterNumber: String(r.meter_number),
    billingPeriod: String(r.billing_period),
    previousReading: Number(r.previous_reading),
    presentReading: Number(r.present_reading),
    consumption: Number(r.consumption),
    readingDate: String(r.reading_date),
    readerId: String(r.reader_id),
    readerName: String(r.reader_name),
    remarks: String(r.remarks),
    isRolloverOrCorrection: Boolean(r.is_rollover_or_correction),
    isAbnormal: Boolean(r.is_abnormal),
    abnormalReason: r.abnormal_reason ? String(r.abnormal_reason) : undefined,
    createdAt: String(r.created_at),
  }));

  const stateBillMap = new Map((stateDb.bills || []).map((b) => [b.id, b]));
  const bills: BillRecord[] = billRows.map((r) => {
    const id = String(r.id);
    const existing = stateBillMap.get(id);
    const consumerType = String(r.consumer_type);
    const matchingRate = waterRates.find((w) => w.consumerType === consumerType && w.isActive) || waterRates[0];
    return {
      ...(existing || {}),
      id,
      billNumber: String(r.bill_number),
      consumerId: String(r.consumer_id),
      accountNumber: String(r.account_number),
      consumerName: String(r.consumer_name),
      consumerType,
      purokZone: r.purok_zone ? String(r.purok_zone) : undefined,
      meterNumber: String(r.meter_number),
      readingId: String(r.reading_id),
      billingPeriod: String(r.billing_period),
      previousReading: Number(r.previous_reading),
      presentReading: Number(r.present_reading),
      consumption: Number(r.consumption),
      minimumChargeCents: Number(r.minimum_charge_cents),
      excessChargeCents: Number(r.excess_charge_cents),
      additionalChargesCents: Number(r.additional_charges_cents),
      penaltyCents: Number(r.penalty_cents),
      adjustmentDeltaCents: Number(r.adjustment_delta_cents),
      totalAmountDueCents: Number(r.total_amount_due_cents),
      amountPaidCents: Number(r.amount_paid_cents),
      remainingBalanceCents: Number(r.remaining_balance_cents),
      rateSnapshot: existing?.rateSnapshot || {
        consumerType,
        minimumCubicMeters: matchingRate?.minimumCubicMeters ?? 10,
        minimumChargeCents: Number(r.minimum_charge_cents),
        excessRatePerCubicCents: matchingRate?.excessRatePerCubicCents ?? 0,
        effectiveDate: matchingRate?.effectiveDate ?? String(r.billing_date),
      },
      readingDate: String(r.reading_date),
      billingDate: String(r.billing_date),
      dueDate: String(r.due_date),
      status: String(r.status) as BillRecord['status'],
      isAbnormalFlagged: Boolean(r.is_abnormal_flagged),
      createdBy: String(r.created_by),
      createdAt: String(r.created_at),
    };
  });

  const stateAdjMap = new Map((stateDb.billAdjustments || []).map((a) => [a.id, a]));
  const billAdjustments: BillAdjustmentRecord[] = adjustmentRows.map((r) => {
    const id = String(r.id);
    const existing = stateAdjMap.get(id);
    return {
      ...(existing || {}),
      id,
      billId: String(r.bill_id),
      billNumber: String(r.bill_number),
      consumerId: String(r.consumer_id),
      consumerName: String(r.consumer_name),
      billingPeriod: String(r.billing_period),
      originalConsumption: Number(r.original_consumption),
      proposedConsumption: Number(r.proposed_consumption),
      threeMonthHistory: existing?.threeMonthHistory || [],
      originalChargeCents: Number(r.original_charge_cents),
      proposedChargeCents: Number(r.proposed_charge_cents),
      reason: String(r.reason),
      notes: String(r.notes),
      status: String(r.status) as BillAdjustmentRecord['status'],
      requestedById: existing?.requestedById || '',
      requestedByName: String(r.requested_by_name),
      requestedAt: String(r.requested_at),
      reviewedByName: r.reviewed_by_name ? String(r.reviewed_by_name) : undefined,
      reviewedAt: r.reviewed_at ? String(r.reviewed_at) : undefined,
    };
  });

  const statePaymentMap = new Map((stateDb.payments || []).map((p) => [p.id, p]));
  const payments: PaymentRecord[] = paymentRows.map((r) => {
    const id = String(r.id);
    const existing = statePaymentMap.get(id);
    return {
      ...(existing || {}),
      id,
      receiptNumber: String(r.receipt_number),
      consumerId: String(r.consumer_id),
      accountNumber: String(r.account_number),
      consumerName: String(r.consumer_name),
      amountCents: Number(r.amount_cents),
      method: String(r.method) as PaymentRecord['method'],
      providerReference: r.provider_reference ? String(r.provider_reference) : undefined,
      providerTransactionId: r.provider_transaction_id ? String(r.provider_transaction_id) : undefined,
      verifiedViaProvider: Boolean(r.verified_via_provider),
      allocations: existing?.allocations || [],
      remainingConsumerBalanceCents: Number(r.remaining_consumer_balance_cents),
      processedById: existing?.processedById || '',
      processedByName: String(r.processed_by_name),
      paymentDate: String(r.payment_date),
      status: String(r.status) as PaymentRecord['status'],
      voidReason: r.void_reason ? String(r.void_reason) : undefined,
    };
  });

  const stateInstallMap = new Map((stateDb.installations || []).map((i) => [i.id, i]));
  const installations: InstallationRecord[] = installationRows.map((r) => {
    const id = String(r.id);
    const existing = stateInstallMap.get(id);
    return {
      ...(existing || {}),
      id,
      referenceNumber: String(r.reference_number),
      consumerId: r.consumer_id ? String(r.consumer_id) : undefined,
      applicantName: String(r.applicant_name),
      contactNumber: String(r.contact_number),
      installationAddress: String(r.installation_address),
      purokZone: String(r.purok_zone),
      consumerType: String(r.consumer_type),
      requestedDate: String(r.requested_date),
      scheduledDate: r.scheduled_date ? String(r.scheduled_date) : undefined,
      completedDate: r.completed_date ? String(r.completed_date) : undefined,
      installationFeeCents: Number(r.installation_fee_cents),
      additionalChargesCents: Number(r.additional_charges_cents),
      amountPaidCents: Number(r.amount_paid_cents),
      status: String(r.status) as InstallationRecord['status'],
      meterNumberAssigned: r.meter_number_assigned ? String(r.meter_number_assigned) : undefined,
      notes: String(r.notes),
      createdByName: String(r.created_by_name),
      createdAt: String(r.created_at),
    };
  });

  const inventoryItems: InventoryItem[] = inventoryRows.map((r) => ({
    id: String(r.id),
    itemCode: String(r.item_code),
    name: String(r.name),
    category: String(r.category),
    unit: String(r.unit),
    unitPriceCents: Number(r.unit_price_cents),
    stockQty: Number(r.stock_qty),
    isActive: Boolean(r.is_active),
    description: String(r.description),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  }));

  const disconnections: DisconnectionRecord[] = disconnectionRows.map((r) => ({
    id: String(r.id),
    consumerId: String(r.consumer_id),
    accountNumber: String(r.account_number),
    consumerName: String(r.consumer_name),
    disconnectionDate: String(r.disconnection_date),
    reason: String(r.reason),
    overdueAmountCents: Number(r.overdue_amount_cents),
    responsiblePersonnel: String(r.responsible_personnel),
    createdAt: String(r.created_at),
  }));

  const reconnections: ReconnectionRecord[] = reconnectionRows.map((r) => ({
    id: String(r.id),
    consumerId: String(r.consumer_id),
    accountNumber: String(r.account_number),
    consumerName: String(r.consumer_name),
    unpaidBillsCents: Number(r.unpaid_bills_cents),
    penaltiesCents: Number(r.penalties_cents),
    reconnectionFeeCents: Number(r.reconnection_fee_cents),
    otherChargesCents: Number(r.other_charges_cents),
    totalPayableCents: Number(r.total_payable_cents),
    amountPaidCents: Number(r.amount_paid_cents),
    status: String(r.status) as ReconnectionRecord['status'],
    reconnectionDate: r.reconnection_date ? String(r.reconnection_date) : undefined,
    authorizedPersonnel: r.authorized_personnel ? String(r.authorized_personnel) : undefined,
    createdAt: String(r.created_at),
  }));

  const penalties: PenaltyRecord[] = penaltyRows.map((r) => ({
    id: String(r.id),
    billId: String(r.bill_id),
    billNumber: String(r.bill_number),
    consumerId: String(r.consumer_id),
    consumerName: String(r.consumer_name),
    amountCents: Number(r.amount_cents),
    basisAmountCents: Number(r.basis_amount_cents),
    percentageApplied: Number(r.percentage_applied),
    appliedDate: String(r.applied_date),
    appliedByName: String(r.applied_by_name),
  }));

  const ledgerEntries: ConsumerLedgerEntry[] = ledgerRows.map((r) => ({
    id: String(r.id),
    consumerId: String(r.consumer_id),
    date: String(r.entry_date),
    type: String(r.entry_type) as ConsumerLedgerEntry['type'],
    description: String(r.description),
    sourceReference: String(r.source_reference),
    debitCents: Number(r.debit_cents),
    creditCents: Number(r.credit_cents),
    runningBalanceCents: Number(r.running_balance_cents),
  }));

  const complaints: ComplaintRecord[] = complaintRows.map((r) => ({
    id: String(r.id),
    referenceNumber: String(r.reference_number),
    consumerId: String(r.consumer_id),
    accountNumber: String(r.account_number),
    consumerName: String(r.consumer_name),
    category: String(r.category) as ComplaintRecord['category'],
    description: String(r.description),
    dateFiled: String(r.date_filed),
    assignedPersonnelId: r.assigned_personnel_id ? String(r.assigned_personnel_id) : undefined,
    assignedPersonnelName: r.assigned_personnel_name ? String(r.assigned_personnel_name) : undefined,
    status: String(r.status) as ComplaintRecord['status'],
    resolution: r.resolution ? String(r.resolution) : undefined,
    dateResolved: r.date_resolved ? String(r.date_resolved) : undefined,
  }));

  const accountingEntries: AccountingEntry[] = accountingRows.map((r) => ({
    id: String(r.id),
    date: String(r.entry_date),
    category: String(r.category) as AccountingEntry['category'],
    referenceNumber: String(r.reference_number),
    consumerName: String(r.consumer_name),
    amountCents: Number(r.amount_cents),
    direction: String(r.direction) as AccountingEntry['direction'],
    notes: String(r.notes),
  }));

  const stateTaskMap = new Map((stateDb.tasks || []).map((t) => [t.id, t]));
  const tasks: OperationalTask[] = taskRows.map((r) => {
    const id = String(r.id);
    const existing = stateTaskMap.get(id);
    return {
      ...(existing || {}),
      id,
      taskCode: String(r.task_code),
      title: String(r.title),
      description: String(r.description),
      sourceType: String(r.source_type) as OperationalTask['sourceType'],
      linkedModule: String(r.linked_module) as OperationalTask['linkedModule'],
      linkedRecordId: r.linked_record_id ? String(r.linked_record_id) : undefined,
      linkedReference: r.linked_reference ? String(r.linked_reference) : undefined,
      consumerId: r.consumer_id ? String(r.consumer_id) : undefined,
      consumerName: r.consumer_name ? String(r.consumer_name) : undefined,
      assignedRole: String(r.assigned_role) as UserRole,
      assignedEmployeeId: r.assigned_employee_id ? String(r.assigned_employee_id) : undefined,
      assignedEmployeeName: r.assigned_employee_name ? String(r.assigned_employee_name) : undefined,
      status: String(r.status) as OperationalTask['status'],
      priority: String(r.priority) as OperationalTask['priority'],
      dueDate: String(r.due_date),
      autoGenerated: Boolean(r.auto_generated),
      comments: existing?.comments || [],
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  });

  const stateNotifMap = new Map((stateDb.notifications || []).map((n) => [n.id, n]));
  const notifications: NotificationItem[] = notificationRows.map((r) => {
    const id = String(r.id);
    const existing = stateNotifMap.get(id);
    return {
      id,
      title: String(r.title),
      message: String(r.message),
      category: String(r.category) as NotificationItem['category'],
      targetModule: String(r.target_module) as NotificationItem['targetModule'],
      targetRoles: existing?.targetRoles || ['Admin', 'Manager'],
      readByUserIds: existing?.readByUserIds || [],
      createdAt: String(r.created_at),
    };
  });

  const auditLogs: AuditLogRecord[] = auditRows.map((r) => ({
    id: String(r.id),
    userId: String(r.user_id),
    userName: String(r.user_name),
    userRole: String(r.user_role) as UserRole,
    action: String(r.action),
    module: String(r.module),
    affectedRecord: String(r.affected_record),
    transactionReference: r.transaction_reference ? String(r.transaction_reference) : undefined,
    previousValue: r.previous_value ? String(r.previous_value) : undefined,
    newValue: r.new_value ? String(r.new_value) : undefined,
    timestamp: String(r.timestamp),
  }));

  const baseCounters = stateDb.counters || fallbackDb.counters;
  const reconciled: WbcsDatabase = {
    users,
    employees,
    employeeRoles,
    consumers,
    waterRates,
    meterReadings,
    bills,
    billAdjustments,
    payments,
    installations,
    inventoryItems,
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
    counters: baseCounters,
    adminClaimed: Boolean(stateDb.adminClaimed || users.some((u) => u.role === 'Admin')),
  };
  reconciled.counters = computeNextCounters(reconciled, baseCounters);

  const relationalModifiedState =
    !hasStatePayload || JSON.stringify(stateDb) !== JSON.stringify(reconciled);

  lastSyncAt = new Date().toISOString();
  lastSyncDirection = 'mysql-to-json';
  lastSyncError = null;

  return {
    db: reconciled,
    relationalModifiedState,
    counts: countDatabaseRecords(reconciled),
  };
}

export async function refreshStatePayloadInMysql(db: WbcsDatabase): Promise<void> {
  if (!pool) return;
  const activePool = pool;
  const snapshot = JSON.stringify(db);
  await activePool.query(
    `INSERT INTO wbcs_state (id, payload) VALUES (?, ?) ON DUPLICATE KEY UPDATE payload = VALUES(payload)`,
    ['primary', snapshot]
  );
  try {
    const [tsRows] = await activePool.query<RowDataPacket[]>(
      `SELECT FLOOR(UNIX_TIMESTAMP(updated_at) * 1000) AS updated_ms FROM wbcs_state WHERE id = 'primary' LIMIT 1`
    );
    if (tsRows[0]?.updated_ms != null) {
      lastMysqlUpdatedAtMs = Number(tsRows[0].updated_ms);
    }
  } catch {
    // ignore timestamp fetch failure
  }
}

export async function getMysqlTableCounts(): Promise<DatabaseModuleCounts | null> {
  if (!pool) return null;
  try {
    const activePool = pool;
    const queries = [
      'wbcs_users',
      'wbcs_employees',
      'wbcs_consumers',
      'wbcs_meter_readings',
      'wbcs_bills',
      'wbcs_payments',
      'wbcs_installations',
      'wbcs_inventory_items',
      'wbcs_complaints',
      'wbcs_tasks',
    ].map(async (table) => {
      const [rows] = await activePool.query<RowDataPacket[]>(`SELECT COUNT(*) AS cnt FROM \`${table}\``);
      return Number(rows[0]?.cnt || 0);
    });
    const [
      users,
      employees,
      consumers,
      readings,
      bills,
      payments,
      installations,
      inventoryItems,
      complaints,
      tasks,
    ] = await Promise.all(queries);
    return {
      users,
      employees,
      consumers,
      readings,
      bills,
      payments,
      installations,
      inventoryItems,
      complaints,
      tasks,
    };
  } catch {
    return null;
  }
}

export async function hasExternalMysqlStateUpdate(): Promise<boolean> {
  if (!pool || isWritingToMysql) return false;
  try {
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT FLOOR(UNIX_TIMESTAMP(updated_at) * 1000) AS updated_ms FROM wbcs_state WHERE id = 'primary' LIMIT 1`
    );
    if (rows.length === 0 || rows[0]?.updated_ms == null) return false;
    const remoteMs = Number(rows[0].updated_ms);
    if (lastMysqlUpdatedAtMs === null) {
      lastMysqlUpdatedAtMs = remoteMs;
      return false;
    }
    return remoteMs > lastMysqlUpdatedAtMs;
  } catch {
    return false;
  }
}

export async function initMysqlPersistence(fallbackDb: WbcsDatabase): Promise<WbcsDatabase | null> {
  let cfg: MysqlConfig | null = null;
  try {
    cfg = getMysqlConfigFromEnv();
  } catch (err) {
    lastSyncError = err instanceof Error ? err.message : String(err);
    console.warn('Invalid MySQL configuration. Falling back to local JSON store:', lastSyncError);
    return null;
  }
  if (!cfg) return null;

  try {
    const bootstrapConn = await mysql.createConnection({
      host: cfg.host,
      port: cfg.port,
      user: cfg.user,
      password: cfg.password,
      connectTimeout: 4000,
    });

    try {
      await bootstrapConn.query(
        `CREATE DATABASE IF NOT EXISTS \`${cfg.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
      );
    } finally {
      await bootstrapConn.end();
    }

    pool = mysql.createPool({
      host: cfg.host,
      port: cfg.port,
      user: cfg.user,
      password: cfg.password,
      database: cfg.database,
      waitForConnections: true,
      connectionLimit: 5,
      connectTimeout: 4000,
      charset: 'utf8mb4',
    });
    activeMysqlConfig = cfg;

    for (const ddl of SCHEMA_STATEMENTS) {
      await pool.query(ddl);
    }

    const [rows] = await pool.query<RowDataPacket[]>(`SELECT payload FROM wbcs_state WHERE id = 'primary' LIMIT 1`);
    const [consumerCountRows] = await pool.query<RowDataPacket[]>(`SELECT COUNT(*) AS cnt FROM wbcs_consumers`);
    const hasRelationalConsumers = Number(consumerCountRows[0]?.cnt || 0) > 0;

    if ((rows.length > 0 && rows[0]?.payload) || hasRelationalConsumers) {
      const readResult = await readDatabaseFromMysql(fallbackDb);
      if (readResult) {
        if (readResult.relationalModifiedState) {
          await refreshStatePayloadInMysql(readResult.db);
        }
        console.log(`Connected to MySQL (${cfg.host}:${cfg.port}/${cfg.database}) and synced MySQL -> JSON Datafile.`);
        return readResult.db;
      }
    }

    await writeDatabaseToMysql(fallbackDb);
    console.log(`Connected to MySQL (${cfg.host}:${cfg.port}/${cfg.database}) and initialized WBCS tables.`);
    return fallbackDb;
  } catch (err) {
    if (pool) {
      try {
        await pool.end();
      } catch {
        // ignore pool close error
      }
      pool = null;
    }
    activeMysqlConfig = null;
    const reason = err instanceof Error ? err.message : String(err);
    lastSyncError = reason;
    console.warn(`MySQL connection unavailable (${cfg.host}:${cfg.port}/${cfg.database}: ${reason}). Falling back to local JSON store.`);
    return null;
  }
}

export async function ensureMysqlConnected(fallbackDb: WbcsDatabase): Promise<boolean> {
  if (pool) return true;
  const res = await initMysqlPersistence(fallbackDb);
  return res !== null && pool !== null;
}

export function isMysqlEnabled(): boolean {
  return pool !== null;
}

export function getMysqlStatusInfo(): {
  enabled: boolean;
  host?: string;
  port?: number;
  database?: string;
  lastSyncAt: string | null;
  lastSyncDirection: 'mysql-to-json' | 'json-to-mysql' | null;
  lastSyncError: string | null;
} {
  if (!pool || !activeMysqlConfig) {
    return {
      enabled: false,
      lastSyncAt,
      lastSyncDirection,
      lastSyncError,
    };
  }
  return {
    enabled: true,
    host: activeMysqlConfig.host,
    port: activeMysqlConfig.port,
    database: activeMysqlConfig.database,
    lastSyncAt,
    lastSyncDirection,
    lastSyncError,
  };
}

export function enqueueMysqlSync(db: WbcsDatabase): void {
  if (!pool) return;
  const snapshot = JSON.parse(JSON.stringify(db)) as WbcsDatabase;
  writeQueue = writeQueue
    .then(() => writeDatabaseToMysql(snapshot))
    .catch((err) => {
      console.error('MySQL sync failed:', err);
    });
}

export async function syncMysqlNow(db: WbcsDatabase): Promise<{
  enabled: boolean;
  synced: boolean;
  error?: string;
}> {
  if (!pool) {
    return { enabled: false, synced: false };
  }
  const snapshot = JSON.parse(JSON.stringify(db)) as WbcsDatabase;
  let syncError: string | undefined;
  writeQueue = writeQueue.then(async () => {
    try {
      await writeDatabaseToMysql(snapshot);
    } catch (err) {
      syncError = err instanceof Error ? err.message : String(err);
      console.error('Immediate MySQL sync failed:', err);
    }
  });
  await writeQueue;
  return {
    enabled: true,
    synced: !syncError,
    error: syncError,
  };
}
