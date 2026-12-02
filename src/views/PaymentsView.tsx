import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CreditCard, Printer, RotateCcw, Search, UserCheck, X } from 'lucide-react';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import { apiRequest } from '../lib/api.ts';
import { showErrorAlert, showSuccessToast } from '../lib/swal.ts';
import { formatPeso, hasActionPermission, STANDARD_ZONES, toCents } from '../shared/permissions.ts';
import type {
  BillRecord,
  ConsumerRecord,
  PaymentMethod,
  PaymentRecord,
  SystemSettings,
  UserRecord,
} from '../shared/types.ts';

interface EnrichedConsumer extends ConsumerRecord {
  outstandingBillCents: number;
  unpaidInstallationsCents: number;
  unpaidReconnectionCents?: number;
  unpaidMonthsCount?: number;
  unpaidMonths?: string[];
  isDisconnectionCandidate?: boolean;
  totalPayableCents: number;
}

interface PaymentsViewProps {
  user: UserRecord;
  settings: SystemSettings;
  refreshTrigger: number;
}

export const PaymentsView: React.FC<PaymentsViewProps> = ({ user, settings, refreshTrigger }) => {
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [consumers, setConsumers] = useState<EnrichedConsumer[]>([]);
  const [bills, setBills] = useState<BillRecord[]>([]);
  const [loading, setLoading] = useState(true);

  // Consumer Search, Zone Filter & Selection Table
  const [consumerSearch, setConsumerSearch] = useState('');
  const [zoneFilter, setZoneFilter] = useState('');
  const [zones, setZones] = useState<string[]>([...STANDARD_ZONES]);
  const [selectedConsumerId, setSelectedConsumerId] = useState('');
  const [billViewFilter, setBillViewFilter] = useState<'all' | 'open'>('all');
  const [receiptSearch, setReceiptSearch] = useState('');

  // Modal Payment Processing (Requirement #4)
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [targetBill, setTargetBill] = useState<BillRecord | null>(null);
  const [cashTenderedPesos, setCashTenderedPesos] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('Cash');
  const [providerReference, setProviderReference] = useState('');
  const [includeInstallations, setIncludeInstallations] = useState(true);
  const [includeReconnection, setIncludeReconnection] = useState(true);
  const [allowAdvanceCredit, setAllowAdvanceCredit] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Printable Receipt Modal
  const [receipt, setReceipt] = useState<PaymentRecord | null>(null);

  // Void Payment Dialog
  const [voidTarget, setVoidTarget] = useState<PaymentRecord | null>(null);
  const [voidReason, setVoidReason] = useState('');

  const canCreatePayment = hasActionPermission(user, 'payments', 'create');
  const canVoidPayment = hasActionPermission(user, 'payments', 'void');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [payRes, conRes, billRes] = await Promise.all([
        apiRequest<{ payments: PaymentRecord[] }>('/api/payments'),
        apiRequest<{ consumers: EnrichedConsumer[]; zones: string[] }>('/api/consumers'),
        apiRequest<{ bills: BillRecord[] }>('/api/bills'),
      ]);
      setPayments(payRes.payments);
      setConsumers(conRes.consumers);
      setZones(Array.from(new Set([...STANDARD_ZONES, ...(conRes.zones || [])])));
      setBills(billRes.bills);
    } catch (err) {
      await showErrorAlert(
        'Load Error',
        err instanceof Error ? err.message : 'Unable to load payment records.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshTrigger]);

  const filteredConsumers = useMemo(() => {
    const q = consumerSearch.trim().toLowerCase();
    return consumers.filter((c) => {
      if (zoneFilter && c.purokZone !== zoneFilter) return false;
      if (!q) return true;
      const fullName = `${c.firstName} ${c.middleName || ''} ${c.lastName}`.toLowerCase();
      return (
        fullName.includes(q) ||
        c.accountNumber.toLowerCase().includes(q) ||
        c.meterNumber.toLowerCase().includes(q) ||
        c.purokZone.toLowerCase().includes(q)
      );
    });
  }, [consumers, consumerSearch, zoneFilter]);

  const selectedConsumer = useMemo(
    () => consumers.find((c) => c.id === selectedConsumerId) || null,
    [consumers, selectedConsumerId]
  );

  // Strictly scoped to the selected consumer ONLY
  const selectedConsumerBills = useMemo(() => {
    if (!selectedConsumerId) return [];
    const list = bills
      .filter((b) => b.consumerId === selectedConsumerId)
      .sort((a, b) => b.billingPeriod.localeCompare(a.billingPeriod));
    if (billViewFilter === 'open') {
      return list.filter((b) => b.status !== 'Cancelled' && b.remainingBalanceCents > 0);
    }
    return list;
  }, [bills, selectedConsumerId, billViewFilter]);

  const selectedConsumerOpenBillsCount = useMemo(() => {
    if (!selectedConsumerId) return 0;
    return bills.filter(
      (b) => b.consumerId === selectedConsumerId && b.status !== 'Cancelled' && b.remainingBalanceCents > 0
    ).length;
  }, [bills, selectedConsumerId]);

  const selectedConsumerPayments = useMemo(() => {
    if (!selectedConsumerId) return [];
    const q = receiptSearch.trim().toLowerCase();
    return payments.filter((p) => {
      if (p.consumerId !== selectedConsumerId) return false;
      if (!q) return true;
      return (
        p.receiptNumber.toLowerCase().includes(q) ||
        p.method.toLowerCase().includes(q) ||
        (p.providerReference || '').toLowerCase().includes(q)
      );
    });
  }, [payments, selectedConsumerId, receiptSearch]);

  const cashChangeSummary = useMemo(() => {
    const reconnectionFeeDueCents =
      includeReconnection && selectedConsumer ? selectedConsumer.unpaidReconnectionCents || 0 : 0;
    const baseDueCents = targetBill
      ? targetBill.remainingBalanceCents + reconnectionFeeDueCents
      : selectedConsumer
      ? selectedConsumer.outstandingBillCents +
        (includeInstallations ? selectedConsumer.unpaidInstallationsCents : 0) +
        reconnectionFeeDueCents
      : 0;
    const hasTenderedInput =
      method === 'Cash' &&
      cashTenderedPesos.trim() !== '' &&
      !Number.isNaN(Number(cashTenderedPesos));
    const parsedTenderedCents = hasTenderedInput
      ? Math.max(0, toCents(Number(cashTenderedPesos)))
      : 0;
    const paymentAmountCents =
      baseDueCents > 0
        ? baseDueCents
        : allowAdvanceCredit && method === 'Cash' && hasTenderedInput
        ? parsedTenderedCents
        : 0;
    const cashTenderedCents = hasTenderedInput ? parsedTenderedCents : paymentAmountCents;
    const diffCents = cashTenderedCents - paymentAmountCents;
    return {
      reconnectionFeeDueCents,
      paymentAmountCents,
      hasTenderedInput,
      cashTenderedCents,
      changeCents: Math.max(0, diffCents),
      shortfallCents: diffCents < 0 ? Math.abs(diffCents) : 0,
    };
  }, [
    targetBill,
    selectedConsumer,
    includeInstallations,
    includeReconnection,
    allowAdvanceCredit,
    cashTenderedPesos,
    method,
  ]);

  const openPaymentModal = (billForTarget?: BillRecord | null) => {
    if (!selectedConsumer) return;
    setTargetBill(billForTarget || null);
    const hasReconnectionDue =
      selectedConsumer.accountStatus === 'Disconnected' ||
      (selectedConsumer.unpaidReconnectionCents || 0) > 0;
    if (billForTarget) {
      setIncludeInstallations(false);
      setIncludeReconnection(hasReconnectionDue);
    } else {
      setIncludeInstallations(true);
      setIncludeReconnection(true);
    }
    setCashTenderedPesos('');
    setMethod('Cash');
    setProviderReference('');
    setAllowAdvanceCredit(false);
    setShowPaymentModal(true);
  };

  const handleProcessPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedConsumerId) return;
    if (cashChangeSummary.paymentAmountCents <= 0) {
      await showErrorAlert(
        'No Payable Balance',
        'There is no outstanding amount selected to pay.'
      );
      return;
    }
    if (method === 'Cash' && cashChangeSummary.hasTenderedInput && cashChangeSummary.shortfallCents > 0) {
      await showErrorAlert(
        'Insufficient Cash Tendered',
        `Cash received (${formatPeso(cashChangeSummary.cashTenderedCents)}) is short by ${formatPeso(cashChangeSummary.shortfallCents)} for a ${formatPeso(cashChangeSummary.paymentAmountCents)} payment.`
      );
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiRequest<{ payment: PaymentRecord }>('/api/payments', {
        method: 'POST',
        body: JSON.stringify({
          consumerId: selectedConsumerId,
          amountPesos: Number((cashChangeSummary.paymentAmountCents / 100).toFixed(2)),
          cashTenderedPesos:
            method === 'Cash' && cashChangeSummary.hasTenderedInput
              ? Number(cashTenderedPesos)
              : undefined,
          method,
          providerReference: providerReference.trim() || undefined,
          targetBillIds: targetBill ? [targetBill.id] : undefined,
          includeInstallations,
          includeReconnection,
          allowAdvanceCredit,
        }),
      });
      setShowPaymentModal(false);
      setTargetBill(null);
      setProviderReference('');
      setCashTenderedPesos('');
      await load();
      setReceipt(res.payment);
      const changeNote =
        res.payment.method === 'Cash' && (res.payment.changeCents || 0) > 0
          ? ` Change: ${formatPeso(res.payment.changeCents!)}.`
          : '';
      await showSuccessToast(
        'Payment Posted',
        `Receipt ${res.payment.receiptNumber} issued for ${formatPeso(res.payment.amountCents)}.${changeNote}`
      );
    } catch (err) {
      await showErrorAlert(
        'Payment Failed',
        err instanceof Error ? err.message : 'Payment processing failed.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleVoidConfirm = async () => {
    if (!voidTarget) return;
    try {
      await apiRequest(`/api/payments/${voidTarget.id}/void`, {
        method: 'POST',
        body: JSON.stringify({ reason: voidReason }),
      });
      setVoidTarget(null);
      setVoidReason('');
      await load();
      await showSuccessToast('Payment Voided', 'Reversal posted to Consumer Ledger and Accounting.');
    } catch (err) {
      await showErrorAlert(
        'Void Failed',
        err instanceof Error ? err.message : 'Failed to void payment.'
      );
    }
  };

  return (
    <div className="space-y-6">
      <div className="no-print flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
            Payment Collection &amp; Official Receipts
          </h2>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Select a consumer account to inspect their billing details and process payment via modal
          </p>
        </div>

        {selectedConsumer && canCreatePayment && (
          <button
            type="button"
            onClick={() => openPaymentModal(null)}
            className="flex items-center gap-2 whitespace-nowrap rounded-md bg-blue-900 px-4 py-2 text-xs font-medium text-white hover:bg-blue-950"
          >
            <CreditCard className="h-3.5 w-3.5" />
            Process Payment
          </button>
        )}
      </div>

      {/* Consumer Selection Table with Search & Zone Filtration */}
      <section className="no-print overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="border-b border-slate-200 p-4 dark:border-slate-800">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Select Consumer Account ({filteredConsumers.length})
            </h3>
            {(selectedConsumerId || consumerSearch || zoneFilter) && (
              <button
                type="button"
                onClick={() => {
                  setSelectedConsumerId('');
                  setConsumerSearch('');
                  setZoneFilter('');
                  setReceiptSearch('');
                }}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
              >
                <RotateCcw className="h-3 w-3" />
                Reset / Clear Selection
              </button>
            )}
          </div>

          <div className="mt-3 grid gap-3 sm:grid-cols-12">
            <div className="sm:col-span-7">
              <div className="relative">
                <Search className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={consumerSearch}
                  onChange={(e) => setConsumerSearch(e.target.value)}
                  placeholder="Search consumer name, account #, or meter #..."
                  className="w-full rounded-md border border-slate-300 bg-white py-2 pr-3 pl-8 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
            </div>

            <div className="sm:col-span-5">
              <select
                value={zoneFilter}
                onChange={(e) => setZoneFilter(e.target.value)}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="">All Zones ({zones.length})</option>
                {zones.map((z) => (
                  <option key={z} value={z}>
                    {z}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        <div className="max-h-60 overflow-x-auto overflow-y-auto">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 z-10">
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                <th className="px-4 py-2.5 font-semibold">Account #</th>
                <th className="px-4 py-2.5 font-semibold">Consumer Name</th>
                <th className="px-4 py-2.5 font-semibold">Zone</th>
                <th className="px-4 py-2.5 font-semibold">Type</th>
                <th className="px-4 py-2.5 font-semibold">Meter #</th>
                <th className="px-4 py-2.5 text-right font-semibold">Total Payable</th>
                <th className="px-4 py-2.5 text-right font-semibold">Select</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loading && consumers.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-6 text-center text-slate-500">
                    Loading consumers...
                  </td>
                </tr>
              ) : filteredConsumers.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-6 text-center text-slate-500">
                    No consumer accounts match your search or zone filter.
                  </td>
                </tr>
              ) : (
                filteredConsumers.map((c) => {
                  const isSelected = c.id === selectedConsumerId;
                  return (
                    <tr
                      key={c.id}
                      onClick={() => setSelectedConsumerId(c.id)}
                      className={`cursor-pointer ${
                        isSelected ? '!bg-blue-50/90 dark:!bg-blue-950/50' : ''
                      }`}
                    >
                      <td className="px-4 py-2 font-mono font-semibold text-blue-800 dark:text-blue-400">
                        {c.accountNumber}
                      </td>
                      <td className="px-4 py-2 font-medium text-slate-900 dark:text-slate-100">
                        <div>
                          {c.firstName} {c.middleName ? `${c.middleName} ` : ''}
                          {c.lastName}
                        </div>
                        {c.accountStatus === 'Disconnected' && (
                          <div className="text-[11px] font-semibold text-red-700 dark:text-red-400">
                            Disconnected (+{formatPeso(c.unpaidReconnectionCents || settings.reconnectionFeeCents || 20000)} fee)
                          </div>
                        )}
                        {c.isDisconnectionCandidate && (
                          <div className="text-[11px] font-medium text-amber-700 dark:text-amber-400">
                            Disconnection Candidate ({c.unpaidMonthsCount} unpaid mos)
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-2">{c.purokZone}</td>
                      <td className="px-4 py-2">{c.consumerType}</td>
                      <td className="px-4 py-2 font-mono text-slate-600 dark:text-slate-400">
                        {c.meterNumber}
                      </td>
                      <td
                        className={`px-4 py-2 text-right font-mono font-semibold tabular-nums ${
                          c.totalPayableCents > 0
                            ? 'text-red-700 dark:text-red-400'
                            : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        {formatPeso(c.totalPayableCents)}
                      </td>
                      <td className="px-4 py-2 text-right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedConsumerId(c.id);
                          }}
                          className={`rounded px-2.5 py-1 text-[11px] font-medium ${
                            isSelected
                              ? 'bg-blue-900 text-white'
                              : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                          }`}
                        >
                          {isSelected ? 'Selected' : 'Select'}
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Empty State when NO consumer is selected (do NOT show other consumers' bills) */}
      {!selectedConsumer ? (
        <div className="no-print rounded-lg border border-slate-200 bg-white px-6 py-14 text-center dark:border-slate-800 dark:bg-slate-900">
          <UserCheck className="mx-auto h-9 w-9 text-slate-400" />
          <h3 className="mt-3 font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
            No Consumer Account Selected
          </h3>
          <p className="mx-auto mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
            Search and select a consumer account above to view only their water bills, balances, and payment receipt history.
          </p>
        </div>
      ) : (
        <>
          {/* Selected Consumer Billing Summary */}
          <section className="no-print rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800">
              <div>
                <div className="font-mono text-xs font-semibold text-blue-800 dark:text-blue-400">
                  {selectedConsumer.accountNumber} · {selectedConsumer.purokZone} ·{' '}
                  {selectedConsumer.consumerType}
                </div>
                <h3 className="mt-1 font-display text-lg font-bold text-slate-900 dark:text-slate-100">
                  {selectedConsumer.firstName}{' '}
                  {selectedConsumer.middleName ? `${selectedConsumer.middleName} ` : ''}
                  {selectedConsumer.lastName}
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Meter: <span className="font-mono">{selectedConsumer.meterNumber}</span> · Status:{' '}
                  <span className="font-medium text-slate-700 dark:text-slate-200">
                    {selectedConsumer.accountStatus}
                  </span>{' '}
                  · {selectedConsumer.address}
                </p>
              </div>

              {canCreatePayment && (
                <button
                  type="button"
                  onClick={() => openPaymentModal(null)}
                  className="flex items-center gap-2 whitespace-nowrap rounded-md bg-blue-900 px-4 py-2 text-xs font-medium text-white hover:bg-blue-950"
                >
                  <CreditCard className="h-3.5 w-3.5" />
                  Process Payment
                </button>
              )}
            </div>

            {selectedConsumer.accountStatus === 'Disconnected' && (selectedConsumer.unpaidReconnectionCents || 0) > 0 && (
              <div className="mt-3 rounded-md border border-red-300 bg-red-50 px-3.5 py-2.5 text-xs text-red-900 dark:border-red-900 dark:bg-red-950/30 dark:text-red-200">
                <span className="font-semibold">Disconnected Account Detected:</span> A reconnection fee of{' '}
                <span className="font-mono font-bold">
                  {formatPeso(selectedConsumer.unpaidReconnectionCents || settings.reconnectionFeeCents || 20000)}
                </span>{' '}
                is automatically added to this consumer&apos;s total payable.
              </div>
            )}

            <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
              <div>
                <div className="text-xs text-slate-500">Outstanding Water Bills ({selectedConsumerOpenBillsCount})</div>
                <div className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-900 dark:text-slate-100">
                  {formatPeso(selectedConsumer.outstandingBillCents)}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Unpaid Installation Fees</div>
                <div className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-900 dark:text-slate-100">
                  {formatPeso(selectedConsumer.unpaidInstallationsCents)}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Reconnection Fee</div>
                <div
                  className={`mt-1 font-mono text-lg font-bold tabular-nums ${
                    (selectedConsumer.unpaidReconnectionCents || 0) > 0
                      ? 'text-red-700 dark:text-red-400'
                      : 'text-slate-900 dark:text-slate-100'
                  }`}
                >
                  {formatPeso(selectedConsumer.unpaidReconnectionCents || 0)}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Advance Credit Balance</div>
                <div className="mt-1 font-mono text-lg font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                  {formatPeso(selectedConsumer.creditBalanceCents)}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Total Amount Payable</div>
                <div
                  className={`mt-1 font-mono text-lg font-bold tabular-nums ${
                    selectedConsumer.totalPayableCents > 0
                      ? 'text-red-700 dark:text-red-400'
                      : 'text-emerald-700 dark:text-emerald-400'
                  }`}
                >
                  {formatPeso(selectedConsumer.totalPayableCents)}
                </div>
              </div>
            </div>
          </section>

          {/* Selected Consumer's Billing Details ONLY */}
          <section className="no-print space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Billing Details for {selectedConsumer.firstName} {selectedConsumer.lastName} (
                {selectedConsumerBills.length})
              </h3>
              <div className="flex items-center gap-1 rounded-lg bg-slate-200/70 p-1 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setBillViewFilter('all')}
                  className={`rounded-md px-3 py-1 text-xs font-medium ${
                    billViewFilter === 'all'
                      ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  All Bills
                </button>
                <button
                  type="button"
                  onClick={() => setBillViewFilter('open')}
                  className={`rounded-md px-3 py-1 text-xs font-medium ${
                    billViewFilter === 'open'
                      ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Open / Unpaid ({selectedConsumerOpenBillsCount})
                </button>
              </div>
            </div>

            <div className="overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                      <th className="px-4 py-3 font-semibold">Bill #</th>
                      <th className="px-4 py-3 font-semibold">Billing Period</th>
                      <th className="px-4 py-3 font-semibold">Due Date</th>
                      <th className="px-4 py-3 text-right font-semibold">Consumption</th>
                      <th className="px-4 py-3 text-right font-semibold">Total Due</th>
                      <th className="px-4 py-3 text-right font-semibold">Paid</th>
                      <th className="px-4 py-3 text-right font-semibold">Remaining Balance</th>
                      <th className="px-4 py-3 font-semibold">Status</th>
                      <th className="px-4 py-3 text-right font-semibold">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {loading && bills.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="px-4 py-8 text-center text-slate-500">
                          Loading consumer billing details...
                        </td>
                      </tr>
                    ) : selectedConsumerBills.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="px-4 py-8 text-center text-slate-500">
                          No {billViewFilter === 'open' ? 'open ' : ''}water bills found for this consumer.
                        </td>
                      </tr>
                    ) : (
                      selectedConsumerBills.map((b) => (
                        <tr key={b.id}>
                          <td className="px-4 py-3 font-mono font-semibold text-slate-900 dark:text-slate-100">
                            {b.billNumber}
                          </td>
                          <td className="px-4 py-3 font-mono">{b.billingPeriod}</td>
                          <td className="px-4 py-3 font-mono">{b.dueDate}</td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums">{b.consumption} m³</td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums">
                            {formatPeso(b.totalAmountDueCents)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                            {formatPeso(b.amountPaidCents)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums">
                            {formatPeso(b.remainingBalanceCents)}
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={`font-medium ${
                                b.status === 'Paid'
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : b.status === 'Overdue'
                                  ? 'text-red-700 dark:text-red-400'
                                  : 'text-amber-700 dark:text-amber-400'
                              }`}
                            >
                              {b.status}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right">
                            {canCreatePayment && b.status !== 'Cancelled' && b.remainingBalanceCents > 0 ? (
                              <button
                                type="button"
                                onClick={() => openPaymentModal(b)}
                                className="inline-flex items-center gap-1 rounded bg-blue-900 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-blue-950"
                              >
                                <CreditCard className="h-3 w-3" />
                                Pay
                              </button>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </section>

          {/* Selected Consumer's Payment & Receipt History ONLY */}
          <section className="no-print space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Receipt History for {selectedConsumer.firstName} {selectedConsumer.lastName} (
                {selectedConsumerPayments.length})
              </h3>
              <div className="relative">
                <Search className="pointer-events-none absolute top-2 left-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={receiptSearch}
                  onChange={(e) => setReceiptSearch(e.target.value)}
                  placeholder="Filter receipt #, method, ref #..."
                  className="rounded-md border border-slate-300 bg-white py-1.5 pr-3 pl-8 text-xs dark:border-slate-700 dark:bg-slate-900"
                />
              </div>
            </div>

            <div className="overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                      <th className="px-4 py-3 font-semibold">Receipt #</th>
                      <th className="px-4 py-3 font-semibold">Date &amp; Time</th>
                      <th className="px-4 py-3 font-semibold">Method / Ref</th>
                      <th className="px-4 py-3 font-semibold">Allocations</th>
                      <th className="px-4 py-3 text-right font-semibold">Paid</th>
                      <th className="px-4 py-3 font-semibold">Status</th>
                      <th className="px-4 py-3 text-right font-semibold">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {selectedConsumerPayments.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                          No payment receipts recorded for this consumer yet.
                        </td>
                      </tr>
                    ) : (
                      selectedConsumerPayments.map((p) => (
                        <tr key={p.id}>
                          <td className="px-4 py-3 font-mono font-semibold text-slate-900 dark:text-slate-100">
                            {p.receiptNumber}
                          </td>
                          <td className="px-4 py-3 font-mono text-slate-600 dark:text-slate-400">
                            {new Date(p.paymentDate).toLocaleString()}
                          </td>
                          <td className="px-4 py-3">
                            <div>{p.method}</div>
                            {p.providerReference && (
                              <div className="font-mono text-[11px] text-slate-500">{p.providerReference}</div>
                            )}
                          </td>
                          <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                            {p.allocations.map((a) => `${a.label}: ${formatPeso(a.amountCents)}`).join(' · ')}
                          </td>
                          <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                            <div>{formatPeso(p.amountCents)}</div>
                            {p.method === 'Cash' && (p.changeCents || 0) > 0 && (
                              <div className="text-[11px] font-normal text-slate-500">
                                Tendered {formatPeso(p.cashTenderedCents || p.amountCents)} · Change{' '}
                                {formatPeso(p.changeCents || 0)}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={`font-medium ${
                                p.status === 'Confirmed'
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-red-700 dark:text-red-400'
                              }`}
                            >
                              {p.status}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="flex items-center justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setReceipt(p)}
                                className="inline-flex items-center gap-1 text-blue-800 hover:underline dark:text-blue-400"
                              >
                                <Printer className="h-3.5 w-3.5" />
                                Receipt
                              </button>
                              {canVoidPayment && p.status === 'Confirmed' && (
                                <button
                                  type="button"
                                  onClick={() => setVoidTarget(p)}
                                  className="inline-flex items-center gap-1 text-red-700 hover:underline dark:text-red-400"
                                >
                                  <RotateCcw className="h-3.5 w-3.5" />
                                  Void
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        </>
      )}

      {/* Payment Processing Modal (Requirement #4) */}
      {showPaymentModal && selectedConsumer && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <form
            onSubmit={handleProcessPayment}
            className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-lg border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <CreditCard className="h-4 w-4 text-blue-800 dark:text-blue-400" />
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                  Process Payment &amp; Issue Receipt
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowPaymentModal(false);
                  setTargetBill(null);
                }}
                className="rounded p-1 text-slate-400 hover:text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 rounded-md border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-800 dark:bg-slate-950">
              <div className="flex justify-between">
                <span className="text-slate-500">Consumer:</span>
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  {selectedConsumer.firstName} {selectedConsumer.lastName} ({selectedConsumer.accountNumber})
                </span>
              </div>
              {targetBill ? (
                <div className="mt-1 flex justify-between">
                  <span className="text-slate-500">Selected Bill:</span>
                  <span className="font-mono font-semibold text-blue-800 dark:text-blue-400">
                    {targetBill.billNumber} ({targetBill.billingPeriod}) · Remaining:{' '}
                    {formatPeso(targetBill.remainingBalanceCents)}
                  </span>
                </div>
              ) : (
                <div className="mt-1 flex justify-between">
                  <span className="text-slate-500">Unpaid Bills &amp; Fees:</span>
                  <span className="font-mono font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                    {formatPeso(
                      selectedConsumer.outstandingBillCents +
                        (includeInstallations ? selectedConsumer.unpaidInstallationsCents : 0)
                    )}
                  </span>
                </div>
              )}
              {cashChangeSummary.reconnectionFeeDueCents > 0 && (
                <div className="mt-1 flex justify-between text-red-700 dark:text-red-400">
                  <span className="font-medium">Disconnected Account Fee (+):</span>
                  <span className="font-mono font-semibold tabular-nums">
                    {formatPeso(cashChangeSummary.reconnectionFeeDueCents)}
                  </span>
                </div>
              )}
              <div className="mt-1.5 flex justify-between border-t border-slate-200 pt-1.5 dark:border-slate-800">
                <span className="font-medium text-slate-600 dark:text-slate-300">Amount to Pay:</span>
                <span className="font-mono text-sm font-bold tabular-nums text-slate-900 dark:text-slate-100">
                  {formatPeso(cashChangeSummary.paymentAmountCents)}
                </span>
              </div>
            </div>

            <div className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Payment Method
                </label>
                <select
                  value={method}
                  onChange={(e) => {
                    const nextMethod = e.target.value as PaymentMethod;
                    setMethod(nextMethod);
                    if (nextMethod !== 'Cash') {
                      setCashTenderedPesos('');
                    }
                  }}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="Cash">Cash (Counter)</option>
                  <option value="GCash">GCash (Verified Merchant Ref)</option>
                  <option value="Online Gateway">Online Payment Gateway</option>
                  <option value="Bank Transfer">Bank Transfer</option>
                </select>
              </div>

              {method === 'Cash' && (
                <div className="rounded-md border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-display text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Cash Tendered &amp; Change Computation
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setCashTenderedPesos(
                            cashChangeSummary.paymentAmountCents > 0
                              ? (cashChangeSummary.paymentAmountCents / 100).toFixed(2)
                              : ''
                          )
                        }
                        className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        Exact
                      </button>
                      {[100, 200, 500, 1000].map((denom) => (
                        <button
                          key={denom}
                          type="button"
                          onClick={() => setCashTenderedPesos(denom.toFixed(2))}
                          className="rounded border border-slate-300 bg-white px-2 py-0.5 font-mono text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          ₱{denom}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="mt-2.5 grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                        Cash Received / Tendered (₱)
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={cashTenderedPesos}
                        onChange={(e) => setCashTenderedPesos(e.target.value)}
                        placeholder={
                          cashChangeSummary.paymentAmountCents > 0
                            ? `Exact (${(cashChangeSummary.paymentAmountCents / 100).toFixed(2)})`
                            : '0.00'
                        }
                        className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 font-mono text-sm font-semibold dark:border-slate-700 dark:bg-slate-900"
                      />
                    </div>

                    <div className="flex flex-col justify-center rounded-md border border-slate-200 bg-white px-3 py-2 dark:border-slate-800 dark:bg-slate-900">
                      <div className="text-[11px] font-medium text-slate-500">
                        {cashChangeSummary.shortfallCents > 0 ? 'Cash Shortfall' : 'Change Due'}
                      </div>
                      <div
                        className={`mt-0.5 font-mono text-base font-bold tabular-nums ${
                          cashChangeSummary.shortfallCents > 0
                            ? 'text-red-700 dark:text-red-400'
                            : cashChangeSummary.changeCents > 0
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {cashChangeSummary.shortfallCents > 0
                          ? `Short by ${formatPeso(cashChangeSummary.shortfallCents)}`
                          : formatPeso(cashChangeSummary.changeCents)}
                      </div>
                    </div>
                  </div>

                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-2 text-[11px] text-slate-500 dark:border-slate-800">
                    <span>
                      Applied: <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">{formatPeso(cashChangeSummary.paymentAmountCents)}</span>
                    </span>
                    <span>
                      Tendered: <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">{formatPeso(cashChangeSummary.cashTenderedCents)}</span>
                    </span>
                  </div>
                </div>
              )}

              {(method === 'GCash' || method === 'Online Gateway' || method === 'Bank Transfer') && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Provider Reference Number (Verified via Gateway)
                  </label>
                  <input
                    type="text"
                    required={method === 'GCash' || method === 'Online Gateway'}
                    value={providerReference}
                    onChange={(e) => setProviderReference(e.target.value)}
                    placeholder="e.g., GC-998124599"
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
              )}

              <div className="space-y-2 border-t border-slate-200 pt-3 text-xs text-slate-700 dark:border-slate-800 dark:text-slate-300">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={includeInstallations}
                    onChange={(e) => setIncludeInstallations(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  Include Unpaid Installation Fees
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={includeReconnection}
                    onChange={(e) => setIncludeReconnection(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  Include Unpaid Reconnection Fees
                </label>
                {settings.allowAdvancePaymentCredit && (
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={allowAdvanceCredit}
                      onChange={(e) => setAllowAdvanceCredit(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    Record Excess Amount as Advance Consumer Credit
                  </label>
                )}
              </div>
            </div>

            <div className="mt-6 flex justify-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
              <button
                type="button"
                onClick={() => {
                  setShowPaymentModal(false);
                  setTargetBill(null);
                }}
                className="rounded-md border border-slate-300 px-3.5 py-1.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={
                  submitting ||
                  cashChangeSummary.paymentAmountCents <= 0 ||
                  (method === 'Cash' &&
                    cashChangeSummary.hasTenderedInput &&
                    cashChangeSummary.shortfallCents > 0)
                }
                className="whitespace-nowrap rounded-md bg-blue-900 px-5 py-1.5 text-xs font-medium text-white hover:bg-blue-950 disabled:opacity-50"
              >
                {submitting ? 'Verifying & Posting...' : 'Post Payment & Issue Receipt'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Official Receipt Print Modal */}
      {receipt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-6 text-slate-900 shadow-xl">
            <div className="border-b border-slate-300 pb-3 text-center">
              <h3 className="font-display text-sm font-bold uppercase">{settings.providerName}</h3>
              <p className="text-[11px] text-slate-600">{settings.providerAddress}</p>
              <p className="mt-1 font-mono text-xs font-bold text-blue-900">
                OFFICIAL RECEIPT · {receipt.receiptNumber}
              </p>
            </div>

            <div className="mt-4 space-y-1.5 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500">Account Number</span>
                <span className="font-mono font-medium">{receipt.accountNumber}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Consumer Name</span>
                <span className="font-semibold">{receipt.consumerName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Date &amp; Time</span>
                <span className="font-mono">{new Date(receipt.paymentDate).toLocaleString()}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Payment Method</span>
                <span>{receipt.method}</span>
              </div>
              {receipt.providerReference && (
                <div className="flex justify-between">
                  <span className="text-slate-500">Provider Ref #</span>
                  <span className="font-mono">{receipt.providerReference}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-slate-500">Processed By</span>
                <span>{receipt.processedByName}</span>
              </div>
            </div>

            <div className="mt-4 border-y border-slate-200 py-3 text-xs">
              <div className="mb-1.5 font-semibold text-slate-700">Covered Allocations</div>
              {receipt.allocations.map((a, i) => (
                <div key={i} className="flex justify-between py-0.5">
                  <span>{a.label}</span>
                  <span className="font-mono tabular-nums">{formatPeso(a.amountCents)}</span>
                </div>
              ))}
            </div>

            <div className="mt-3 space-y-1 text-xs">
              <div className="flex justify-between text-sm font-bold">
                <span>Total Amount Paid</span>
                <span className="font-mono tabular-nums">{formatPeso(receipt.amountCents)}</span>
              </div>
              {receipt.method === 'Cash' && receipt.cashTenderedCents !== undefined && (
                <>
                  <div className="flex justify-between text-slate-600">
                    <span>Cash Tendered</span>
                    <span className="font-mono tabular-nums">{formatPeso(receipt.cashTenderedCents)}</span>
                  </div>
                  <div className="flex justify-between font-semibold text-emerald-700">
                    <span>Change</span>
                    <span className="font-mono tabular-nums">{formatPeso(receipt.changeCents || 0)}</span>
                  </div>
                </>
              )}
              <div className="flex justify-between text-slate-600">
                <span>Remaining Consumer Balance</span>
                <span className="font-mono tabular-nums">{formatPeso(receipt.remainingConsumerBalanceCents)}</span>
              </div>
              {receipt.status === 'Voided' && (
                <div className="mt-2 font-semibold text-red-700">
                  VOIDED: {receipt.voidReason} (by {receipt.voidedByName})
                </div>
              )}
            </div>

            <div className="no-print mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReceipt(null)}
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
                Print Receipt
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(voidTarget)}
        title={`Void Finalized Payment ${voidTarget?.receiptNumber || ''}`}
        description={`Voiding ${formatPeso(voidTarget?.amountCents || 0)} from ${voidTarget?.consumerName} will record a formal Void Reversal transaction in the Consumer Ledger, Accounting, and Audit Log, and reopen the covered bill balance.`}
        confirmLabel="Void Payment"
        destructive
        requireReason
        reasonLabel="Mandatory Void / Reversal Reason"
        reasonValue={voidReason}
        onReasonChange={setVoidReason}
        onConfirm={() => void handleVoidConfirm()}
        onCancel={() => {
          setVoidTarget(null);
          setVoidReason('');
        }}
      />
    </div>
  );
};
