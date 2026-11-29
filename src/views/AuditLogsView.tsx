import React, { useCallback, useEffect, useState } from 'react';
import { Download, Search } from 'lucide-react';
import { apiRequest, exportToCsv } from '../lib/api.ts';
import type { AuditLogRecord } from '../shared/types.ts';

export const AuditLogsView: React.FC<{ refreshTrigger: number }> = ({ refreshTrigger }) => {
  const [logs, setLogs] = useState<AuditLogRecord[]>([]);
  const [query, setQuery] = useState('');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await apiRequest<{ auditLogs: AuditLogRecord[] }>('/api/audit-logs');
      setLogs(res.auditLogs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load audit logs.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshTrigger]);

  const filtered = logs.filter((l) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      l.userName.toLowerCase().includes(q) ||
      l.action.toLowerCase().includes(q) ||
      l.module.toLowerCase().includes(q) ||
      l.affectedRecord.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
            Audit Trail &amp; Transaction Security Logs
          </h2>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Immutable record of financial corrections, payment voids, adjustments, and system configuration changes
          </p>
        </div>

        <button
          type="button"
          onClick={() =>
            exportToCsv(
              'wbcs-audit-logs.csv',
              ['Timestamp', 'User', 'Role', 'Module', 'Action', 'Affected Record', 'Previous', 'New'],
              filtered.map((l) => [
                l.timestamp,
                l.userName,
                l.userRole,
                l.module,
                l.action,
                l.affectedRecord,
                l.previousValue || '',
                l.newValue || '',
              ])
            )
          }
          className="flex items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
        >
          <Download className="h-3.5 w-3.5" />
          Export Audit CSV
        </button>
      </div>

      {error && (
        <div className="rounded-md border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      )}

      <div className="relative max-w-sm">
        <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Filter by user, action, module, or record..."
          className="w-full rounded-md border border-slate-300 bg-white py-2 pr-3 pl-9 text-xs dark:border-slate-700 dark:bg-slate-900"
        />
      </div>

      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                <th className="px-4 py-3 font-semibold">Timestamp</th>
                <th className="px-4 py-3 font-semibold">User &amp; Role</th>
                <th className="px-4 py-3 font-semibold">Module</th>
                <th className="px-4 py-3 font-semibold">Action</th>
                <th className="px-4 py-3 font-semibold">Affected Record</th>
                <th className="px-4 py-3 font-semibold">Previous → New Value</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filtered.map((l) => (
                <tr key={l.id}>
                  <td className="px-4 py-2.5 font-mono text-slate-500">
                    {new Date(l.timestamp).toLocaleString()}
                  </td>
                  <td className="px-4 py-2.5">
                    <span className="font-medium text-slate-900 dark:text-slate-100">{l.userName}</span>{' '}
                    <span className="text-slate-500">({l.userRole})</span>
                  </td>
                  <td className="px-4 py-2.5 font-medium">{l.module}</td>
                  <td className="px-4 py-2.5">{l.action}</td>
                  <td className="px-4 py-2.5 font-mono">{l.affectedRecord}</td>
                  <td className="px-4 py-2.5 text-slate-600 dark:text-slate-400">
                    {l.previousValue || l.newValue ? `${l.previousValue || '—'} → ${l.newValue || '—'}` : '—'}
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
