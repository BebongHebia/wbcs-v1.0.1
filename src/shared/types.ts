export type UserRole =
  | 'Admin'
  | 'Manager'
  | 'Teller'
  | 'Bookkeeper'
  | 'Reader'
  | 'Office Clerk';

export type ModuleId =
  | 'dashboard'
  | 'tasks'
  | 'employees'
  | 'consumers'
  | 'readings'
  | 'bills'
  | 'payments'
  | 'installations'
  | 'inventory'
  | 'ledger'
  | 'complaints'
  | 'reports'
  | 'accounting'
  | 'users'
  | 'settings'
  | 'audit-logs';

export type PermissionAction =
  | 'create'
  | 'read'
  | 'update'
  | 'delete'
  | 'approve'
  | 'export'
  | 'void';

export type AccessLevel = 'Full' | 'Limited' | 'View' | 'Manage' | 'No';

export interface UserRecord {
  id: string;
  username: string;
  fullName: string;
  email: string;
  role: UserRole;
  isProtectedAdmin: boolean;
  isActive: boolean;
  assignedZones: string[];
  extraPermissions: string[];
  createdAt: string;
  lastLoginAt?: string;
}

export interface ServerUserRecord extends UserRecord {
  passwordHash: string;
  passwordSalt: string;
}

export interface EmployeeRoleConfig {
  id: string;
  name: string;
  description: string;
  createdAt: string;
}

export interface EmployeeRecord {
  id: string;
  employeeCode: string;
  firstName: string;
  middleName?: string;
  lastName: string;
  contactNumber: string;
  email: string;
  address: string;
  roleId: string;
  roleName: string;
  profilePicture?: string;
  status: 'Active' | 'Inactive';
  hireDate: string;
  createdAt: string;
  updatedAt: string;
}

export type ConsumerAccountStatus =
  | 'Active'
  | 'Inactive'
  | 'Disconnected'
  | 'Pending Installation'
  | 'Closed';

export interface ConsumerRecord {
  id: string;
  accountNumber: string;
  firstName: string;
  middleName?: string;
  lastName: string;
  contactNumber: string;
  address: string;
  purokZone: string;
  consumerType: string;
  meterNumber: string;
  installationDate: string;
  accountStatus: ConsumerAccountStatus;
  dateRegistered: string;
  creditBalanceCents: number;
  isArchived: boolean;
  isSampleData?: boolean;
}

export interface WaterRateConfig {
  id: string;
  consumerType: string;
  minimumCubicMeters: number;
  minimumChargeCents: number;
  excessRatePerCubicCents: number;
  effectiveDate: string;
  isActive: boolean;
  updatedBy: string;
  updatedAt: string;
}

export interface MeterReadingRecord {
  id: string;
  consumerId: string;
  accountNumber: string;
  meterNumber: string;
  billingPeriod: string; // YYYY-MM
  previousReading: number;
  presentReading: number;
  consumption: number;
  readingDate: string;
  readerId: string;
  readerName: string;
  remarks: string;
  isRolloverOrCorrection: boolean;
  isAbnormal: boolean;
  abnormalReason?: string;
  createdAt: string;
}

export type BillStatus =
  | 'Unpaid'
  | 'Partially Paid'
  | 'Paid'
  | 'Overdue'
  | 'Adjusted'
  | 'Cancelled';

export interface BillRateSnapshot {
  consumerType: string;
  minimumCubicMeters: number;
  minimumChargeCents: number;
  excessRatePerCubicCents: number;
  effectiveDate: string;
}

export interface BillRecord {
  id: string;
  billNumber: string;
  consumerId: string;
  accountNumber: string;
  consumerName: string;
  consumerType: string;
  purokZone?: string;
  meterNumber: string;
  readingId: string;
  billingPeriod: string;
  previousReading: number;
  presentReading: number;
  consumption: number;
  minimumChargeCents: number;
  excessChargeCents: number;
  additionalChargesCents: number;
  previousArrearsCents?: number;
  penaltyCents: number;
  adjustmentDeltaCents: number;
  totalAmountDueCents: number;
  amountPaidCents: number;
  remainingBalanceCents: number;
  rateSnapshot: BillRateSnapshot;
  readingDate: string;
  billingDate: string;
  dueDate: string;
  status: BillStatus;
  isAbnormalFlagged: boolean;
  isSampleData?: boolean;
  createdBy: string;
  createdAt: string;
}

export type AdjustmentStatus = 'Pending' | 'Approved' | 'Rejected';

