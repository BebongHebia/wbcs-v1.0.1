import type {
  BillRateSnapshot,
  BillRecord,
  SystemSettings,
  WaterRateConfig,
} from '../src/shared/types.ts';

export function selectEffectiveRate(
  rates: WaterRateConfig[],
  consumerType: string,
  billingDate: string
): WaterRateConfig | undefined {
  const matching = rates
    .filter((r) => r.isActive && r.consumerType === consumerType && r.effectiveDate <= billingDate)
    .sort((a, b) => b.effectiveDate.localeCompare(a.effectiveDate));
  if (matching.length > 0) return matching[0];

  const fallback = rates
    .filter((r) => r.isActive && r.consumerType === consumerType)
    .sort((a, b) => b.effectiveDate.localeCompare(a.effectiveDate));
  if (fallback.length > 0) return fallback[0];

  return rates.find((r) => r.isActive);
}

export function computeWaterCharges(
  consumption: number,
  rate: WaterRateConfig | BillRateSnapshot
): {
  minimumChargeCents: number;
  excessConsumption: number;
  excessChargeCents: number;
  waterTotalCents: number;
} {
  const safeConsumption = Math.max(0, Math.round(consumption));
  const minimumChargeCents = rate.minimumChargeCents;
  const excessConsumption = Math.max(0, safeConsumption - rate.minimumCubicMeters);
  const excessChargeCents = excessConsumption * rate.excessRatePerCubicCents;
  return {
    minimumChargeCents,
    excessConsumption,
    excessChargeCents,
    waterTotalCents: minimumChargeCents + excessChargeCents,
  };
}

export function computeThreeMonthAverage(
  consumerBills: BillRecord[],
  excludeBillId?: string
): {
  history: { period: string; consumption: number }[];
  averageConsumption: number;
} {
  const eligible = consumerBills
    .filter((b) => b.id !== excludeBillId && b.status !== 'Cancelled')
    .sort((a, b) => b.billingPeriod.localeCompare(a.billingPeriod))
    .slice(0, 3)
    .reverse();

  if (eligible.length === 0) {
    return { history: [], averageConsumption: 0 };
  }

  const sum = eligible.reduce((acc, b) => acc + b.consumption, 0);
  const averageConsumption = Math.round(sum / eligible.length);
  return {
    history: eligible.map((b) => ({ period: b.billingPeriod, consumption: b.consumption })),
    averageConsumption,
  };
}

export function computeBillPenaltyCents(
  bill: BillRecord,
  settings: SystemSettings
): number {
  const basisCents =
    settings.penaltyBasis === 'original_bill'
      ? bill.minimumChargeCents + bill.excessChargeCents + bill.additionalChargesCents + bill.adjustmentDeltaCents
      : Math.max(0, bill.remainingBalanceCents);

  if (basisCents <= 0) return 0;
  let computed = Math.round((basisCents * settings.penaltyPercentage) / 100);
  if (settings.maxPenaltyCents > 0 && computed > settings.maxPenaltyCents) {
    computed = settings.maxPenaltyCents;
  }
  return computed;
}

