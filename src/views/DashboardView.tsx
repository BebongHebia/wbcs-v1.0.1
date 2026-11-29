import React, { useCallback, useEffect, useState } from 'react';
import { ArrowRight, RefreshCw } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { formatPeso } from '../shared/permissions.ts';
import type {
  BillRecord,
  ConsumerRecord,
  ModuleId,
  OnlinePresenceMember,
  OperationalTask,
  PaymentRecord,
  UserRole,
} from '../shared/types.ts';

interface DashboardPayload {
  hasSampleData: boolean;
  role: UserRole;
  metrics: {
    totalConsumers: number;
    activeConsumers: number;
    disconnectedConsumers: number;
    pendingInstallations: number;
    dailyCollectionsCents: number;
    monthlyCollectionsCents: number;
    totalCollectionsCents: number;
    totalUnpaidCents: number;
    overdueBillsCount: number;
    paidBillsCount: number;
    unpaidOrPartialBillsCount: number;
    pendingAdjustmentsCount: number;
    pendingComplaintsCount: number;
    openTasksCount: number;
  };
  revenueByType: Record<string, number>;
  collectionsByMethod: Record<string, number>;
  consumptionByPeriod: Record<string, number>;
  recentPayments: PaymentRecord[];
  recentConsumers: ConsumerRecord[];
  upcomingDueBills: BillRecord[];
  openTasks: OperationalTask[];
  presence: OnlinePresenceMember[];
}

interface DashboardViewProps {
  onNavigate: (mod: ModuleId) => void;
  refreshTrigger: number;
}