export interface BillAdjustmentRecord {
  id: string;
  billId: string;
  billNumber: string;
  consumerId: string;
  consumerName: string;
  billingPeriod: string;
  originalConsumption: number;
  proposedConsumption: number;
  threeMonthHistory: { period: string; consumption: number }[];
  originalChargeCents: number;
  proposedChargeCents: number;
  reason: string;
  notes: string;
  status: AdjustmentStatus;
  requestedById: string;
  requestedByName: string;
  requestedAt: string;
  reviewedById?: string;
  reviewedByName?: string;
  reviewedAt?: string;
  reviewNotes?: string;
}

export type PaymentMethod = 'Cash' | 'GCash' | 'Online Gateway' | 'Bank Transfer';

export type PaymentStatus = 'Confirmed' | 'Pending Verification' | 'Voided';

export interface PaymentAllocationItem {
  targetType: 'bill' | 'installation' | 'reconnection' | 'credit';
  targetId: string;
  label: string;
  amountCents: number;
}

export interface PaymentRecord {
  id: string;
  receiptNumber: string;
  consumerId: string;
  accountNumber: string;
  consumerName: string;
  amountCents: number;
  cashTenderedCents?: number;
  changeCents?: number;
  method: PaymentMethod;
  providerReference?: string;
  providerTransactionId?: string;
  verifiedViaProvider: boolean;
  allocations: PaymentAllocationItem[];
  remainingConsumerBalanceCents: number;
  processedById: string;
  processedByName: string;
  paymentDate: string;
  status: PaymentStatus;
  voidReason?: string;
  voidedByName?: string;
  voidedAt?: string;
  isSampleData?: boolean;
}

export type InstallationStatus =
  | 'Pending'
  | 'Approved'
  | 'Scheduled'
  | 'In Progress'
  | 'Completed'
  | 'Cancelled';

export interface InventoryItem {
  id: string;
  itemCode: string;
  name: string;
  category: string;
  unit: string;
  unitPriceCents: number;
  stockQty: number;
  isActive: boolean;
  description: string;
  createdAt: string;
  updatedAt: string;
}

export interface InstallationLineItem {
  itemId: string;
  itemCode: string;
  name: string;
  unit: string;
  unitPriceCents: number;
  quantity: number;
  totalCents: number;
}

export interface InstallationRecord {
  id: string;
  referenceNumber: string;
  consumerId?: string;
  applicantName: string;
  contactNumber: string;
  installationAddress: string;
  purokZone: string;
  consumerType: string;
  requestedDate: string;
  scheduledDate?: string;
  completedDate?: string;
  installationFeeCents: number;
  additionalChargesCents: number;
  amountPaidCents: number;
  lineItems?: InstallationLineItem[];
  status: InstallationStatus;
  meterNumberAssigned?: string;
  notes: string;
  createdByName: string;
  createdAt: string;
}

export interface DisconnectionRecord {
  id: string;
  consumerId: string;
  accountNumber: string;
  consumerName: string;
  disconnectionDate: string;
  reason: string;
  overdueAmountCents: number;
  unpaidMonthsCount?: number;
  unpaidMonths?: string[];
  responsiblePersonnel: string;
  createdAt: string;
}

export interface ReconnectionRecord {
  id: string;
  consumerId: string;
  accountNumber: string;
  consumerName: string;
  unpaidBillsCents: number;
  penaltiesCents: number;
  reconnectionFeeCents: number;
  otherChargesCents: number;
  totalPayableCents: number;
  amountPaidCents: number;
  status: 'Pending Payment' | 'Cleared' | 'Completed';
  reconnectionDate?: string;
  authorizedPersonnel?: string;
  createdAt: string;
}

export interface PenaltyRecord {
  id: string;
  billId: string;
  billNumber: string;
  consumerId: string;
  consumerName: string;
  amountCents: number;
  basisAmountCents: number;
  percentageApplied: number;
  appliedDate: string;
  appliedByName: string;
}

export type LedgerEntryType =
  | 'Water Bill'
  | 'Payment'
  | 'Penalty'
  | 'Adjustment'
  | 'Installation Fee'
  | 'Reconnection Fee'
  | 'Void Reversal'
  | 'Consumer Credit';

export interface ConsumerLedgerEntry {
  id: string;
  consumerId: string;
  date: string;
  type: LedgerEntryType;
  description: string;
  sourceReference: string;
  debitCents: number;
  creditCents: number;
  runningBalanceCents: number;
}

