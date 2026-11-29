import React, { useCallback, useEffect, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import { apiRequest, exportToCsv } from '../lib/api.ts';
import { formatPeso } from '../shared/permissions.ts';
import type {
  BillAdjustmentRecord,
  BillRecord,
  ComplaintRecord,
  ConsumerRecord,
  DisconnectionRecord,
  InstallationRecord,
  MeterReadingRecord,
  PaymentRecord,
} from '../shared/types.ts';

interface ReportsPayload {
  scope: string;
  summary: {
    totalCollectedCents: number;
    paymentCount: number;
    unpaidCount: number;
    unpaidBalanceCents: number;
    partiallyPaidCount: number;
    partiallyPaidBalanceCents: number;
    penaltyIncomeCents: number;
    installationIncomeCents: number;
    reconnectionIncomeCents: number;
    approvedAdjustmentsCount: number;
  };
  byMethod: Record<string, number>;
  payments: PaymentRecord[];
  unpaidBills: BillRecord[];
  partiallyPaidBills: BillRecord[];
  adjustments: BillAdjustmentRecord[];
  consumers: ConsumerRecord[];
  readings: MeterReadingRecord[];
  installations: InstallationRecord[];
  disconnections: DisconnectionRecord[];
  complaints: ComplaintRecord[];
}

export const ReportsView: React.FC<{ refreshTrigger: number }> = ({ refreshTrigger }) => {
  const [data, setData] = useState<ReportsPayload | null>(null);
  const [tab, setTab] = useState<'financial' | 'unpaid' | 'operational'>('financial');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await apiRequest<ReportsPayload>('/api/reports');
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load reports.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshTrigger]);

  if (error) {
    return <div className="rounded-md border border-red-300 bg-red-50 p-4 text-sm text-red-800">{error}</div>;
  }
  if (!data) {
    return <div className="p-6 text-sm text-slate-500">Generating financial &amp; operational reports...</div>;
  }

  const exportCurrentReport = () => {
    if (tab === 'financial') {
      exportToCsv(
        'wbcs-collection-report.csv',
        ['Receipt #', 'Date', 'Account #', 'Consumer', 'Method', 'Amount (PHP)', 'Processed By'],
        data.payments.map((p) => [
          p.receiptNumber,
          p.paymentDate.slice(0, 10),
          p.accountNumber,
          p.consumerName,
          p.method,
          (p.amountCents / 100).toFixed(2),
          p.processedByName,
        ])
      );
    } else if (tab === 'unpaid') {
      const combined = [...data.unpaidBills, ...data.partiallyPaidBills];
      exportToCsv(
        'wbcs-unpaid-receivables.csv',
        ['Bill #', 'Period', 'Account #', 'Consumer', 'Total Due', 'Paid', 'Remaining', 'Status'],
        combined.map((b) => [
          b.billNumber,
          b.billingPeriod,
          b.accountNumber,
          b.consumerName,
          (b.totalAmountDueCents / 100).toFixed(2),
          (b.amountPaidCents / 100).toFixed(2),
          (b.remainingBalanceCents / 100).toFixed(2),
          b.status,
        ])
      );
    } else {
      exportToCsv(
        'wbcs-consumer-master-list.csv',
        ['Account #', 'Name', 'Type', 'Zone', 'Meter #', 'Status'],
        data.consumers.map((c) => [
          c.accountNumber,
          `${c.firstName} ${c.lastName}`,
          c.consumerType,
          c.purokZone,
          c.meterNumber,
          c.accountStatus,
        ])
      );
    }
  };

  return (
    <div className="space-y-6">
      <div className="no-print flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
            Reports &amp; Analytics
          </h2>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Report Scope: {data.scope}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={exportCurrentReport}
            className="flex items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <Download className="h-3.5 w-3.5" />
            Export Excel / CSV
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="flex items-center gap-1.5 whitespace-nowrap rounded-md bg-blue-900 px-4 py-2 text-xs font-medium text-white hover:bg-blue-950"
          >
            <Printer className="h-3.5 w-3.5" />
            Print Report
          </button>
        </div>
      </div>

      {/* KPI Summary */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs text-slate-500">Confirmed Collections ({data.summary.paymentCount})</div>
          <div className="mt-1 font-mono text-xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
            {formatPeso(data.summary.totalCollectedCents)}
          </div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs text-slate-500">Unpaid / Overdue ({data.summary.unpaidCount})</div>
          <div className="mt-1 font-mono text-xl font-bold tabular-nums text-red-700 dark:text-red-400">
            {formatPeso(data.summary.unpaidBalanceCents)}
          </div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs text-slate-500">Partially Paid Remaining ({data.summary.partiallyPaidCount})</div>
          <div className="mt-1 font-mono text-xl font-bold tabular-nums text-amber-700 dark:text-amber-400">
            {formatPeso(data.summary.partiallyPaidBalanceCents)}
          </div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs text-slate-500">Penalty, Install &amp; Reconnection Income</div>
          <div className="mt-1 font-mono text-xl font-bold tabular-nums">
            {formatPeso(
              data.summary.penaltyIncomeCents +
                data.summary.installationIncomeCents +
                data.summary.reconnectionIncomeCents
            )}
          </div>
        </div>
      </div>

      <div className="no-print flex items-center gap-1 rounded-lg bg-slate-200/70 p-1 w-fit dark:bg-slate-800">
        <button
          type="button"
          onClick={() => setTab('financial')}
          className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium ${
            tab === 'financial' ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100' : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          Collection Summary
        </button>
        <button
          type="button"
          onClick={() => setTab('unpaid')}
          className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium ${
            tab === 'unpaid' ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100' : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          Unpaid &amp; Partial Bills
        </button>
        <button
          type="button"
          onClick={() => setTab('operational')}
          className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium ${
            tab === 'operational' ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100' : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          Operational Master Lists
        </button>
      </div>

      {tab === 'financial' && (
        <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 flex flex-wrap gap-6 border-b border-slate-200 pb-4 text-xs dark:border-slate-800">
            {Object.entries(data.byMethod).map(([m, cents]) => (
              <div key={m}>
                <span className="text-slate-500">{m}:</span>{' '}
                <span className="font-mono font-semibold tabular-nums">{formatPeso(cents)}</span>
              </div>
            ))}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                  <th className="py-2">Receipt #</th>
                  <th className="py-2">Date</th>
                  <th className="py-2">Consumer</th>
                  <th className="py-2">Method</th>
                  <th className="py-2">Processed By</th>
                  <th className="py-2 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {data.payments.map((p) => (
                  <tr key={p.id}>
                    <td className="py-2 font-mono">{p.receiptNumber}</td>
                    <td className="py-2 font-mono">{p.paymentDate.slice(0, 10)}</td>
                    <td className="py-2">{p.consumerName}</td>
                    <td className="py-2">{p.method}</td>
                    <td className="py-2">{p.processedByName}</td>
                    <td className="py-2 text-right font-mono font-semibold tabular-nums">
                      {formatPeso(p.amountCents)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'unpaid' && (
        <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                  <th className="py-2">Bill #</th>
                  <th className="py-2">Period</th>
                  <th className="py-2">Consumer</th>
                  <th className="py-2">Due Date</th>
                  <th className="py-2 text-right">Total Due</th>
                  <th className="py-2 text-right">Paid</th>
                  <th className="py-2 text-right">Remaining</th>
                  <th className="py-2 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {[...data.unpaidBills, ...data.partiallyPaidBills].map((b) => (
                  <tr key={b.id}>
                    <td className="py-2 font-mono">{b.billNumber}</td>
                    <td className="py-2 font-mono">{b.billingPeriod}</td>
                    <td className="py-2">{b.consumerName}</td>
                    <td className="py-2 font-mono">{b.dueDate}</td>
                    <td className="py-2 text-right font-mono tabular-nums">{formatPeso(b.totalAmountDueCents)}</td>
                    <td className="py-2 text-right font-mono tabular-nums">{formatPeso(b.amountPaidCents)}</td>
                    <td className="py-2 text-right font-mono font-semibold tabular-nums">
                      {formatPeso(b.remainingBalanceCents)}
                    </td>
                    <td className="py-2 text-right font-medium">{b.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'operational' && (
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <h3 className="font-display text-sm font-semibold">Consumer Master List ({data.consumers.length})</h3>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                    <th className="py-2">Account</th>
                    <th className="py-2">Name</th>
                    <th className="py-2">Type</th>
                    <th className="py-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {data.consumers.map((c) => (
                    <tr key={c.id}>
                      <td className="py-2 font-mono">{c.accountNumber}</td>
                      <td className="py-2">
                        {c.firstName} {c.lastName}
                      </td>
                      <td className="py-2">{c.consumerType}</td>
                      <td className="py-2">{c.accountStatus}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <h3 className="font-display text-sm font-semibold">
              Abnormal Adjustments ({data.adjustments.length}) &amp; Disconnections ({data.disconnections.length})
            </h3>
            <div className="mt-3 space-y-2 text-xs">
              {data.adjustments.map((a) => (
                <div key={a.id} className="flex justify-between border-b border-slate-100 pb-2 dark:border-slate-800">
                  <span>
                    <span className="font-mono font-semibold">{a.billNumber}</span> · {a.consumerName} (
                    {a.originalConsumption} → {a.proposedConsumption} m³)
                  </span>
                  <span className="font-medium">{a.status}</span>
                </div>
              ))}
              {data.disconnections.map((d) => (
                <div key={d.id} className="flex justify-between border-b border-slate-100 pb-2 dark:border-slate-800">
                  <span>
                    <span className="font-mono font-semibold">{d.accountNumber}</span> · {d.consumerName}
                  </span>
                  <span className="text-red-700 dark:text-red-400">Disconnected {d.disconnectionDate}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