export function generateMysqlDdlScript(): string {
  return `-- AquaLedger WBCS — MySQL Reference Schema (Section 20.3)
CREATE DATABASE IF NOT EXISTS wbcs CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE wbcs;

CREATE TABLE roles (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(50) NOT NULL UNIQUE
);

CREATE TABLE permissions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(80) NOT NULL UNIQUE
);

CREATE TABLE role_permissions (
  role_id INT NOT NULL,
  permission_id INT NOT NULL,
  PRIMARY KEY (role_id, permission_id),
  FOREIGN KEY (role_id) REFERENCES roles(id),
  FOREIGN KEY (permission_id) REFERENCES permissions(id)
);

CREATE TABLE users (
  id VARCHAR(36) PRIMARY KEY,
  username VARCHAR(60) NOT NULL UNIQUE,
  full_name VARCHAR(120) NOT NULL,
  email VARCHAR(120) NOT NULL,
  role_id INT NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  password_salt VARCHAR(64) NOT NULL,
  is_protected_admin TINYINT(1) DEFAULT 0,
  is_active TINYINT(1) DEFAULT 1,
  created_at DATETIME NOT NULL,
  FOREIGN KEY (role_id) REFERENCES roles(id)
);

CREATE TABLE consumer_types (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(60) NOT NULL UNIQUE,
  is_active TINYINT(1) DEFAULT 1
);

CREATE TABLE consumers (
  id VARCHAR(36) PRIMARY KEY,
  account_number VARCHAR(40) NOT NULL UNIQUE,
  first_name VARCHAR(80) NOT NULL,
  middle_name VARCHAR(80),
  last_name VARCHAR(80) NOT NULL,
  contact_number VARCHAR(30) NOT NULL,
  address TEXT NOT NULL,
  purok_zone VARCHAR(60) NOT NULL,
  consumer_type VARCHAR(60) NOT NULL,
  account_status ENUM('Active','Disconnected','Pending Installation','Closed') NOT NULL,
  credit_balance DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  is_archived TINYINT(1) DEFAULT 0,
  date_registered DATE NOT NULL
);

CREATE TABLE meters (
  id VARCHAR(36) PRIMARY KEY,
  consumer_id VARCHAR(36) NOT NULL,
  meter_number VARCHAR(50) NOT NULL UNIQUE,
  installation_date DATE,
  is_primary TINYINT(1) DEFAULT 1,
  FOREIGN KEY (consumer_id) REFERENCES consumers(id)
);

CREATE TABLE water_rates (
  id VARCHAR(36) PRIMARY KEY,
  consumer_type VARCHAR(60) NOT NULL,
  minimum_cubic_meters INT NOT NULL,
  minimum_charge DECIMAL(12,2) NOT NULL,
  excess_rate DECIMAL(12,2) NOT NULL,
  effective_date DATE NOT NULL,
  is_active TINYINT(1) DEFAULT 1
);

CREATE TABLE meter_readings (
  id VARCHAR(36) PRIMARY KEY,
  consumer_id VARCHAR(36) NOT NULL,
  meter_number VARCHAR(50) NOT NULL,
  billing_period CHAR(7) NOT NULL,
  previous_reading INT NOT NULL,
  present_reading INT NOT NULL,
  consumption INT NOT NULL,
  reading_date DATE NOT NULL,
  reader_id VARCHAR(36) NOT NULL,
  is_rollover_or_correction TINYINT(1) DEFAULT 0,
  is_abnormal TINYINT(1) DEFAULT 0,
  remarks TEXT,
  UNIQUE KEY uq_consumer_period (consumer_id, billing_period),
  FOREIGN KEY (consumer_id) REFERENCES consumers(id)
);

CREATE TABLE bills (
  id VARCHAR(36) PRIMARY KEY,
  bill_number VARCHAR(40) NOT NULL UNIQUE,
  consumer_id VARCHAR(36) NOT NULL,
  reading_id VARCHAR(36) NOT NULL,
  billing_period CHAR(7) NOT NULL,
  minimum_charge DECIMAL(12,2) NOT NULL,
  excess_charge DECIMAL(12,2) NOT NULL,
  additional_charges DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  penalty DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  total_amount_due DECIMAL(12,2) NOT NULL,
  amount_paid DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  remaining_balance DECIMAL(12,2) NOT NULL,
  status ENUM('Unpaid','Partially Paid','Paid','Overdue','Adjusted','Cancelled') NOT NULL,
  due_date DATE NOT NULL,
  UNIQUE KEY uq_bill_consumer_period (consumer_id, billing_period),
  FOREIGN KEY (consumer_id) REFERENCES consumers(id)
);

CREATE TABLE payments (
  id VARCHAR(36) PRIMARY KEY,
  receipt_number VARCHAR(40) NOT NULL UNIQUE,
  consumer_id VARCHAR(36) NOT NULL,
  amount DECIMAL(12,2) NOT NULL,
  method ENUM('Cash','GCash','Online Gateway','Bank Transfer') NOT NULL,
  provider_reference VARCHAR(100) UNIQUE,
  status ENUM('Confirmed','Pending Verification','Voided') NOT NULL,
  processed_by_id VARCHAR(36) NOT NULL,
  payment_date DATETIME NOT NULL,
  FOREIGN KEY (consumer_id) REFERENCES consumers(id)
);

CREATE TABLE consumer_ledger (
  id VARCHAR(36) PRIMARY KEY,
  consumer_id VARCHAR(36) NOT NULL,
  entry_date DATETIME NOT NULL,
  entry_type VARCHAR(40) NOT NULL,
  source_reference VARCHAR(60) NOT NULL,
  debit DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  credit DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  running_balance DECIMAL(12,2) NOT NULL,
  FOREIGN KEY (consumer_id) REFERENCES consumers(id)
);

CREATE TABLE audit_logs (
  id VARCHAR(36) PRIMARY KEY,
  user_id VARCHAR(36) NOT NULL,
  action VARCHAR(120) NOT NULL,
  module VARCHAR(60) NOT NULL,
  affected_record VARCHAR(120) NOT NULL,
  previous_value TEXT,
  new_value TEXT,
  created_at DATETIME NOT NULL
);
`;
}
