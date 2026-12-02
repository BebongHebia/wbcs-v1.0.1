import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Droplets,
  Gauge,
  MapPin,
  Phone,
  RotateCcw,
  Search,
  UserCheck,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { showErrorAlert, showSuccessToast } from '../lib/swal.ts';
import { formatBillingPeriodMonth, formatPeso, hasActionPermission, toCents } from '../shared/permissions.ts';
import type {
  BillRecord,
  ConsumerRecord,
  SystemSettings,
  UserRecord,
  WaterRateConfig,
} from '../shared/types.ts';

interface ConsumerWithMetrics extends ConsumerRecord {
  outstandingBillCents: number;
  unpaidInstallationsCents: number;
  totalPayableCents: number;
  latestMeterReading: number;
}

interface ReadingViewProps {
  user: UserRecord;
  settings: SystemSettings;
  refreshTrigger: number;
  onNavigateToBills?: () => void;
}

function addDaysToIsoDate(dateStr: string, days: number): string {
  const dt = new Date(dateStr || new Date().toISOString().slice(0, 10));
  if (Number.isNaN(dt.getTime())) return new Date().toISOString().slice(0, 10);
  dt.setDate(dt.getDate() + days);
  return dt.toISOString().slice(0, 10);
}

export const ReadingView: React.FC<ReadingViewProps> = ({
  user,
  settings,
  refreshTrigger,
  onNavigateToBills,
}) => {
  const [consumers, setConsumers] = useState<ConsumerWithMetrics[]>([]);
  const [allBills, setAllBills] = useState<BillRecord[]>([]);
  const [waterRates, setWaterRates] = useState<WaterRateConfig[]>([]);
  const [zones, setZones] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  // Left Column Consumer Search & Zone Filter
  const [consumerSearch, setConsumerSearch] = useState('');
  const [zoneFilter, setZoneFilter] = useState('');
  const [selectedConsumerId, setSelectedConsumerId] = useState('');

  // Right Column Row 2: Bill to be Created Form
  const todayStr = new Date().toISOString().slice(0, 10);
  const [billingPeriod, setBillingPeriod] = useState(todayStr.slice(0, 7));
  const [readingDate, setReadingDate] = useState(todayStr);
  const [dueDate, setDueDate] = useState(
    addDaysToIsoDate(todayStr, settings.dueDateDaysAfterBilling || 15)
  );
  const [previousReading, setPreviousReading] = useState(0);
  const [presentReading, setPresentReading] = useState('');
  const [additionalChargesPesos, setAdditionalChargesPesos] = useState('0');
  const [remarks, setRemarks] = useState('');
  const [isRolloverOrCorrection, setIsRolloverOrCorrection] = useState(false);
  const [saving, setSaving] = useState(false);

  const canCreateReading =
    hasActionPermission(user, 'readings', 'create') ||
    hasActionPermission(user, 'bills', 'create');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [conRes, billRes, rateRes] = await Promise.all([
        apiRequest<{ consumers: ConsumerWithMetrics[]; zones: string[] }>('/api/consumers'),
        apiRequest<{ bills: BillRecord[] }>('/api/bills'),
        apiRequest<{ rates: WaterRateConfig[] }>('/api/rates'),
      ]);
      const activeConsumers = conRes.consumers.filter((c) => !c.isArchived && c.accountStatus === 'Active');
      setConsumers(activeConsumers);
      setZones(conRes.zones || []);
      setAllBills(billRes.bills);
      setWaterRates(rateRes.rates);

      // Keep selection synced or default to first active consumer if none selected
      setSelectedConsumerId((prev) => {
        if (prev && activeConsumers.some((c) => c.id === prev)) return prev;
        return activeConsumers[0]?.id || '';
      });
    } catch (err) {
      await showErrorAlert(
        'Load Error',
        err instanceof Error ? err.message : 'Unable to load consumers for meter reading.'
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
        c.purokZone.toLowerCase().includes(q) ||
        c.address.toLowerCase().includes(q)
      );
    });
  }, [consumers, consumerSearch, zoneFilter]);

  const selectedConsumer = useMemo(
    () => consumers.find((c) => c.id === selectedConsumerId) || null,
    [consumers, selectedConsumerId]
  );

  // Sync previous reading whenever selected consumer changes or reloads
  useEffect(() => {
    if (selectedConsumer) {
      setPreviousReading(selectedConsumer.latestMeterReading ?? 0);
      setPresentReading('');
      setRemarks('');
      setAdditionalChargesPesos('0');
      setIsRolloverOrCorrection(false);
    }
  }, [selectedConsumer]);

  const handleSelectConsumer = (consumer: ConsumerWithMetrics) => {
    setSelectedConsumerId(consumer.id);
  };

  const handleReadingDateChange = (nextDate: string) => {
    setReadingDate(nextDate);
    setDueDate(addDaysToIsoDate(nextDate, settings.dueDateDaysAfterBilling || 15));
  };

  const consumerOpenBills = useMemo(() => {
    if (!selectedConsumer) return [];
    return allBills.filter(
      (b) =>
        b.consumerId === selectedConsumer.id &&
        b.status !== 'Paid' &&
        b.status !== 'Cancelled' &&
        b.remainingBalanceCents > 0
    );
  }, [allBills, selectedConsumer]);

  const hasDuplicatePeriod = useMemo(() => {
    if (!selectedConsumer || !billingPeriod) return false;
    return allBills.some(
      (b) =>
        b.consumerId === selectedConsumer.id &&
        b.billingPeriod === billingPeriod &&
        b.status !== 'Cancelled'
    );
  }, [allBills, selectedConsumer, billingPeriod]);

  const effectiveRate = useMemo(() => {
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
      waterRates.find(
        (r) =>
          r.isActive &&
          r.consumerType.toLowerCase() === selectedConsumer.consumerType.toLowerCase()
      ) ||
      null
    );
  }, [selectedConsumer, waterRates, readingDate]);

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

  const livePreviousArrearsCents = useMemo(
    () =>
      consumerOpenBills.reduce(
        (acc, b) => acc + Math.max(0, b.totalAmountDueCents - b.amountPaidCents),
        0
      ),
    [consumerOpenBills]
  );

  const liveAdditionalCents = toCents(Number(additionalChargesPesos || 0));
  const liveCurrentBillTotalCents = hasPresentReading
    ? liveWaterCharge.waterTotalCents + liveAdditionalCents
    : 0;
  const liveTotalPayableWithArrearsCents = liveCurrentBillTotalCents + livePreviousArrearsCents;

  const handleSubmitReading = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedConsumer) {
      await showErrorAlert('No Consumer Selected', 'Please select a consumer from the left list first.');
      return;
    }
    if (hasDuplicatePeriod) {
      await showErrorAlert(
        'Duplicate Billing Period',
        `${selectedConsumer.accountNumber} already has an active water bill for ${billingPeriod}.`
      );
      return;
    }

    setSaving(true);
    try {
      const res = await apiRequest<{ bill: BillRecord; isAbnormal: boolean }>('/api/readings', {
        method: 'POST',
        body: JSON.stringify({
          consumerId: selectedConsumer.id,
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
      await load();
      await showSuccessToast(
        res.isAbnormal ? 'Reading Saved (Abnormal Flagged)' : 'Reading Saved & Bill Created',
        `${res.bill.billNumber} generated for ${res.bill.consumerName} (${formatPeso(res.bill.totalAmountDueCents)}).`
      );
    } catch (err) {
      await showErrorAlert(
        'Reading Error',
        err instanceof Error ? err.message : 'Unable to save meter reading and create bill.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="no-print flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
            Meter Reading &amp; Bill Creation
          </h2>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Select an active consumer on the left to inspect account details and generate their monthly water bill
          </p>
        </div>

        {onNavigateToBills && (
          <button
            type="button"
            onClick={onNavigateToBills}
            className="whitespace-nowrap rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            View All Water Bills
          </button>
        )}
      </div>

      {/* Main 2-Column Workspace */}
      <div className="grid gap-5 lg:grid-cols-12">
        {/* LEFT COLUMN: Searchable List of All Consumers */}
        <section className="flex flex-col overflow-hidden rounded-lg border border-slate-200 bg-white lg:col-span-5 xl:col-span-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="border-b border-slate-200 p-4 dark:border-slate-800">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Active Consumers ({filteredConsumers.length})
              </h3>
              {(consumerSearch || zoneFilter) && (
                <button
                  type="button"
                  onClick={() => {
                    setConsumerSearch('');
                    setZoneFilter('');
                  }}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-800 hover:underline dark:text-blue-400"
                >
                  <RotateCcw className="h-3 w-3" />
                  Reset
                </button>
              )}
            </div>

            <div className="mt-3 space-y-2">
              <div className="relative">
                <Search className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={consumerSearch}
                  onChange={(e) => setConsumerSearch(e.target.value)}
                  placeholder="Search name, account #, meter #..."
                  className="w-full rounded-md border border-slate-300 bg-white py-2 pr-3 pl-8 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>

              <select
                value={zoneFilter}
                onChange={(e) => setZoneFilter(e.target.value)}
                className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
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

          <div className="max-h-[38rem] flex-1 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
            {loading && consumers.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">Loading consumers...</div>
            ) : filteredConsumers.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                No active consumers match your search.
              </div>
            ) : (
              filteredConsumers.map((c) => {
                const isSelected = c.id === selectedConsumerId;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => handleSelectConsumer(c)}
                    className={`block w-full px-4 py-3 text-left transition-colors ${
                      isSelected
                        ? 'bg-blue-50/90 dark:bg-blue-950/40'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {c.firstName} {c.middleName ? `${c.middleName} ` : ''}
                          {c.lastName}
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          {c.accountNumber} · {c.meterNumber}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                          {c.purokZone} · {c.consumerType}
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        <div className="font-mono text-xs font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                          {c.latestMeterReading} m³
                        </div>
                        {c.outstandingBillCents > 0 && (
                          <div className="mt-0.5 font-mono text-[11px] font-medium tabular-nums text-red-700 dark:text-red-400">
                            Arrears {formatPeso(c.outstandingBillCents)}
                          </div>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* RIGHT COLUMN: 2 Stacked Rows (Row 1: Consumer Details, Row 2: Bill Details to Create) */}
        <div className="flex flex-col gap-5 lg:col-span-7 xl:col-span-8">
          {/* ROW 1: Selected Consumer Details */}
          <section className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <UserCheck className="h-4 w-4 text-blue-800 dark:text-blue-400" />
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Consumer Account Details
                </h3>
              </div>
              {selectedConsumer && (
                <span className="font-mono text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                  {selectedConsumer.accountStatus} · {selectedConsumer.accountNumber}
                </span>
              )}
            </div>

            {!selectedConsumer ? (
              <div className="py-8 text-center text-xs text-slate-500">
                Select a consumer from the list on the left to inspect account details and create a meter reading.
              </div>
            ) : (
              <div className="mt-4 space-y-4">
                <div className="grid gap-4 text-xs sm:grid-cols-2 xl:grid-cols-4">
                  <div>
                    <div className="text-[11px] font-medium text-slate-500">Consumer Full Name</div>
                    <div className="mt-0.5 text-sm font-bold text-slate-900 dark:text-slate-100">
                      {selectedConsumer.firstName}{' '}
                      {selectedConsumer.middleName ? `${selectedConsumer.middleName} ` : ''}
                      {selectedConsumer.lastName}
                    </div>
                  </div>

                  <div>
                    <div className="text-[11px] font-medium text-slate-500">Account Number &amp; Type</div>
                    <div className="mt-0.5 font-mono font-semibold text-slate-900 dark:text-slate-100">
                      {selectedConsumer.accountNumber}
                    </div>
                    <div className="text-[11px] text-slate-500">{selectedConsumer.consumerType}</div>
                  </div>

                  <div>
                    <div className="text-[11px] font-medium text-slate-500">Meter Number &amp; Last Reading</div>
                    <div className="mt-0.5 font-mono font-semibold text-slate-900 dark:text-slate-100">
                      {selectedConsumer.meterNumber}
                    </div>
                    <div className="font-mono text-[11px] text-blue-800 dark:text-blue-400">
                      Latest: {selectedConsumer.latestMeterReading} m³
                    </div>
                  </div>

                  <div>
                    <div className="text-[11px] font-medium text-slate-500">Open Arrears / Credit</div>
                    <div
                      className={`mt-0.5 font-mono text-sm font-bold tabular-nums ${
                        livePreviousArrearsCents > 0
                          ? 'text-red-700 dark:text-red-400'
                          : 'text-emerald-700 dark:text-emerald-400'
                      }`}
                    >
                      {formatPeso(livePreviousArrearsCents)}
                    </div>
                    {selectedConsumer.creditBalanceCents > 0 && (
                      <div className="font-mono text-[11px] text-emerald-700 dark:text-emerald-400">
                        Advance Credit: {formatPeso(selectedConsumer.creditBalanceCents)}
                      </div>
                    )}
                  </div>
                </div>

                <div className="grid gap-3 border-t border-slate-100 pt-3 text-xs text-slate-600 sm:grid-cols-3 dark:border-slate-800 dark:text-slate-300">
                  <div className="flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                    <span className="truncate">
                      {selectedConsumer.purokZone} — {selectedConsumer.address}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Phone className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                    <span className="font-mono">{selectedConsumer.contactNumber || 'No contact number'}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Droplets className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                    <span>
                      Installed:{' '}
                      <span className="font-mono">{selectedConsumer.installationDate || 'N/A'}</span>
                    </span>
                  </div>
                </div>

                {consumerOpenBills.length > 0 && (
                  <div className="overflow-hidden rounded-md border border-slate-200 dark:border-slate-800">
                    <div className="border-b border-slate-200 bg-slate-50/90 px-3 py-2 dark:border-slate-800 dark:bg-slate-950/70">
                      <h4 className="font-display text-xs font-semibold text-slate-800 dark:text-slate-200">
                        List of Bills (Unpaid Prior Bills — {consumerOpenBills.length})
                      </h4>
                    </div>
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                          <th className="px-3 py-2 font-semibold">Unpaid Prior Bill</th>
                          <th className="px-3 py-2 font-semibold">Period</th>
                          <th className="px-3 py-2 font-semibold">Due Date</th>
                          <th className="px-3 py-2 text-right font-semibold">Remaining</th>
                          <th className="px-3 py-2 font-semibold">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {consumerOpenBills.map((b) => (
                          <tr key={b.id}>
                            <td className="px-3 py-2 font-mono font-medium">{b.billNumber}</td>
                            <td className="px-3 py-2 font-medium">{formatBillingPeriodMonth(b.billingPeriod)}</td>
                            <td className="px-3 py-2 font-mono">{b.dueDate}</td>
                            <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums text-red-700 dark:text-red-400">
                              {formatPeso(b.remainingBalanceCents)}
                            </td>
                            <td className="px-3 py-2 font-medium text-amber-700 dark:text-amber-400">
                              {b.status}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* ROW 2: Details of the Bill to be Created */}
          <section className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Gauge className="h-4 w-4 text-blue-800 dark:text-blue-400" />
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Details of the Bill to be Created
                </h3>
              </div>
              {effectiveRate && (
                <span className="font-mono text-[11px] text-slate-500">
                  Rate ({effectiveRate.consumerType}): Min {effectiveRate.minimumCubicMeters}m³ ={' '}
                  {formatPeso(effectiveRate.minimumChargeCents)} · Excess{' '}
                  {formatPeso(effectiveRate.excessRatePerCubicCents)}/m³
                </span>
              )}
            </div>

            {!selectedConsumer ? (
              <div className="py-10 text-center text-xs text-slate-500">
                Choose a consumer on the left to enter meter reading values and preview their water bill.
              </div>
            ) : (
              <form onSubmit={handleSubmitReading} className="mt-4 space-y-5">
                {hasDuplicatePeriod && (
                  <div className="flex items-center gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    <span>
                      Consumer {selectedConsumer.accountNumber} already has an active bill for period{' '}
                      <span className="font-mono font-semibold">{billingPeriod}</span>. Select a different billing period.
                    </span>
                  </div>
                )}

                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Billing Period
                    </label>
                    <input
                      type="month"
                      required
                      value={billingPeriod}
                      onChange={(e) => setBillingPeriod(e.target.value)}
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Reading Date
                    </label>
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
                      Due Date (Editable)
                    </label>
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
                      placeholder="Enter current meter reading"
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs font-semibold dark:border-slate-700 dark:bg-slate-950"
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

                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Reader Remarks / Field Notes
                    </label>
                    <input
                      type="text"
                      value={remarks}
                      onChange={(e) => setRemarks(e.target.value)}
                      placeholder="Optional inspection note (e.g., normal reading, meter replaced, suspected leak)..."
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                    />
                  </div>

                  <div className="flex items-end pb-1.5">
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

                {/* Live Computation Summary */}
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950">
                  <div className="mb-3 flex items-center justify-between border-b border-slate-200 pb-2 text-xs dark:border-slate-800">
                    <span className="font-display font-semibold text-slate-900 dark:text-slate-100">
                      Bill Preview &amp; Live Tariff Computation
                    </span>
                    <span className="font-mono text-[11px] text-slate-500">
                      {selectedConsumer.accountNumber} · Period {billingPeriod}
                    </span>
                  </div>

                  <div className="grid gap-4 text-xs sm:grid-cols-2 xl:grid-cols-4">
                    <div>
                      <div className="text-slate-500">Calculated Consumption</div>
                      <div className="mt-0.5 font-mono text-base font-bold tabular-nums text-slate-900 dark:text-slate-100">
                        {calculatedConsumption} m³
                      </div>
                      <div className="font-mono text-[11px] text-slate-500">
                        {previousReading} → {presentReading === '' ? '—' : presentReading} m³
                      </div>
                    </div>

                    <div>
                      <div className="text-slate-500">Current Water Bill</div>
                      <div className="mt-0.5 font-mono text-base font-bold tabular-nums text-slate-900 dark:text-slate-100">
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
                        Previous Arrears ({consumerOpenBills.length} bill
                        {consumerOpenBills.length === 1 ? '' : 's'})
                      </div>
                      <div
                        className={`mt-0.5 font-mono text-base font-bold tabular-nums ${
                          livePreviousArrearsCents > 0
                            ? 'text-red-700 dark:text-red-400'
                            : 'text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {formatPeso(livePreviousArrearsCents)}
                      </div>
                      <div className="text-[11px] text-slate-500">Carried unpaid balance</div>
                    </div>

                    <div>
                      <div className="text-slate-500">Total Amount Payable</div>
                      <div className="mt-0.5 font-mono text-lg font-bold tabular-nums text-blue-900 dark:text-blue-400">
                        {formatPeso(liveTotalPayableWithArrearsCents)}
                      </div>
                      <div className="text-[11px] text-slate-500">Due {dueDate}</div>
                    </div>
                  </div>
                </div>

                {canCreateReading && (
                  <div className="flex justify-end border-t border-slate-200 pt-4 dark:border-slate-800">
                    <button
                      type="submit"
                      disabled={saving || presentReading === '' || hasDuplicatePeriod}
                      className="flex items-center gap-2 rounded-md bg-blue-900 px-5 py-2 text-xs font-medium text-white hover:bg-blue-950 disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      {saving ? 'Creating Water Bill...' : 'Save Reading & Create Water Bill'}
                    </button>
                  </div>
                )}
              </form>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