export const DashboardView: React.FC<DashboardViewProps> = ({ onNavigate, refreshTrigger }) => {
  const [data, setData] = useState<DashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<DashboardPayload>('/api/dashboard');
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load dashboard.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshTrigger]);

  if (loading && !data) {
    return (
      <div className="space-y-6">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 animate-pulse rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900" />
          ))}
        </div>
        <div className="h-64 animate-pulse rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="rounded-lg border border-red-300 bg-red-50 p-6 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/30 dark:text-red-200">
        {error || 'Dashboard data unavailable.'}
      </div>
    );
  }

  const { metrics } = data;
  const totalBillCount = metrics.paidBillsCount + metrics.unpaidOrPartialBillsCount;
  const paidPct = totalBillCount > 0 ? Math.round((metrics.paidBillsCount / totalBillCount) * 100) : 0;

  const periodEntries = Object.entries(data.consumptionByPeriod).sort(([a], [b]) => a.localeCompare(b));
  const maxConsumption = Math.max(1, ...periodEntries.map(([, v]) => v));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
            Operations &amp; Financial Overview
          </h2>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Computed from live database records · {metrics.openTasksCount} open operational tasks
          </p>
        </div>

        <div className="flex items-center gap-3">
          {data.hasSampleData && (
            <span className="text-xs font-medium text-amber-700 dark:text-amber-400">
              Includes Sample Prototype Records (Section 8)
            </span>
          )}
          <button
            type="button"
            onClick={() => void load()}
            className="flex items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {/* Primary KPI Strip */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Consumers</div>
          <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {metrics.totalConsumers}
          </div>
          <div className="mt-2 text-xs text-slate-600 dark:text-slate-400">
            <span className="text-emerald-700 dark:text-emerald-400">{metrics.activeConsumers} Active</span>
            <span aria-hidden="true"> · </span>
            <span className="text-red-700 dark:text-red-400">{metrics.disconnectedConsumers} Disconnected</span>
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Total Collections</div>
          <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {formatPeso(metrics.totalCollectionsCents)}
          </div>
          <div className="mt-2 text-xs text-slate-600 dark:text-slate-400">
            <span>Today: {formatPeso(metrics.dailyCollectionsCents)}</span>
            <span aria-hidden="true"> · </span>
            <span>Month: {formatPeso(metrics.monthlyCollectionsCents)}</span>
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Unpaid Balances</div>
          <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-red-700 dark:text-red-400">
            {formatPeso(metrics.totalUnpaidCents)}
          </div>
          <div className="mt-2 text-xs text-slate-600 dark:text-slate-400">
            <span>{metrics.overdueBillsCount} Overdue</span>
            <span aria-hidden="true"> · </span>
            <span>{metrics.unpaidOrPartialBillsCount} Open Bills</span>
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Pending Reviews &amp; Ops</div>
          <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {metrics.openTasksCount} Tasks
          </div>
          <div className="mt-2 text-xs text-slate-600 dark:text-slate-400">
            <span>{metrics.pendingAdjustmentsCount} Adjustments</span>
            <span aria-hidden="true"> · </span>
            <span>{metrics.pendingComplaintsCount} Complaints</span>
          </div>
        </div>
      </div>

      {/* Analytics Row */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="rounded-lg border border-slate-200 bg-white p-5 lg:col-span-5 dark:border-slate-800 dark:bg-slate-900">
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
            Paid vs. Unpaid Bills &amp; Revenue Mix
          </h3>
          <div className="mt-4">
            <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
              <span>Paid Bills ({metrics.paidBillsCount})</span>
              <span className="font-mono tabular-nums">{paidPct}% settled</span>
            </div>
            <div className="mt-2 h-2.5 w-full overflow-hidden rounded-sm bg-slate-100 dark:bg-slate-800">
              <div className="h-full bg-emerald-600" style={{ width: `${paidPct}%` }} />
            </div>
          </div>

          <div className="mt-6 space-y-2.5 border-t border-slate-100 pt-4 dark:border-slate-800">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Billed Revenue by Consumer Type
            </div>
            {Object.entries(data.revenueByType).map(([type, cents]) => (
              <div key={type} className="flex items-center justify-between text-sm">
                <span className="text-slate-700 dark:text-slate-300">{type}</span>
                <span className="font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
                  {formatPeso(cents)}
                </span>
              </div>
            ))}
          </div>

          <div className="mt-5 space-y-2.5 border-t border-slate-100 pt-4 dark:border-slate-800">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Collections by Payment Method
            </div>
            {Object.entries(data.collectionsByMethod).map(([method, cents]) => (
              <div key={method} className="flex items-center justify-between text-sm">
                <span className="text-slate-700 dark:text-slate-300">{method}</span>
                <span className="font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
                  {formatPeso(cents)}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5 lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Water Consumption Trend (m³ per Billing Period)
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('readings')}
              className="flex items-center gap-1 text-xs font-medium text-blue-800 hover:underline dark:text-blue-400"
            >
              Meter Reading
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="mt-5 space-y-3">
            {periodEntries.length === 0 ? (
              <p className="text-sm text-slate-500">No meter readings recorded yet.</p>
            ) : (
              periodEntries.map(([period, totalM3]) => (
                <div key={period} className="grid grid-cols-12 items-center gap-3 text-xs">
                  <span className="col-span-3 font-mono text-slate-600 dark:text-slate-400">{period}</span>
                  <div className="col-span-7 h-3 rounded-sm bg-slate-100 dark:bg-slate-800">
                    <div
                      className="h-full rounded-sm bg-blue-800 dark:bg-blue-500"
                      style={{ width: `${Math.round((totalM3 / maxConsumption) * 100)}%` }}
                    />
                  </div>
                  <span className="col-span-2 text-right font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
                    {totalM3} m³
                  </span>
                </div>
              ))
            )}
          </div>

          <div className="mt-6 border-t border-slate-100 pt-4 dark:border-slate-800">
            <div className="mb-3 flex items-center justify-between">
              <h4 className="font-display text-xs font-semibold text-slate-900 dark:text-slate-100">
                Upcoming &amp; Open Due Dates
              </h4>
              <span className="text-xs text-slate-500">{metrics.pendingInstallations} pending installations</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                    <th className="py-2 font-medium">Bill No.</th>
                    <th className="py-2 font-medium">Consumer</th>
                    <th className="py-2 font-medium">Due Date</th>
                    <th className="py-2 text-right font-medium">Remaining</th>
                    <th className="py-2 text-right font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {data.upcomingDueBills.map((bill) => (
                    <tr key={bill.id}>
                      <td className="py-2 font-mono text-slate-900 dark:text-slate-100">{bill.billNumber}</td>
                      <td className="py-2 text-slate-700 dark:text-slate-300">{bill.consumerName}</td>
                      <td className="py-2 font-mono text-slate-600 dark:text-slate-400">{bill.dueDate}</td>
                      <td className="py-2 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                        {formatPeso(bill.remainingBalanceCents)}
                      </td>
                      <td
                        className={`py-2 text-right font-medium ${
                          bill.status === 'Overdue'
                            ? 'text-red-700 dark:text-red-400'
                            : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {bill.status}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>

      {/* Automated Task Tracking Queue & Recent Payments */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="rounded-lg border border-slate-200 bg-white p-5 lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Automated Operational Task Queue
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('tasks')}
              className="flex items-center gap-1 text-xs font-medium text-blue-800 hover:underline dark:text-blue-400"
            >
              Open Task Board
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {data.openTasks.length === 0 ? (
              <p className="py-6 text-center text-sm text-slate-500">All automated operational tasks are complete.</p>
            ) : (
              data.openTasks.map((task) => (
                <div key={task.id} className="flex items-start justify-between gap-4 py-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span className="font-mono font-medium text-slate-700 dark:text-slate-300">
                        {task.taskCode}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>Assigned: {task.assignedRole}</span>
                      <span aria-hidden="true">·</span>
                      <span>Due {task.dueDate}</span>
                    </div>
                    <div className="mt-0.5 text-sm font-medium text-slate-900 dark:text-slate-100">
                      {task.title}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div
                      className={`text-xs font-semibold ${
                        task.status === 'Needs Approval'
                          ? 'text-red-700 dark:text-red-400'
                          : task.status === 'In Progress'
                          ? 'text-blue-800 dark:text-blue-400'
                          : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {task.status}
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500">{task.priority} Priority</div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5 lg:col-span-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Recent Confirmed Payments
            </h3>
            <span className="text-xs text-slate-500">{data.presence.length} online staff</span>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {data.recentPayments.length === 0 ? (
              <p className="py-6 text-center text-sm text-slate-500">No confirmed payments yet.</p>
            ) : (
              data.recentPayments.map((pay) => (
                <div key={pay.id} className="flex items-center justify-between py-2.5 text-xs">
                  <div>
                    <div className="font-medium text-slate-900 dark:text-slate-100">{pay.consumerName}</div>
                    <div className="text-slate-500">
                      <span className="font-mono">{pay.receiptNumber}</span> · {pay.method}
                    </div>
                  </div>
                  <div className="text-right font-mono font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                    {formatPeso(pay.amountCents)}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
