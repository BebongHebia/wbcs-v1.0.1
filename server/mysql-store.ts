import mysql, { type Pool, type PoolConnection } from 'mysql2/promise';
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

let pool: Pool | null = null;
let activeMysqlConfig: MysqlConfig | null = null;
let writeQueue: Promise<void> = Promise.resolve();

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
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

export async function initMysqlPersistence(fallbackDb: WbcsDatabase): Promise<WbcsDatabase | null> {
  let cfg: MysqlConfig | null = null;
  try {
    cfg = getMysqlConfigFromEnv();
  } catch (err) {
    console.warn('Invalid MySQL configuration. Falling back to local JSON store:', err instanceof Error ? err.message : err);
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

    const [rows] = await pool.query(`SELECT payload FROM wbcs_state WHERE id = 'primary' LIMIT 1`);
    const list = rows as Array<{ payload?: string }>;
    if (list.length > 0 && list[0]?.payload) {
      const parsed = JSON.parse(list[0].payload) as WbcsDatabase;
      console.log(`Connected to MySQL (${cfg.host}:${cfg.port}/${cfg.database}) and loaded existing WBCS state.`);
      return parsed;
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
    console.warn(`MySQL connection unavailable (${cfg.host}:${cfg.port}/${cfg.database}: ${reason}). Falling back to local JSON store.`);
    return null;
  }
}

export function isMysqlEnabled(): boolean {
  return pool !== null;
}

export function getMysqlStatusInfo(): {
  enabled: boolean;
  host?: string;
  port?: number;
  database?: string;
} {
  if (!pool || !activeMysqlConfig) {
    return { enabled: false };
  }
  return {
    enabled: true,
    host: activeMysqlConfig.host,
    port: activeMysqlConfig.port,
    database: activeMysqlConfig.database,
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
