import React, { useCallback, useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { apiRequest, exportToCsv } from '../lib/api.ts';
import { formatPeso } from '../shared/permissions.ts';
import type { AccountingEntry, PaymentRecord } from '../shared/types.ts';

interface AccountingPayload {
  measures: {
    totalBilledCents: number;
    totalCollectionsCents: number;
    outstandingReceivablesCents: number;
    otherIncomeCents: number;
    penaltyIncomeCents: number;
    installationIncomeCents: number;
    reconnectionIncomeCents: number;
    adjustmentsCents: number;
    consumerAdvanceCreditsCents: number;
    voidedPaymentsCount: number;
    voidedPaymentsCents: number;
  };
  entries: AccountingEntry[];
  voidedPayments: PaymentRecord[];
}

export const AccountingView: React.FC<{ refreshTrigger: number }> = ({ refreshTrigger }) => {
  const [data, setData] = useState<AccountingPayload | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await apiRequest<AccountingPayload>('/api/accounting');
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load accounting records.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshTrigger]);

  if (error) {
    return <div className="rounded-md border border-red-300 bg-red-50 p-4 text-sm text-red-800">{error}</div>;
  }
  if (!data) {
    return <div className="p-6 text-sm text-slate-500">Loading accounting ledger...</div>;
  }

  const { measures } = data;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
            Accounting &amp; Accounts Receivable
          </h2>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Monitors billed charges, actual collections, receivables, other income, advance credits, and payment voids separately
          </p>
        </div>

        <button
          type="button"
          onClick={() =>
            exportToCsv(
              'wbcs-accounting-journal.csv',
              ['Date', 'Category', 'Reference', 'Consumer', 'Direction', 'Amount (PHP)', 'Notes'],
              data.entries.map((e) => [
                e.date,
                e.category,
                e.referenceNumber,
                e.consumerName,
                e.direction,
                (e.amountCents / 100).toFixed(2),
                e.notes,
              ])
            )
          }
          className="flex items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
        >
          <Download className="h-3.5 w-3.5" />
          Export Accounting Journal
        </button>
      </div>

      {/* Section 14 Financial Measures */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs text-slate-500">Total Billed Amount</div>
          <div className="mt-1 font-mono text-lg font-bold tabular-nums">{formatPeso(measures.totalBilledCents)}</div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs text-slate-500">Total Collections</div>
          <div className="mt-1 font-mono text-lg font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
            {formatPeso(measures.totalCollectionsCents)}
          </div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs text-slate-500">Outstanding Receivables</div>
          <div className="mt-1 font-mono text-lg font-bold tabular-nums text-red-700 dark:text-red-400">
            {formatPeso(measures.outstandingReceivablesCents)}
          </div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs text-slate-500">Other Income</div>
          <div className="mt-1 font-mono text-lg font-bold tabular-nums">{formatPeso(measures.otherIncomeCents)}</div>
          <div className="mt-1 text-[11px] text-slate-500">
            Pen {formatPeso(measures.penaltyIncomeCents)} · Inst {formatPeso(measures.installationIncomeCents)} · Rec{' '}
            {formatPeso(measures.reconnectionIncomeCents)}
          </div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs text-slate-500">Approved Adjustments &amp; Voids</div>
          <div className="mt-1 font-mono text-lg font-bold tabular-nums">{formatPeso(measures.adjustmentsCents)}</div>
          <div className="mt-1 text-[11px] text-slate-500">
            Credits: {formatPeso(measures.consumerAdvanceCreditsCents)} · Voids: {measures.voidedPaymentsCount}
          </div>
        </div>
      </div>

      {/* Accounting Journal Table */}
      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <h3 className="font-display text-sm font-semibold">Financial Transaction Journal</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                <th className="px-4 py-3 font-semibold">Date</th>
                <th className="px-4 py-3 font-semibold">Category</th>
                <th className="px-4 py-3 font-semibold">Reference #</th>
                <th className="px-4 py-3 font-semibold">Consumer</th>
                <th className="px-4 py-3 font-semibold">Notes</th>
                <th className="px-4 py-3 text-right font-semibold">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.entries.map((entry) => (
                <tr key={entry.id}>
                  <td className="px-4 py-2.5 font-mono text-slate-600 dark:text-slate-400">{entry.date}</td>
                  <td className="px-4 py-2.5 font-medium">{entry.category}</td>
                  <td className="px-4 py-2.5 font-mono">{entry.referenceNumber}</td>
                  <td className="px-4 py-2.5">{entry.consumerName}</td>
                  <td className="px-4 py-2.5 text-slate-600 dark:text-slate-400">{entry.notes}</td>
                  <td
                    className={`px-4 py-2.5 text-right font-mono font-semibold tabular-nums ${
                      entry.direction === 'credit'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-slate-900 dark:text-slate-100'
                    }`}
                  >
                    {formatPeso(entry.amountCents)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
