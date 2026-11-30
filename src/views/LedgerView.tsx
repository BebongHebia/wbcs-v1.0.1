import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, Printer, RotateCcw, Search } from 'lucide-react';
import { apiRequest, exportToCsv } from '../lib/api.ts';
import { formatPeso, STANDARD_ZONES } from '../shared/permissions.ts';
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
  const [zones, setZones] = useState<string[]>([...STANDARD_ZONES]);
  const [consumerSearch, setConsumerSearch] = useState('');
  const [zoneFilter, setZoneFilter] = useState('');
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
      const res = await apiRequest<{ consumers: ConsumerRecord[]; zones?: string[] }>(
        '/api/consumers?includeArchived=true'
      );
      setConsumers(res.consumers);
      setZones(Array.from(new Set([...STANDARD_ZONES, ...(res.zones || [])])));
      if (!consumerId && res.consumers[0]) {
        const sortedFirst = [...res.consumers].sort((a, b) =>
          `${a.lastName}, ${a.firstName}`.localeCompare(`${b.lastName}, ${b.firstName}`)
        )[0];
        if (sortedFirst) setConsumerId(sortedFirst.id);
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

  // Alphabetical & zone-filtered consumer list for the selection table
  const alphabeticalFilteredConsumers = useMemo(() => {
    const q = consumerSearch.trim().toLowerCase();
    return [...consumers]
      .filter((c) => {
        if (zoneFilter && c.purokZone !== zoneFilter) return false;
        if (!q) return true;
        const fullName = `${c.lastName}, ${c.firstName} ${c.middleName || ''}`.toLowerCase();
        const normalName = `${c.firstName} ${c.middleName || ''} ${c.lastName}`.toLowerCase();
        return (
          fullName.includes(q) ||
          normalName.includes(q) ||
          c.accountNumber.toLowerCase().includes(q) ||
          c.meterNumber.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const nameA = `${a.lastName}, ${a.firstName} ${a.middleName || ''}`.trim();
        const nameB = `${b.lastName}, ${b.firstName} ${b.middleName || ''}`.trim();
        return nameA.localeCompare(nameB, undefined, { sensitivity: 'base' });
      });
  }, [consumers, consumerSearch, zoneFilter]);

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

      {/* Alphabetical & Zone-Filtered Consumer Selection Table */}
      <section className="no-print overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="border-b border-slate-200 p-4 dark:border-slate-800">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Select Consumer Account — Alphabetical ({alphabeticalFilteredConsumers.length})
            </h3>
            {(consumerSearch || zoneFilter) && (
              <button
                type="button"
                onClick={() => {
                  setConsumerSearch('');
                  setZoneFilter('');
                }}
                className="inline-flex items-center gap-1 text-xs font-medium text-blue-800 hover:underline dark:text-blue-400"
              >
                <RotateCcw className="h-3 w-3" />
                Reset Filter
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

        <div className="max-h-56 overflow-x-auto overflow-y-auto">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 z-10">
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                <th className="px-4 py-2.5 font-semibold">Consumer Name (A–Z)</th>
                <th className="px-4 py-2.5 font-semibold">Account #</th>
                <th className="px-4 py-2.5 font-semibold">Zone</th>
                <th className="px-4 py-2.5 font-semibold">Type</th>
                <th className="px-4 py-2.5 font-semibold">Meter #</th>
                <th className="px-4 py-2.5 font-semibold">Status</th>
                <th className="px-4 py-2.5 text-right font-semibold">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {alphabeticalFilteredConsumers.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-6 text-center text-slate-500">
                    No consumer accounts match the zone or search filter.
                  </td>
                </tr>
              ) : (
                alphabeticalFilteredConsumers.map((c) => {
                  const isSelected = c.id === consumerId;
                  return (
                    <tr
                      key={c.id}
                      onClick={() => setConsumerId(c.id)}
                      className={`cursor-pointer ${
                        isSelected ? '!bg-blue-50/90 dark:!bg-blue-950/50' : ''
                      }`}
                    >
                      <td className="px-4 py-2 font-medium text-slate-900 dark:text-slate-100">
                        {c.lastName}, {c.firstName} {c.middleName || ''}
                      </td>
                      <td className="px-4 py-2 font-mono font-semibold text-blue-800 dark:text-blue-400">
                        {c.accountNumber}
                      </td>
                      <td className="px-4 py-2">{c.purokZone}</td>
                      <td className="px-4 py-2">{c.consumerType}</td>
                      <td className="px-4 py-2 font-mono text-slate-600 dark:text-slate-400">
                        {c.meterNumber}
                      </td>
                      <td className="px-4 py-2">{c.accountStatus}</td>
                      <td className="px-4 py-2 text-right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setConsumerId(c.id);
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

      <div className="no-print grid gap-3 rounded-lg border border-slate-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-4 dark:border-slate-800 dark:bg-slate-900">
        <div>
          <label className="block text-[11px] font-medium text-slate-500">Consumer Account</label>
          <select
            value={consumerId}
            onChange={(e) => setConsumerId(e.target.value)}
            className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
          >
            {alphabeticalFilteredConsumers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.accountNumber} — {c.lastName}, {c.firstName}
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
