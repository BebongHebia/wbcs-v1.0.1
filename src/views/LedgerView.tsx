import React, { useCallback, useEffect, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import { apiRequest, exportToCsv } from '../lib/api.ts';
import { formatPeso } from '../shared/permissions.ts';
import type { ConsumerLedgerEntry, ConsumerRecord, SystemSettings } from '../shared/types.ts';

interface LedgerViewProps {
  settings: SystemSettings;
  initialConsumerId?: string | null;
  refreshTrigger: number;
}

export const LedgerView: React.FC<LedgerViewProps> = ({
  settings,
  initialConsumerId,
  refreshTrigger,
}) => {
  const [consumers, setConsumers] = useState<ConsumerRecord[]>([]);
  const [consumerId, setConsumerId] = useState(initialConsumerId || '');
  const [selectedConsumer, setSelectedConsumer] = useState<ConsumerRecord | null>(null);
  const [entries, setEntries] = useState<ConsumerLedgerEntry[]>([]);
  const [typeFilter, setTypeFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (initialConsumerId) setConsumerId(initialConsumerId);
  }, [initialConsumerId]);

  const loadConsumers = useCallback(async () => {
    try {
      const res = await apiRequest<{ consumers: ConsumerRecord[] }>('/api/consumers?includeArchived=true');
      setConsumers(res.consumers);
      if (!consumerId && res.consumers[0]) {
        setConsumerId(res.consumers[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load consumers.');
    }
  }, [consumerId]);

  const loadLedger = useCallback(async () => {
    if (!consumerId) return;
    try {
      const params = new URLSearchParams();
      if (typeFilter) params.set('type', typeFilter);
      if (fromDate) params.set('from', fromDate);
      if (toDate) params.set('to', toDate);
      const res = await apiRequest<{ consumer: ConsumerRecord; entries: ConsumerLedgerEntry[] }>(
        `/api/ledger/${consumerId}?${params.toString()}`
      );
      setSelectedConsumer(res.consumer);
      setEntries(res.entries);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load ledger.');
    }
  }, [consumerId, typeFilter, fromDate, toDate]);

  useEffect(() => {
    void loadConsumers();
  }, [loadConsumers]);

  useEffect(() => {
    void loadLedger();
  }, [loadLedger, refreshTrigger]);

  const handleExport = () => {
    if (!selectedConsumer) return;
    exportToCsv(
      `ledger-${selectedConsumer.accountNumber}.csv`,
      ['Date', 'Transaction Type', 'Description', 'Source Reference', 'Debit (PHP)', 'Credit (PHP)', 'Running Balance (PHP)'],
      entries.map((e) => [
        e.date,
        e.type,
        e.description,
        e.sourceReference,
        (e.debitCents / 100).toFixed(2),
        (e.creditCents / 100).toFixed(2),
        (e.runningBalanceCents / 100).toFixed(2),
      ])
    );
  };

  return (
    <div className="space-y-6">
      <div className="no-print flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
            Consumer Ledger &amp; Statements
          </h2>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Chronological debit/credit history with traceable source transactions and automatic running balances
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleExport}
            disabled={entries.length === 0}
            className="flex items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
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
            Print Statement
          </button>
        </div>
      </div>

      {error && (
        <div className="no-print rounded-md border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/30 dark:text-red-200">
          {error}
        </div>
      )}

      <div className="no-print grid gap-3 rounded-lg border border-slate-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-4 dark:border-slate-800 dark:bg-slate-900">
        <div>
          <label className="block text-[11px] font-medium text-slate-500">Consumer Account</label>
          <select
            value={consumerId}
            onChange={(e) => setConsumerId(e.target.value)}
            className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
          >
            {consumers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.accountNumber} — {c.firstName} {c.lastName}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-medium text-slate-500">Transaction Type</label>
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="">All Types</option>
            <option value="Water Bill">Water Bill</option>
            <option value="Payment">Payment</option>
            <option value="Penalty">Penalty</option>
            <option value="Adjustment">Adjustment</option>
            <option value="Installation Fee">Installation Fee</option>
            <option value="Reconnection Fee">Reconnection Fee</option>
            <option value="Void Reversal">Void Reversal</option>
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-medium text-slate-500">From Date</label>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
          />
        </div>

        <div>
          <label className="block text-[11px] font-medium text-slate-500">To Date</label>
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
          />
        </div>
      </div>

      {/* Printable Statement Header */}
      {selectedConsumer && (
        <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800">
            <div>
              <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                {settings.providerName} · Consumer Statement of Account
              </div>
              <h3 className="mt-1 font-display text-lg font-bold text-slate-900 dark:text-slate-100">
                {selectedConsumer.firstName} {selectedConsumer.middleName ? `${selectedConsumer.middleName} ` : ''}
                {selectedConsumer.lastName}
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Account <span className="font-mono">{selectedConsumer.accountNumber}</span> · Meter{' '}
                <span className="font-mono">{selectedConsumer.meterNumber}</span> · {selectedConsumer.address} (
                {selectedConsumer.purokZone})
              </p>
            </div>
            <div className="text-right">
              <div className="text-xs text-slate-500">Current Ledger Balance</div>
              <div className="mt-0.5 font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
                {formatPeso(entries.length > 0 ? entries[entries.length - 1].runningBalanceCents : 0)}
              </div>
            </div>
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                  <th className="py-2.5 font-semibold">Date</th>
                  <th className="py-2.5 font-semibold">Transaction</th>
                  <th className="py-2.5 font-semibold">Source Ref</th>
                  <th className="py-2.5 font-semibold">Description</th>
                  <th className="py-2.5 text-right font-semibold">Debit</th>
                  <th className="py-2.5 text-right font-semibold">Credit</th>
                  <th className="py-2.5 text-right font-semibold">Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {entries.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-500">
                      No ledger transactions recorded for this filter.
                    </td>
                  </tr>
                ) : (
                  entries.map((e) => (
                    <tr key={e.id}>
                      <td className="py-2.5 font-mono text-slate-600 dark:text-slate-400">{e.date}</td>
                      <td className="py-2.5 font-medium text-slate-900 dark:text-slate-100">{e.type}</td>
                      <td className="py-2.5 font-mono text-blue-800 dark:text-blue-400">{e.sourceReference}</td>
                      <td className="py-2.5 text-slate-600 dark:text-slate-300">{e.description}</td>
                      <td className="py-2.5 text-right font-mono tabular-nums">
                        {e.debitCents > 0 ? formatPeso(e.debitCents) : '—'}
                      </td>
                      <td className="py-2.5 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                        {e.creditCents > 0 ? formatPeso(e.creditCents) : '—'}
                      </td>
                      <td className="py-2.5 text-right font-mono font-semibold tabular-nums">
                        {formatPeso(e.runningBalanceCents)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
