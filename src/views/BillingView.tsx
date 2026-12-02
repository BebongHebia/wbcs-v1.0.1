import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Gauge,
  Lock,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import { apiRequest } from '../lib/api.ts';
import { confirmAction, showErrorAlert, showSuccessToast, showWarningAlert } from '../lib/swal.ts';
import { formatPeso, hasActionPermission, toCents } from '../shared/permissions.ts';
import type {
  BillAdjustmentRecord,
  BillRecord,
  ConsumerRecord,
  MeterReadingRecord,
  SystemSettings,
  UserRecord,
  WaterRateConfig,
} from '../shared/types.ts';

interface EnrichedBill extends BillRecord {
  hasPayments?: boolean;
}

interface BillingViewProps {
  user: UserRecord;
  settings: SystemSettings;
  refreshTrigger: number;
  onNavigateToReading?: () => void;
}

function addDaysToIsoDate(dateStr: string, days: number): string {
  const dt = new Date(dateStr || new Date().toISOString().slice(0, 10));
  if (Number.isNaN(dt.getTime())) return new Date().toISOString().slice(0, 10);
  dt.setDate(dt.getDate() + days);
  return dt.toISOString().slice(0, 10);
}

export const BillingView: React.FC<BillingViewProps> = ({
  user,
  settings,
  refreshTrigger,
  onNavigateToReading,
}) => {
  const [bills, setBills] = useState<EnrichedBill[]>([]);
  const [allUnfilteredBills, setAllUnfilteredBills] = useState<EnrichedBill[]>([]);
  const [readings, setReadings] = useState<MeterReadingRecord[]>([]);
  const [adjustments, setAdjustments] = useState<BillAdjustmentRecord[]>([]);
  const [consumers, setConsumers] = useState<Array<ConsumerRecord & { latestMeterReading?: number }>>([]);
  const [waterRates, setWaterRates] = useState<WaterRateConfig[]>([]);
  const [zones, setZones] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  const [tab, setTab] = useState<'bills' | 'readings' | 'adjustments'>('bills');

  // Combined Billing Filters
  const [periodFilter, setPeriodFilter] = useState('');
  const [zoneFilter, setZoneFilter] = useState('');
  const [consumerNameFilter, setConsumerNameFilter] = useState('');
  const [accountNumberFilter, setAccountNumberFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  // Modal Add / Edit Bill Form
  const [showBillModal, setShowBillModal] = useState(false);
  const [editingBill, setEditingBill] = useState<EnrichedBill | null>(null);
  const [selectedConsumerId, setSelectedConsumerId] = useState('');
  const [billingPeriod, setBillingPeriod] = useState(new Date().toISOString().slice(0, 7));
  const [previousReading, setPreviousReading] = useState(0);
  const [presentReading, setPresentReading] = useState('');
  const [readingDate, setReadingDate] = useState(new Date().toISOString().slice(0, 10));
  const [dueDate, setDueDate] = useState(
    addDaysToIsoDate(new Date().toISOString().slice(0, 10), settings.dueDateDaysAfterBilling || 15)
  );
  const [additionalChargesPesos, setAdditionalChargesPesos] = useState('0');
  const [remarks, setRemarks] = useState('');
  const [isRolloverOrCorrection, setIsRolloverOrCorrection] = useState(false);
  const [savingBill, setSavingBill] = useState(false);

  // Printable Bill
  const [printBill, setPrintBill] = useState<EnrichedBill | null>(null);

  // Request Adjustment Modal
  const [adjustBill, setAdjustBill] = useState<EnrichedBill | null>(null);
  const [adjReason, setAdjReason] = useState('');
  const [adjNotes, setAdjNotes] = useState('');

  // Manager/Admin Review Confirm
  const [reviewAction, setReviewAction] = useState<{
    adj: BillAdjustmentRecord;
    decision: 'Approved' | 'Rejected';
  } | null>(null);
  const [reviewNotes, setReviewNotes] = useState('');

  const canCreateReading =
    hasActionPermission(user, 'readings', 'create') ||
    hasActionPermission(user, 'bills', 'create');
  const canUpdateBills = hasActionPermission(user, 'bills', 'update');
  const canDeleteBills = hasActionPermission(user, 'bills', 'delete');
  const canApproveAdjustments = user.role === 'Admin' || user.role === 'Manager';

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (statusFilter) params.set('status', statusFilter);
      if (periodFilter) params.set('period', periodFilter);
      if (zoneFilter) params.set('zone', zoneFilter);
      if (consumerNameFilter) params.set('consumerName', consumerNameFilter);
      if (accountNumberFilter) params.set('accountNumber', accountNumberFilter);

      const [billData, fullBillData, conData, rateData] = await Promise.all([
        apiRequest<{
          bills: EnrichedBill[];
          readings: MeterReadingRecord[];
          adjustments: BillAdjustmentRecord[];
          zones?: string[];
        }>(`/api/bills?${params.toString()}`),
        apiRequest<{ bills: EnrichedBill[] }>('/api/bills'),
        apiRequest<{ consumers: Array<ConsumerRecord & { latestMeterReading?: number }> }>('/api/consumers'),
        apiRequest<{ rates: WaterRateConfig[] }>('/api/rates'),
      ]);

      setBills(billData.bills);
      setAllUnfilteredBills(fullBillData.bills);
      setReadings(billData.readings);
      setAdjustments(billData.adjustments);
      if (billData.zones) setZones(billData.zones);
      setConsumers(conData.consumers.filter((c) => c.accountStatus === 'Active'));
      setWaterRates(rateData.rates);
    } catch (err) {
      await showErrorAlert('Load Error', err instanceof Error ? err.message : 'Unable to load billing records.');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, periodFilter, zoneFilter, consumerNameFilter, accountNumberFilter]);

  useEffect(() => {
    void load();
  }, [load, refreshTrigger]);

  const handleConsumerSelect = (id: string) => {
    setSelectedConsumerId(id);
    const c = consumers.find((x) => x.id === id);
    setPreviousReading(c?.latestMeterReading ?? 0);
  };

  const isBillEditable = (bill: EnrichedBill): boolean => {
    if (bill.hasPayments || bill.amountPaidCents > 0) return false;
    return bill.status === 'Unpaid' || bill.status === 'Overdue';
  };

  const openEditBillModal = (bill: EnrichedBill) => {
    if (!isBillEditable(bill)) {
      void showWarningAlert(
        'Editing Restricted',
        `Bill ${bill.billNumber} (${bill.status}) has partial, full, or confirmed payment records and cannot be edited directly.`
      );
      return;
    }
    setEditingBill(bill);
    setSelectedConsumerId(bill.consumerId);
    setBillingPeriod(bill.billingPeriod);
    setPreviousReading(bill.previousReading);
    setPresentReading(String(bill.presentReading));
    setReadingDate(bill.readingDate);
    setDueDate(bill.dueDate);
    setAdditionalChargesPesos((bill.additionalChargesCents / 100).toFixed(2));
    const linkedRead = readings.find((r) => r.id === bill.readingId);
    setRemarks(linkedRead?.remarks || '');
    setIsRolloverOrCorrection(Boolean(linkedRead?.isRolloverOrCorrection));
    setShowBillModal(true);
  };

  const handleForceDeleteBill = async (bill: EnrichedBill) => {
    const hasSettledHistory =
      bill.status === 'Paid' ||
      bill.status === 'Partially Paid' ||
      bill.status === 'Adjusted' ||
      bill.penaltyCents > 0 ||
      Boolean(bill.hasPayments) ||
      bill.amountPaidCents > 0;

    const ok = await confirmAction({
      title: hasSettledHistory
        ? `Force Delete Bill ${bill.billNumber}?`
        : `Delete Water Bill ${bill.billNumber}?`,
      text: hasSettledHistory
        ? `${bill.billNumber} for ${bill.consumerName} (${bill.status}, Paid ${formatPeso(
            bill.amountPaidCents
          )} of ${formatPeso(
            bill.totalAmountDueCents
          )}) has payment or adjustment history. Force deleting will permanently remove this bill, its meter reading, penalties, adjustments, and linked payment allocations from the ledger.`
        : `Permanently delete ${bill.billNumber} for ${bill.consumerName} (${formatPeso(
            bill.totalAmountDueCents
          )})? This also removes its linked meter reading and ledger debit.`,
      confirmButtonText: hasSettledHistory ? 'Force Delete Bill' : 'Delete Bill',
      destructive: true,
    });
    if (!ok) return;

    try {
      await apiRequest(`/api/bills/${bill.id}?force=true`, { method: 'DELETE' });
      await load();
      await showSuccessToast(
        hasSettledHistory ? 'Bill Force Deleted' : 'Bill Deleted',
        `${bill.billNumber} and its linked records have been removed.`
      );
    } catch (err) {
      await showErrorAlert('Delete Failed', err instanceof Error ? err.message : 'Unable to delete bill.');
    }
  };

  const handleReadingDateChange = (nextDate: string) => {
    setReadingDate(nextDate);
    if (!editingBill) {
      setDueDate(addDaysToIsoDate(nextDate, settings.dueDateDaysAfterBilling || 15));
    }
  };

  // Real-time computation for Modal (Consumption + Tariff Water Charges + Previous Arrears)
  const selectedConsumer = useMemo(
    () => consumers.find((c) => c.id === selectedConsumerId) || null,
    [consumers, selectedConsumerId]
  );

  const effectiveRate = useMemo(() => {
    if (editingBill) return editingBill.rateSnapshot;
    if (!selectedConsumer) return null;
    const candidates = waterRates
      .filter(
        (r) =>
          r.isActive &&
          r.consumerType.toLowerCase() === selectedConsumer.consumerType.toLowerCase() &&
          r.effectiveDate <= readingDate
      )
      .sort((a, b) => b.effectiveDate.localeCompare(a.effectiveDate));
    return (
      candidates[0] ||
      waterRates.find((r) => r.isActive && r.consumerType.toLowerCase() === selectedConsumer.consumerType.toLowerCase()) ||
      null
    );
  }, [editingBill, selectedConsumer, waterRates, readingDate]);

  const calculatedConsumption = useMemo(() => {
    if (presentReading === '') return 0;
    const pres = Number(presentReading);
    if (Number.isNaN(pres)) return 0;
    if (isRolloverOrCorrection && pres < previousReading) return Math.max(0, pres);
    return Math.max(0, pres - previousReading);
  }, [presentReading, previousReading, isRolloverOrCorrection]);

  const hasPresentReading = presentReading !== '' && !Number.isNaN(Number(presentReading));

  const liveWaterCharge = useMemo(() => {
    if (!effectiveRate || !hasPresentReading) {
      return { minimumChargeCents: 0, excessChargeCents: 0, waterTotalCents: 0 };
    }
    const excessUnits = Math.max(0, calculatedConsumption - effectiveRate.minimumCubicMeters);
    const excessChargeCents = excessUnits * effectiveRate.excessRatePerCubicCents;
    return {
      minimumChargeCents: effectiveRate.minimumChargeCents,
      excessChargeCents,
      waterTotalCents: effectiveRate.minimumChargeCents + excessChargeCents,
    };
  }, [effectiveRate, hasPresentReading, calculatedConsumption]);

  const previousOpenBills = useMemo(() => {
    if (!selectedConsumerId) return [];
    return allUnfilteredBills.filter(
      (b) =>
        b.consumerId === selectedConsumerId &&
        b.id !== editingBill?.id &&
        b.status !== 'Paid' &&
        b.status !== 'Cancelled' &&
        b.remainingBalanceCents > 0
    );
  }, [allUnfilteredBills, selectedConsumerId, editingBill]);

  const livePreviousArrearsCents = useMemo(
    () =>
      editingBill
        ? editingBill.previousArrearsCents || 0
        : previousOpenBills.reduce(
            (acc, b) => acc + Math.max(0, b.totalAmountDueCents - b.amountPaidCents),
            0
          ),
    [editingBill, previousOpenBills]
  );

  const liveAdditionalCents = toCents(Number(additionalChargesPesos || 0));
  const liveCurrentBillTotalCents = hasPresentReading
    ? liveWaterCharge.waterTotalCents + liveAdditionalCents
    : 0;
  const liveTotalPayableWithArrearsCents = liveCurrentBillTotalCents + livePreviousArrearsCents;

  const handleSaveBill = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingBill(true);
    try {
      if (editingBill) {
        await apiRequest(`/api/bills/${editingBill.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            billingPeriod,
            previousReading,
            presentReading: Number(presentReading),
            readingDate,
            dueDate,
            additionalChargesPesos: Number(additionalChargesPesos || 0),
            remarks,
            isRolloverOrCorrection,
          }),
        });
        setShowBillModal(false);
        await load();
        await showSuccessToast('Bill Updated', `${editingBill.billNumber} has been recalculated and saved.`);
      } else {
        const res = await apiRequest<{ bill: BillRecord; isAbnormal: boolean }>('/api/readings', {
          method: 'POST',
          body: JSON.stringify({
            consumerId: selectedConsumerId,
            billingPeriod,
            previousReading,
            presentReading: Number(presentReading),
            readingDate,
            dueDate,
            additionalChargesPesos: Number(additionalChargesPesos || 0),
            remarks,
            isRolloverOrCorrection,
          }),
        });
        setShowBillModal(false);
        await load();
        await showSuccessToast(
          res.isAbnormal ? 'Bill Created (Abnormal Flagged)' : 'Bill Generated',
          `${res.bill.billNumber} created at ${formatPeso(res.bill.totalAmountDueCents)}.`
        );
      }
    } catch (err) {
      await showErrorAlert('Billing Error', err instanceof Error ? err.message : 'Failed to save water bill.');
    } finally {
      setSavingBill(false);
    }
  };

  const handleAssessPenalties = async () => {
    try {
      const res = await apiRequest<{ appliedCount: number }>('/api/penalties/assess', {
        method: 'POST',
      });
      await load();
      if (res.appliedCount === 0) {
        await showWarningAlert('No New Penalties', 'No overdue bills met the grace period criteria for new penalties.');
      } else {
        await showSuccessToast('Penalties Assessed', `Applied overdue penalties to ${res.appliedCount} bill(s).`);
      }
    } catch (err) {
      await showErrorAlert('Penalty Error', err instanceof Error ? err.message : 'Failed to assess overdue penalties.');
    }
  };

  const handleSubmitAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustBill) return;
    try {
      await apiRequest(`/api/bills/${adjustBill.id}/adjustment`, {
        method: 'POST',
        body: JSON.stringify({ reason: adjReason, notes: adjNotes }),
      });
      setAdjustBill(null);
      setAdjReason('');
      setAdjNotes('');
      setTab('adjustments');
      await load();
      await showSuccessToast('Adjustment Submitted', 'Sent to Manager/Admin for 3-month average approval.');
    } catch (err) {
      await showErrorAlert('Adjustment Failed', err instanceof Error ? err.message : 'Failed to submit adjustment.');
    }
  };

  const handleReviewAdjustment = async () => {
    if (!reviewAction) return;
    try {
      await apiRequest(`/api/adjustments/${reviewAction.adj.id}/review`, {
        method: 'POST',
        body: JSON.stringify({ decision: reviewAction.decision, reviewNotes }),
      });
      setReviewAction(null);
      setReviewNotes('');
      await load();
      await showSuccessToast('Adjustment Reviewed', `Request ${reviewAction.decision.toLowerCase()}.`);
    } catch (err) {
      await showErrorAlert('Review Error', err instanceof Error ? err.message : 'Failed to review adjustment.');
    }
  };

  const resetFilters = () => {
    setPeriodFilter('');
    setZoneFilter('');
    setConsumerNameFilter('');
    setAccountNumberFilter('');
    setStatusFilter('');
  };

  const hasFilters = Boolean(
    periodFilter || zoneFilter || consumerNameFilter || accountNumberFilter || statusFilter
  );

  return (
    <div className="space-y-6">
      <div className="no-print flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
            Water Bills &amp; Abnormal Adjustments
          </h2>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Filter bills by period/zone/account, print statements, assess overdue penalties, manage abnormal adjustments, and force delete bills
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canUpdateBills && (
            <button
              type="button"
              onClick={() => void handleAssessPenalties()}
              className="whitespace-nowrap rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              Assess Overdue Penalties ({settings.penaltyPercentage}%)
            </button>
          )}
          {canCreateReading && onNavigateToReading && (
            <button
              type="button"
              onClick={onNavigateToReading}
              className="flex items-center gap-2 whitespace-nowrap rounded-md bg-blue-900 px-4 py-2 text-xs font-medium text-white hover:bg-blue-950"
            >
              <Plus className="h-3.5 w-3.5" />
              New Reading &amp; Bill
            </button>
          )}
        </div>
      </div>

      {/* Module Tabs */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 rounded-lg bg-slate-200/70 p-1 dark:bg-slate-800">
          <button
            type="button"
            onClick={() => setTab('bills')}
            className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium ${
              tab === 'bills'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Water Bills ({bills.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('readings')}
            className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium ${
              tab === 'readings'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Meter Readings ({readings.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('adjustments')}
            className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium ${
              tab === 'adjustments'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Abnormal Adjustments ({adjustments.filter((a) => a.status === 'Pending').length} Pending)
          </button>
        </div>
      </div>

      {/* Billing Period, Zone, Consumer Name, Account Number & Status Filter Bar */}
      {tab === 'bills' && (
        <div className="no-print grid gap-3 rounded-lg border border-slate-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-6 dark:border-slate-800 dark:bg-slate-900">
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-500">Billing Period</label>
            <input
              type="month"
              value={periodFilter}
              onChange={(e) => setPeriodFilter(e.target.value)}
              className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-500">Zone</label>
            <select
              value={zoneFilter}
              onChange={(e) => setZoneFilter(e.target.value)}
              className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
            >
              <option value="">All Zones</option>
              {zones.map((z) => (
                <option key={z} value={z}>
                  {z}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-500">Consumer Name</label>
            <input
              type="text"
              value={consumerNameFilter}
              onChange={(e) => setConsumerNameFilter(e.target.value)}
              placeholder="Filter by name..."
              className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-500">Account Number</label>
            <input
              type="text"
              value={accountNumberFilter}
              onChange={(e) => setAccountNumberFilter(e.target.value)}
              placeholder="e.g., 01-12-000045"
              className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-500">Payment Status</label>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
            >
              <option value="">All Statuses</option>
              <option value="Unpaid">Unpaid</option>
              <option value="Partially Paid">Partially Paid</option>
              <option value="Paid">Paid</option>
              <option value="Overdue">Overdue</option>
              <option value="Adjusted">Adjusted</option>
              <option value="Cancelled">Cancelled</option>
            </select>
          </div>
          <div className="flex items-end">
            <button
              type="button"
              onClick={resetFilters}
              disabled={!hasFilters}
              className="flex w-full items-center justify-center gap-1.5 rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-300"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset Filters
            </button>
          </div>
        </div>
      )}

      {/* Bills Table */}
      {tab === 'bills' && (
        <div className="no-print overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                  <th className="px-4 py-3 font-semibold">Bill #</th>
                  <th className="px-4 py-3 font-semibold">Consumer &amp; Zone</th>
                  <th className="px-4 py-3 font-semibold">Period &amp; Due Date</th>
                  <th className="px-4 py-3 text-right font-semibold">Prev → Pres</th>
                  <th className="px-4 py-3 text-right font-semibold">Usage</th>
                  <th className="px-4 py-3 text-right font-semibold">Current Bill</th>
                  <th className="px-4 py-3 text-right font-semibold">Arrears</th>
                  <th className="px-4 py-3 text-right font-semibold">Remaining</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {loading && bills.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="px-4 py-8 text-center text-slate-500">
                      Loading bills...
                    </td>
                  </tr>
                ) : bills.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="px-4 py-8 text-center text-slate-500">
                      No water bills match the current filters.
                    </td>
                  </tr>
                ) : (
                  bills.map((b) => {
                    const editable = isBillEditable(b);
                    const hasHistory =
                      b.status === 'Paid' ||
                      b.status === 'Partially Paid' ||
                      b.status === 'Adjusted' ||
                      b.penaltyCents > 0 ||
                      Boolean(b.hasPayments) ||
                      b.amountPaidCents > 0;
                    return (
                      <tr key={b.id}>
                        <td className="px-4 py-3 font-mono font-medium text-slate-900 dark:text-slate-100">
                          {b.billNumber}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-medium text-slate-900 dark:text-slate-100">{b.consumerName}</div>
                          <div className="font-mono text-[11px] text-slate-500">
                            {b.accountNumber} · {b.purokZone || '—'} · {b.consumerType}
                          </div>
                        </td>
                        <td className="px-4 py-3 font-mono text-slate-700 dark:text-slate-300">
                          <div>{b.billingPeriod}</div>
                          <div
                            className={`text-[11px] ${
                              b.status === 'Overdue' ? 'font-semibold text-red-700 dark:text-red-400' : 'text-slate-400'
                            }`}
                          >
                            Due {b.dueDate}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                          {b.previousReading} → {b.presentReading}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-medium tabular-nums">
                          <span className={b.isAbnormalFlagged ? 'text-red-700 dark:text-red-400' : ''}>
                            {b.consumption} m³
                          </span>
                          {b.isAbnormalFlagged && (
                            <div className="text-[10px] font-semibold text-red-700 dark:text-red-400">
                              Abnormal Flag
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                          {formatPeso(b.totalAmountDueCents)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                          {b.previousArrearsCents ? formatPeso(b.previousArrearsCents) : '₱0.00'}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                          {formatPeso(b.remainingBalanceCents)}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`font-medium ${
                              b.status === 'Paid'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : b.status === 'Overdue'
                                ? 'text-red-700 dark:text-red-400'
                                : b.status === 'Adjusted'
                                ? 'text-blue-800 dark:text-blue-400'
                                : 'text-amber-700 dark:text-amber-400'
                            }`}
                          >
                            {b.status}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="flex items-center justify-end gap-2.5">
                            <button
                              type="button"
                              onClick={() => setPrintBill(b)}
                              className="inline-flex items-center gap-1 text-blue-800 hover:underline dark:text-blue-400"
                            >
                              <Printer className="h-3.5 w-3.5" />
                              Print
                            </button>
                            {canUpdateBills && editable && (
                              <button
                                type="button"
                                onClick={() => openEditBillModal(b)}
                                className="inline-flex items-center gap-1 text-slate-700 hover:underline dark:text-slate-300"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                                Edit
                              </button>
                            )}
                            {!editable && canUpdateBills && (
                              <span
                                title="Edit locked due to payment/adjustment history (Forced Delete still available)"
                                className="inline-flex items-center gap-1 text-slate-400"
                              >
                                <Lock className="h-3 w-3" />
                                Locked
                              </span>
                            )}
                            {canUpdateBills && b.status !== 'Paid' && b.status !== 'Cancelled' && (
                              <button
                                type="button"
                                onClick={() => setAdjustBill(b)}
                                className="text-amber-700 hover:underline dark:text-amber-400"
                              >
                                Adjust
                              </button>
                            )}
                            {canDeleteBills && (
                              <button
                                type="button"
                                onClick={() => void handleForceDeleteBill(b)}
                                className="inline-flex items-center gap-1 whitespace-nowrap font-medium text-red-700 hover:underline dark:text-red-400"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                {hasHistory ? 'Force Delete' : 'Delete'}
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Readings History Table */}
      {tab === 'readings' && (
        <div className="no-print overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                  <th className="px-4 py-3 font-semibold">Date</th>
                  <th className="px-4 py-3 font-semibold">Account / Meter</th>
                  <th className="px-4 py-3 font-semibold">Period</th>
                  <th className="px-4 py-3 text-right font-semibold">Prev</th>
                  <th className="px-4 py-3 text-right font-semibold">Present</th>
                  <th className="px-4 py-3 text-right font-semibold">Consumption</th>
                  <th className="px-4 py-3 font-semibold">Reader</th>
                  <th className="px-4 py-3 font-semibold">Remarks</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {readings.map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-3 font-mono">{r.readingDate}</td>
                    <td className="px-4 py-3 font-mono">
                      {r.accountNumber} · {r.meterNumber}
                    </td>
                    <td className="px-4 py-3 font-mono">{r.billingPeriod}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">{r.previousReading}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">{r.presentReading}</td>
                    <td
                      className={`px-4 py-3 text-right font-mono font-semibold tabular-nums ${
                        r.isAbnormal ? 'text-red-700 dark:text-red-400' : ''
                      }`}
                    >
                      {r.consumption} m³
                    </td>
                    <td className="px-4 py-3">{r.readerName}</td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-400">
                      {r.abnormalReason || r.remarks}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Abnormal Consumption Adjustments */}
      {tab === 'adjustments' && (
        <div className="no-print space-y-4">
          {adjustments.length === 0 ? (
            <div className="rounded-lg border border-slate-200 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900">
              No abnormal reading adjustment requests recorded.
            </div>
          ) : (
            adjustments.map((adj) => (
              <div
                key={adj.id}
                className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                        {adj.billNumber}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>Period {adj.billingPeriod}</span>
                      <span aria-hidden="true">·</span>
                      <span>Requested by {adj.requestedByName}</span>
                    </div>
                    <h4 className="mt-1 font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                      {adj.consumerName}
                    </h4>
                    <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                      {adj.reason} {adj.notes ? `— ${adj.notes}` : ''}
                    </p>
                  </div>

                  <div className="text-right">
                    <span
                      className={`text-xs font-semibold ${
                        adj.status === 'Approved'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : adj.status === 'Rejected'
                          ? 'text-red-700 dark:text-red-400'
                          : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {adj.status}
                    </span>
                    {adj.reviewedByName && (
                      <div className="mt-0.5 text-[11px] text-slate-500">
                        Reviewed by {adj.reviewedByName}
                      </div>
                    )}
                  </div>
                </div>

                <div className="mt-4 grid gap-4 border-t border-slate-100 pt-4 text-xs sm:grid-cols-3 dark:border-slate-800">
                  <div>
                    <div className="text-slate-500">Previous 3-Month History</div>
                    <div className="mt-1 font-mono text-slate-800 dark:text-slate-200">
                      {adj.threeMonthHistory.length > 0
                        ? adj.threeMonthHistory.map((h) => `${h.period}: ${h.consumption}m³`).join(' / ')
                        : 'No prior history'}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Original vs. Proposed Usage</div>
                    <div className="mt-1 font-mono font-semibold text-slate-900 dark:text-slate-100">
                      <span className="text-red-700 dark:text-red-400">{adj.originalConsumption} m³</span> →{' '}
                      <span className="text-emerald-700 dark:text-emerald-400">{adj.proposedConsumption} m³</span>
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Original vs. Proposed Charge</div>
                    <div className="mt-1 font-mono font-semibold text-slate-900 dark:text-slate-100">
                      <span className="text-red-700 dark:text-red-400">{formatPeso(adj.originalChargeCents)}</span> →{' '}
                      <span className="text-emerald-700 dark:text-emerald-400">{formatPeso(adj.proposedChargeCents)}</span>
                    </div>
                  </div>
                </div>

                {adj.status === 'Pending' && canApproveAdjustments && (
                  <div className="mt-4 flex justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => setReviewAction({ adj, decision: 'Rejected' })}
                      className="rounded-md border border-red-300 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 dark:border-red-900 dark:text-red-300"
                    >
                      Reject Adjustment
                    </button>
                    <button
                      type="button"
                      onClick={() => setReviewAction({ adj, decision: 'Approved' })}
                      className="flex items-center gap-1.5 rounded-md bg-emerald-700 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-emerald-800"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Approve 3-Month Average
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* Modal-Based Add / Edit Bill & Meter Reading */}
      {showBillModal && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <form
            onSubmit={handleSaveBill}
            className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-lg border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Gauge className="h-4 w-4 text-blue-800 dark:text-blue-400" />
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                  {editingBill
                    ? `Edit Unpaid Water Bill (${editingBill.billNumber})`
                    : 'Record Meter Reading & Create Water Bill'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowBillModal(false)}
                className="rounded p-1 text-slate-400 hover:text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Active Consumer</label>
                {editingBill ? (
                  <div className="mt-1 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium dark:border-slate-800 dark:bg-slate-950">
                    {editingBill.accountNumber} — {editingBill.consumerName} ({editingBill.consumerType})
                  </div>
                ) : (
                  <select
                    required
                    value={selectedConsumerId}
                    onChange={(e) => handleConsumerSelect(e.target.value)}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="">Select consumer...</option>
                    {consumers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.accountNumber} — {c.firstName} {c.lastName} ({c.meterNumber}, {c.consumerType})
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Billing Period</label>
                <input
                  type="month"
                  required
                  value={billingPeriod}
                  onChange={(e) => setBillingPeriod(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Reading Date</label>
                <input
                  type="date"
                  required
                  value={readingDate}
                  onChange={(e) => handleReadingDateChange(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Previous Reading (m³)
                </label>
                <input
                  type="number"
                  required
                  min={0}
                  value={previousReading}
                  onChange={(e) => setPreviousReading(Number(e.target.value))}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Present Reading (m³)
                </label>
                <input
                  type="number"
                  required
                  min={0}
                  value={presentReading}
                  onChange={(e) => setPresentReading(e.target.value)}
                  placeholder="Enter meter reading"
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Due Date</label>
                <input
                  type="date"
                  required
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Additional Charges (₱)
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={additionalChargesPesos}
                  onChange={(e) => setAdditionalChargesPesos(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>

              <div className="sm:col-span-2 lg:col-span-3">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Reader Remarks</label>
                <input
                  type="text"
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  placeholder="Notes on meter condition, suspected leak, or access..."
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>

              <div className="flex items-end pb-1">
                <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={isRolloverOrCorrection}
                    onChange={(e) => setIsRolloverOrCorrection(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  Authorized Meter Rollover
                </label>
              </div>
            </div>

            {/* Real-Time Consumption, Tariff & Arrears Breakdown */}
            <div className="mt-5 rounded-lg border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2 text-xs dark:border-slate-800">
                <span className="font-display font-semibold text-slate-900 dark:text-slate-100">
                  Live Bill &amp; Arrears Computation
                </span>
                {effectiveRate && (
                  <span className="font-mono text-[11px] text-slate-500">
                    Tariff: Min {effectiveRate.minimumCubicMeters}m³ = {formatPeso(effectiveRate.minimumChargeCents)} · Excess {formatPeso(effectiveRate.excessRatePerCubicCents)}/m³
                  </span>
                )}
              </div>

              <div className="mt-3 grid gap-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <div className="text-slate-500">Calculated Consumption</div>
                  <div className="mt-0.5 font-mono text-sm font-bold tabular-nums text-slate-900 dark:text-slate-100">
                    {calculatedConsumption} m³
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Current Water Bill</div>
                  <div className="mt-0.5 font-mono text-sm font-bold tabular-nums text-slate-900 dark:text-slate-100">
                    {formatPeso(liveCurrentBillTotalCents)}
                  </div>
                  <div className="font-mono text-[11px] text-slate-500">
                    {hasPresentReading
                      ? `Min ${formatPeso(liveWaterCharge.minimumChargeCents)} + Excess ${formatPeso(liveWaterCharge.excessChargeCents)}`
                      : 'Enter present reading to compute'}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">
                    Previous Arrears ({previousOpenBills.length} open bill{previousOpenBills.length === 1 ? '' : 's'})
                  </div>
                  <div
                    className={`mt-0.5 font-mono text-sm font-bold tabular-nums ${
                      livePreviousArrearsCents > 0
                        ? 'text-red-700 dark:text-red-400'
                        : 'text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {formatPeso(livePreviousArrearsCents)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Total Amount Payable</div>
                  <div className="mt-0.5 font-mono text-base font-bold tabular-nums text-blue-900 dark:text-blue-400">
                    {formatPeso(liveTotalPayableWithArrearsCents)}
                  </div>
                  <div className="text-[11px] text-slate-500">Includes previous arrears</div>
                </div>
              </div>
            </div>

            <div className="mt-6 flex justify-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setShowBillModal(false)}
                className="rounded-md border border-slate-300 px-3.5 py-1.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingBill}
                className="rounded-md bg-blue-900 px-4 py-1.5 text-xs font-medium text-white hover:bg-blue-950 disabled:opacity-50"
              >
                {savingBill ? 'Saving...' : editingBill ? 'Save Bill Changes' : 'Save Reading & Generate Bill'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Request Adjustment Modal */}
      {adjustBill && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <form
            onSubmit={handleSubmitAdjustment}
            className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-5 w-5 text-amber-600" />
                <h3 className="font-display text-base font-semibold">
                  Request Abnormal Reading Adjustment
                </h3>
              </div>
              <button type="button" onClick={() => setAdjustBill(null)} className="text-slate-400">
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">
              Bill <span className="font-mono font-semibold">{adjustBill.billNumber}</span> ({adjustBill.consumerName})
              recorded <span className="font-mono font-semibold">{adjustBill.consumption} m³</span> (
              {formatPeso(adjustBill.totalAmountDueCents)}). The system will automatically calculate the previous
              3-month average as the proposed adjusted consumption for Manager/Admin approval.
            </p>
            <div className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-medium">Reason for Adjustment</label>
                <input
                  type="text"
                  required
                  value={adjReason}
                  onChange={(e) => setAdjReason(e.target.value)}
                  placeholder="e.g., Unnoticed underground pipe leak verified"
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium">Supporting Inspection Notes</label>
                <textarea
                  rows={3}
                  value={adjNotes}
                  onChange={(e) => setAdjNotes(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAdjustBill(null)}
                className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium dark:border-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-md bg-blue-900 px-4 py-1.5 text-xs font-medium text-white hover:bg-blue-950"
              >
                Submit for Approval
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Printable Bill Modal */}
      {printBill && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-lg rounded-lg border border-slate-200 bg-white p-6 text-slate-900 shadow-xl">
            <div className="border-b border-slate-300 pb-4 text-center">
              <h3 className="font-display text-base font-bold uppercase tracking-wide">
                {settings.providerName}
              </h3>
              <p className="text-xs text-slate-600">{settings.providerAddress}</p>
              <p className="mt-1 text-xs font-semibold tracking-wider text-blue-900 uppercase">
                Official Water Billing Statement
              </p>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2 text-xs">
              <div>
                <span className="text-slate-500">Bill Number:</span>{' '}
                <span className="font-mono font-semibold">{printBill.billNumber}</span>
              </div>
              <div className="text-right">
                <span className="text-slate-500">Billing Period:</span>{' '}
                <span className="font-mono font-semibold">{printBill.billingPeriod}</span>
              </div>
              <div>
                <span className="text-slate-500">Account #:</span>{' '}
                <span className="font-mono">{printBill.accountNumber}</span>
              </div>
              <div className="text-right">
                <span className="text-slate-500">Meter #:</span>{' '}
                <span className="font-mono">{printBill.meterNumber}</span>
              </div>
              <div className="col-span-2">
                <span className="text-slate-500">Consumer:</span>{' '}
                <span className="font-semibold">{printBill.consumerName}</span> ({printBill.consumerType})
              </div>
              <div>
                <span className="text-slate-500">Reading Date:</span>{' '}
                <span className="font-mono">{printBill.readingDate}</span>
              </div>
              <div className="text-right">
                <span className="text-slate-500">Due Date:</span>{' '}
                <span className="font-mono font-semibold">{printBill.dueDate}</span>
              </div>
            </div>

            <div className="mt-4 border-y border-slate-200 py-3 text-xs">
              <div className="flex justify-between py-1">
                <span>Previous Reading</span>
                <span className="font-mono tabular-nums">{printBill.previousReading} m³</span>
              </div>
              <div className="flex justify-between py-1">
                <span>Present Reading</span>
                <span className="font-mono tabular-nums">{printBill.presentReading} m³</span>
              </div>
              <div className="flex justify-between py-1 font-semibold">
                <span>Total Consumption</span>
                <span className="font-mono tabular-nums">{printBill.consumption} m³</span>
              </div>
              <div className="mt-2 border-t border-slate-100 pt-2">
                <div className="flex justify-between py-1">
                  <span>Minimum Charge (first {printBill.rateSnapshot.minimumCubicMeters} m³)</span>
                  <span className="font-mono tabular-nums">{formatPeso(printBill.minimumChargeCents)}</span>
                </div>
                <div className="flex justify-between py-1">
                  <span>
                    Excess Charge ({Math.max(0, printBill.consumption - printBill.rateSnapshot.minimumCubicMeters)} m³ ×{' '}
                    {formatPeso(printBill.rateSnapshot.excessRatePerCubicCents)})
                  </span>
                  <span className="font-mono tabular-nums">{formatPeso(printBill.excessChargeCents)}</span>
                </div>
                {printBill.additionalChargesCents > 0 && (
                  <div className="flex justify-between py-1">
                    <span>Additional Charges</span>
                    <span className="font-mono tabular-nums">{formatPeso(printBill.additionalChargesCents)}</span>
                  </div>
                )}
                {printBill.penaltyCents > 0 && (
                  <div className="flex justify-between py-1 text-red-700">
                    <span>Overdue Penalty</span>
                    <span className="font-mono tabular-nums">{formatPeso(printBill.penaltyCents)}</span>
                  </div>
                )}
                {printBill.adjustmentDeltaCents !== 0 && (
                  <div className="flex justify-between py-1 text-blue-800">
                    <span>Approved Adjustment</span>
                    <span className="font-mono tabular-nums">{formatPeso(printBill.adjustmentDeltaCents)}</span>
                  </div>
                )}
                {(printBill.previousArrearsCents || 0) > 0 && (
                  <div className="flex justify-between py-1 text-red-700">
                    <span>Previous Unpaid Arrears</span>
                    <span className="font-mono tabular-nums">
                      {formatPeso(printBill.previousArrearsCents || 0)}
                    </span>
                  </div>
                )}
              </div>
            </div>

            <div className="mt-3 space-y-1 text-sm">
              <div className="flex justify-between font-bold">
                <span>Current Bill Amount Due</span>
                <span className="font-mono tabular-nums">{formatPeso(printBill.totalAmountDueCents)}</span>
              </div>
              {(printBill.previousArrearsCents || 0) > 0 && (
                <div className="flex justify-between text-xs font-semibold text-red-700">
                  <span>Total Amount Payable (Incl. Arrears)</span>
                  <span className="font-mono tabular-nums">
                    {formatPeso(printBill.remainingBalanceCents + (printBill.previousArrearsCents || 0))}
                  </span>
                </div>
              )}
              <div className="flex justify-between text-xs text-slate-600">
                <span>Amount Paid (Current Bill)</span>
                <span className="font-mono tabular-nums">{formatPeso(printBill.amountPaidCents)}</span>
              </div>
              <div className="flex justify-between font-semibold text-blue-900">
                <span>Remaining Current Balance</span>
                <span className="font-mono tabular-nums">{formatPeso(printBill.remainingBalanceCents)}</span>
              </div>
            </div>

            <div className="no-print mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPrintBill(null)}
                className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="flex items-center gap-1.5 rounded-md bg-blue-900 px-4 py-1.5 text-xs font-medium text-white hover:bg-blue-950"
              >
                <Printer className="h-3.5 w-3.5" />
                Print Statement
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(reviewAction)}
        title={
          reviewAction?.decision === 'Approved'
            ? 'Approve 3-Month Average Adjustment'
            : 'Reject Adjustment Request'
        }
        description={
          reviewAction
            ? `Review adjustment for ${reviewAction.adj.billNumber} (${reviewAction.adj.consumerName}): Original ${formatPeso(
                reviewAction.adj.originalChargeCents
              )} vs Proposed ${formatPeso(reviewAction.adj.proposedChargeCents)}. Original reading and computation remain preserved in adjustment history.`
            : ''
        }
        confirmLabel={reviewAction?.decision === 'Approved' ? 'Approve Adjustment' : 'Reject Adjustment'}
        destructive={reviewAction?.decision === 'Rejected'}
        requireReason
        reasonLabel="Approval / Review Notes"
        reasonValue={reviewNotes}
        onReasonChange={setReviewNotes}
        onConfirm={() => void handleReviewAdjustment()}
        onCancel={() => {
          setReviewAction(null);
          setReviewNotes('');
        }}
      />
    </div>
  );
};