export type ComplaintCategory =
  | 'Incorrect Water Bill'
  | 'Abnormal Consumption'
  | 'Water Leakage'
  | 'Damaged Meter'
  | 'No Water Supply'
  | 'Low Water Pressure'
  | 'Payment Dispute'
  | 'Installation Concern'
  | 'Other';

export type ComplaintStatus =
  | 'Pending'
  | 'Under Review'
  | 'In Progress'
  | 'Resolved'
  | 'Rejected'
  | 'Closed';

export interface ComplaintRecord {
  id: string;
  referenceNumber: string;
  consumerId: string;
  accountNumber: string;
  consumerName: string;
  category: ComplaintCategory;
  description: string;
  dateFiled: string;
  assignedPersonnelId?: string;
  assignedPersonnelName?: string;
  status: ComplaintStatus;
  resolution?: string;
  dateResolved?: string;
}

export interface AccountingEntry {
  id: string;
  date: string;
  category:
    | 'Billed Charges'
    | 'Collections'
    | 'Installation Income'
    | 'Reconnection Income'
    | 'Penalty Income'
    | 'Adjustment'
    | 'Void / Reversal'
    | 'Advance Credit';
  referenceNumber: string;
  consumerName: string;
  amountCents: number;
  direction: 'debit' | 'credit';
  notes: string;
}

export interface NotificationItem {
  id: string;
  title: string;
  message: string;
  category:
    | 'bill'
    | 'overdue'
    | 'disconnection'
    | 'payment'
    | 'installation'
    | 'complaint'
    | 'abnormal'
    | 'task';
  targetModule: ModuleId;
  targetRoles: UserRole[];
  readByUserIds: string[];
  createdAt: string;
}

export interface AuditLogRecord {
  id: string;
  userId: string;
  userName: string;
  userRole: UserRole;
  action: string;
  module: string;
  affectedRecord: string;
  transactionReference?: string;
  previousValue?: string;
  newValue?: string;
  timestamp: string;
}

export interface SystemSettings {
  providerName: string;
  providerAddress: string;
  receiptPrefix: string;
  billPrefix: string;
  minimumInstallmentCents: number;
  allowAdvancePaymentCredit: boolean;
  paymentAllocationPolicy: 'oldest_first' | 'manual_allowed';
  penaltyPercentage: number;
  penaltyBasis: 'original_bill' | 'remaining_balance';
  penaltyFrequency: 'once' | 'monthly';
  penaltyGracePeriodDays: number;
  maxPenaltyCents: number;
  reconnectionFeeCents: number;
  standardInstallationFeeCents: number;
  disconnectionOverdueDaysThreshold: number;
  disconnectionUnpaidBillsThreshold: number;
  dueDateDaysAfterBilling: number;
  billingCycle: 'Monthly' | 'Bi-Monthly';
  abnormalConsumptionMultiplier: number;
  sessionTimeoutMinutes: number;
  consumerTypes: string[];
  autoSyncMysqlToJson?: boolean;
}

export type TaskStatus = 'Pending' | 'In Progress' | 'Needs Approval' | 'Completed';
export type TaskPriority = 'Low' | 'Normal' | 'High' | 'Urgent';
export type TaskSourceType =
  | 'abnormal_reading'
  | 'overdue_account'
  | 'disconnection'
  | 'reconnection'
  | 'installation'
  | 'complaint'
  | 'reading_cycle'
  | 'manual';

export interface TaskComment {
  id: string;
  authorId: string;
  authorName: string;
  authorRole: UserRole;
  body: string;
  createdAt: string;
}

export interface OperationalTask {
  id: string;
  taskCode: string;
  title: string;
  description: string;
  sourceType: TaskSourceType;
  linkedModule: ModuleId;
  linkedRecordId?: string;
  linkedReference?: string;
  consumerId?: string;
  consumerName?: string;
  assignedRole: UserRole;
  assignedUserId?: string;
  assignedUserName?: string;
  assignedEmployeeId?: string;
  assignedEmployeeName?: string;
  status: TaskStatus;
  priority: TaskPriority;
  dueDate: string;
  autoGenerated: boolean;
  comments: TaskComment[];
  createdAt: string;
  updatedAt: string;
}

export interface OnlinePresenceMember {
  clientId: string;
  userId: string;
  fullName: string;
  role: UserRole;
  activeModule: ModuleId;
  connectedAt: string;
}

export interface RealtimeEvent {
  type:
    | 'presence:update'
    | 'data:changed'
    | 'task:updated'
    | 'task:commented'
    | 'notification:new';
  module?: ModuleId;
  summary?: string;
  actorName?: string;
  actorRole?: UserRole;
  payload?: unknown;
  timestamp: string;
}
