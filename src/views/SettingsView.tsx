import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Database, Download, Plus, RefreshCw, Save, ShieldCheck, Trash2, Upload, X } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { showErrorAlert, showSuccessToast, showWarningAlert } from '../lib/swal.ts';
import { formatPeso } from '../shared/permissions.ts';
import type { SystemSettings, UserRecord, WaterRateConfig } from '../shared/types.ts';

interface ModuleCounts {
  users: number;
  employees: number;
  consumers: number;
  readings: number;
  bills: number;
  payments: number;
  installations: number;
  inventoryItems: number;
  complaints: number;
  tasks: number;
}

interface BackupStatus {
  jsonStore: string;
  mysql: {
    enabled: boolean;
    host?: string;
    port?: number;
    database?: string;
    lastSyncAt?: string | null;
    lastSyncDirection?: 'mysql-to-json' | 'json-to-mysql' | null;
    lastSyncError?: string | null;
  };
  jsonCounts: ModuleCounts;
  mysqlCounts: ModuleCounts | null;
  inSync: boolean;
  autoSyncMysqlToJson: boolean;
  totalUsers: number;
  adminUsers: number;
  nonAdminUsers: number;
}

interface SyncMysqlToJsonResponse {
  ok: boolean;
  enabled: boolean;
  synced: boolean;
  error?: string;
  syncedAt: string;
  counts: ModuleCounts;
}

interface ResetDatabaseResponse {
  ok: boolean;
  jsonCleared: boolean;
  mysqlEnabled: boolean;
  mysqlSynced: boolean;
  mysqlError?: string;
  preservedUsersCount: number;
  deletedUsersCount: number;
  revokedSessionsCount: number;
}

interface SettingsViewProps {
  user: UserRecord;
  onSettingsSaved: (settings: SystemSettings) => void;
  refreshTrigger: number;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  user,
  onSettingsSaved,
  refreshTrigger,
}) => {
  const [settings, setSettings] = useState<SystemSettings | null>(null);
  const [rates, setRates] = useState<WaterRateConfig[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [newRate, setNewRate] = useState({
    consumerType: 'Residential',
    minimumCubicMeters: '10',
    minimumChargePesos: '90',
    excessRatePesos: '11',
    effectiveDate: new Date().toISOString().slice(0, 10),
  });

  const [backupStatus, setBackupStatus] = useState<BackupStatus | null>(null);
  const [syncingMysqlToJson, setSyncingMysqlToJson] = useState(false);
  const [updatingAutoSync, setUpdatingAutoSync] = useState(false);
  const [wipeModalOpen, setWipeModalOpen] = useState(false);
  const [wipeKeepOnlyAdminUsers, setWipeKeepOnlyAdminUsers] = useState(true);
  const [wipeConfirmText, setWipeConfirmText] = useState('');
  const [wiping, setWiping] = useState(false);

  const isAdmin = user.role === 'Admin';

  const load = useCallback(async () => {
    try {
      const [settingsRes, statusRes] = await Promise.all([
        apiRequest<{ settings: SystemSettings; rates: WaterRateConfig[] }>('/api/settings'),
        isAdmin ? apiRequest<BackupStatus>('/api/backup/status') : Promise.resolve(null),
      ]);
      setSettings(settingsRes.settings);
      setRates(settingsRes.rates);
      if (statusRes) {
        setBackupStatus(statusRes);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load settings.');
    }
  }, [isAdmin]);

  useEffect(() => {
    void load();
  }, [load, refreshTrigger]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ settings: SystemSettings }>('/api/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          providerName: settings.providerName,
          providerAddress: settings.providerAddress,
          receiptPrefix: settings.receiptPrefix,
          billPrefix: settings.billPrefix,
          minimumInstallmentPesos: settings.minimumInstallmentCents / 100,
          reconnectionFeePesos: settings.reconnectionFeeCents / 100,
          standardInstallationFeePesos: settings.standardInstallationFeeCents / 100,
          penaltyPercentage: settings.penaltyPercentage,
          penaltyBasis: settings.penaltyBasis,
          penaltyFrequency: settings.penaltyFrequency,
          penaltyGracePeriodDays: settings.penaltyGracePeriodDays,
          maxPenaltyPesos: settings.maxPenaltyCents / 100,
          disconnectionOverdueDaysThreshold: settings.disconnectionOverdueDaysThreshold,
          disconnectionUnpaidBillsThreshold: settings.disconnectionUnpaidBillsThreshold,
          dueDateDaysAfterBilling: settings.dueDateDaysAfterBilling,
          billingCycle: settings.billingCycle,
          abnormalConsumptionMultiplier: settings.abnormalConsumptionMultiplier,
          sessionTimeoutMinutes: settings.sessionTimeoutMinutes,
        }),
      });
      setSettings(res.settings);
      onSettingsSaved(res.settings);
      setNotice('System configuration saved and logged to the Audit Trail.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save settings.');
    }
  };

  const handleAddRate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await apiRequest('/api/rates', {
        method: 'POST',
        body: JSON.stringify({
          consumerType: newRate.consumerType,
          minimumCubicMeters: Number(newRate.minimumCubicMeters),
          minimumChargePesos: Number(newRate.minimumChargePesos),
          excessRatePesos: Number(newRate.excessRatePesos),
          effectiveDate: newRate.effectiveDate,
        }),
      });
      setNotice('New water rate schedule added (finalized historical bills remain unchanged).');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save water rate.');
    }
  };

  const handleExportBackup = async () => {
    try {
      const data = await apiRequest<unknown>('/api/backup/export');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `wbcs-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Backup export failed.');
    }
  };

  const handleDownloadMysqlSchema = async () => {
    try {
      const sql = await apiRequest<string>('/api/backup/mysql-schema');
      const blob = new Blob([sql], { type: 'text/sql' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'wbcs_mysql_schema.sql';
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Schema download failed.');
    }
  };

  const handleRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      await apiRequest('/api/backup/restore', {
        method: 'POST',
        body: JSON.stringify(parsed),
      });
      setNotice('Database backup restored cleanly.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid backup file.');
    }
  };

  const handleSyncMysqlToJson = async () => {
    if (!isAdmin) return;
    setError(null);
    setNotice(null);
    setSyncingMysqlToJson(true);
    try {
      const res = await apiRequest<SyncMysqlToJsonResponse>('/api/backup/sync-mysql-to-json', {
        method: 'POST',
      });
      const summary = `JSON data file synchronized from MySQL (${res.counts.consumers} consumers, ${res.counts.readings} readings, ${res.counts.bills} bills, ${res.counts.payments} payments).`;
      await showSuccessToast('MySQL → JSON Synced', summary);
      setNotice(summary);
      await load();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to sync MySQL to JSON data file.';
      setError(msg);
      await showErrorAlert('Sync Failed', msg);
    } finally {
      setSyncingMysqlToJson(false);
    }
  };

  const handleToggleAutoSync = async (enabled: boolean) => {
    if (!isAdmin) return;
    setUpdatingAutoSync(true);
    setError(null);
    try {
      await apiRequest('/api/backup/auto-sync', {
        method: 'PATCH',
        body: JSON.stringify({ enabled }),
      });
      await load();
      await showSuccessToast(
        enabled ? 'Auto-Sync Enabled' : 'Auto-Sync Paused',
        enabled
          ? 'External MySQL updates will automatically sync to the JSON data file.'
          : 'JSON data file will sync from MySQL only on startup or manual sync.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update auto-sync setting.');
    } finally {
      setUpdatingAutoSync(false);
    }
  };

  const openWipeModal = () => {
    setWipeKeepOnlyAdminUsers(true);
    setWipeConfirmText('');
    setWipeModalOpen(true);
  };

  const handleConfirmDatabaseWipe = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || wipeConfirmText.trim().toUpperCase() !== 'DELETE ALL') return;
    setError(null);
    setNotice(null);
    setWiping(true);
    try {
      const result = await apiRequest<ResetDatabaseResponse>('/api/backup/reset-clean', {
        method: 'POST',
        body: JSON.stringify({
          keepOnlyAdminUsers: wipeKeepOnlyAdminUsers,
          confirmationText: wipeConfirmText.trim(),
        }),
      });
      setWipeModalOpen(false);
      setWipeConfirmText('');

      const mysqlSummary = result.mysqlEnabled
        ? result.mysqlSynced
          ? 'MySQL database wiped and synced.'
          : `MySQL sync error: ${result.mysqlError || 'Unknown error'}`
        : 'MySQL is currently inactive (JSON store wiped).';

      const summaryText = `JSON database wiped. ${mysqlSummary} Preserved ${result.preservedUsersCount} user account(s); removed ${result.deletedUsersCount} non-Admin account(s).`;

      if (result.mysqlEnabled && !result.mysqlSynced) {
        await showWarningAlert('JSON Wiped With MySQL Warning', summaryText);
      } else {
        await showSuccessToast('Databases Cleared', summaryText);
      }
      setNotice(summaryText);
      await load();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to clear database data.';
      setError(msg);
      await showErrorAlert('Reset Failed', msg);
    } finally {
      setWiping(false);
    }
  };

  if (!settings) return <div className="p-6 text-sm text-slate-500">Loading settings...</div>;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
          System Settings, Water Rates &amp; Backup
        </h2>
        <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
          All configuration changes are logged with previous/new values · Changing rates never alters previously generated bills
        </p>
      </div>

      {error && (
        <div className="rounded-md border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/30 dark:text-red-200">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-md border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200">
          {notice}
        </div>
      )}

      {/* Water Rates Configuration (Section 5.2) */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="rounded-lg border border-slate-200 bg-white p-5 lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
          <h3 className="font-display text-sm font-semibold">Active &amp; Historical Water Rate Schedule</h3>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                  <th className="py-2">Consumer Type</th>
                  <th className="py-2 text-right">Min m³</th>
                  <th className="py-2 text-right">Min Charge</th>
                  <th className="py-2 text-right">Excess / m³</th>
                  <th className="py-2 text-right">Effective Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {rates.map((r) => (
                  <tr key={r.id}>
                    <td className="py-2 font-medium">{r.consumerType}</td>
                    <td className="py-2 text-right font-mono tabular-nums">{r.minimumCubicMeters} m³</td>
                    <td className="py-2 text-right font-mono tabular-nums">{formatPeso(r.minimumChargeCents)}</td>
                    <td className="py-2 text-right font-mono tabular-nums">{formatPeso(r.excessRatePerCubicCents)}</td>
                    <td className="py-2 text-right font-mono">{r.effectiveDate}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <form
          onSubmit={handleAddRate}
          className="rounded-lg border border-slate-200 bg-white p-5 lg:col-span-5 dark:border-slate-800 dark:bg-slate-900"
        >
          <h3 className="font-display text-sm font-semibold">Publish New Rate Schedule</h3>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium">Consumer Classification</label>
              <select
                value={newRate.consumerType}
                onChange={(e) => setNewRate({ ...newRate, consumerType: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                {settings.consumerTypes.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium">Min Cubic Meters</label>
              <input
                type="number"
                required
                min={1}
                value={newRate.minimumCubicMeters}
                onChange={(e) => setNewRate({ ...newRate, minimumCubicMeters: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium">Minimum Charge (₱)</label>
              <input
                type="number"
                required
                min={0}
                step="0.01"
                value={newRate.minimumChargePesos}
                onChange={(e) => setNewRate({ ...newRate, minimumChargePesos: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium">Excess Rate / m³ (₱)</label>
              <input
                type="number"
                required
                min={0}
                step="0.01"
                value={newRate.excessRatePesos}
                onChange={(e) => setNewRate({ ...newRate, excessRatePesos: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium">Effective Date</label>
              <input
                type="date"
                required
                value={newRate.effectiveDate}
                onChange={(e) => setNewRate({ ...newRate, effectiveDate: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
          </div>
          <button
            type="submit"
            className="mt-4 flex w-full items-center justify-center gap-1.5 rounded-md bg-blue-900 px-4 py-2 text-xs font-medium text-white hover:bg-blue-950"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Effective Rate
          </button>
        </form>
      </div>

      {/* System Rules Form (Section 15) */}
      <form
        onSubmit={handleSaveSettings}
        className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
      >
        <h3 className="font-display text-sm font-semibold">Operational, Penalty &amp; Security Policies</h3>
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium">Water Provider Name (Admin Only)</label>
            <input
              type="text"
              disabled={!isAdmin}
              value={settings.providerName}
              onChange={(e) => setSettings({ ...settings, providerName: e.target.value })}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-xs font-medium">Bill Prefix (Admin Only)</label>
            <input
              type="text"
              disabled={!isAdmin}
              value={settings.billPrefix}
              onChange={(e) => setSettings({ ...settings, billPrefix: e.target.value })}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-xs font-medium">Receipt Prefix (Admin Only)</label>
            <input
              type="text"
              disabled={!isAdmin}
              value={settings.receiptPrefix}
              onChange={(e) => setSettings({ ...settings, receiptPrefix: e.target.value })}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-xs font-medium">Minimum Installment (₱)</label>
            <input
              type="number"
              value={settings.minimumInstallmentCents / 100}
              onChange={(e) => setSettings({ ...settings, minimumInstallmentCents: Math.round(Number(e.target.value) * 100) })}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-xs font-medium">Reconnection Fee (₱)</label>
            <input
              type="number"
              value={settings.reconnectionFeeCents / 100}
              onChange={(e) => setSettings({ ...settings, reconnectionFeeCents: Math.round(Number(e.target.value) * 100) })}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-xs font-medium">Standard Installation Fee (₱)</label>
            <input
              type="number"
              value={settings.standardInstallationFeeCents / 100}
              onChange={(e) => setSettings({ ...settings, standardInstallationFeeCents: Math.round(Number(e.target.value) * 100) })}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-xs font-medium">Penalty Percentage (%)</label>
            <input
              type="number"
              step="0.5"
              value={settings.penaltyPercentage}
              onChange={(e) => setSettings({ ...settings, penaltyPercentage: Number(e.target.value) })}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-xs font-medium">Penalty Grace Period (Days)</label>
            <input
              type="number"
              value={settings.penaltyGracePeriodDays}
              onChange={(e) => setSettings({ ...settings, penaltyGracePeriodDays: Number(e.target.value) })}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-xs font-medium">Disconnection Threshold (Overdue Days)</label>
            <input
              type="number"
              value={settings.disconnectionOverdueDaysThreshold}
              onChange={(e) => setSettings({ ...settings, disconnectionOverdueDaysThreshold: Number(e.target.value) })}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-xs font-medium">Abnormal Reading Multiplier (× Avg)</label>
            <input
              type="number"
              step="0.05"
              value={settings.abnormalConsumptionMultiplier}
              onChange={(e) => setSettings({ ...settings, abnormalConsumptionMultiplier: Number(e.target.value) })}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-xs font-medium">Session Inactivity Timeout (Mins)</label>
            <input
              type="number"
              min={5}
              disabled={!isAdmin}
              value={settings.sessionTimeoutMinutes}
              onChange={(e) => setSettings({ ...settings, sessionTimeoutMinutes: Number(e.target.value) })}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950"
            />
          </div>
        </div>
        <div className="mt-5 flex justify-end">
          <button
            type="submit"
            className="flex items-center gap-1.5 rounded-md bg-blue-900 px-4 py-2 text-xs font-medium text-white hover:bg-blue-950"
          >
            <Save className="h-3.5 w-3.5" />
            Save System Configuration
          </button>
        </div>
      </form>

      {/* Admin Backup & Restore (Section 20) */}
      {isAdmin && (
        <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Database className="h-4 w-4 text-blue-800 dark:text-blue-400" />
              <h3 className="font-display text-sm font-semibold">
                Database Backup, JSON &amp; MySQL Storage Control (Admin Only)
              </h3>
            </div>
            <span className="inline-flex items-center gap-1 rounded bg-blue-50 px-2.5 py-1 text-[11px] font-medium text-blue-900 dark:bg-blue-950/60 dark:text-blue-200">
              <ShieldCheck className="h-3.5 w-3.5" />
              Admin-Only Access
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Export operational JSON snapshots, restore from backup, download the MySQL DDL schema, or perform a full JSON + MySQL database wipe preserving only Admin account(s).
          </p>

          {backupStatus && (
            <div className="mt-3 space-y-3">
              <div className="grid gap-2 rounded-md border border-slate-200 bg-slate-50 p-3 text-xs sm:grid-cols-3 dark:border-slate-800 dark:bg-slate-950/60">
                <div>
                  <span className="block text-[11px] font-medium text-slate-500">JSON Datafile</span>
                  <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                    Active ({backupStatus.jsonStore})
                  </span>
                </div>
                <div>
                  <span className="block text-[11px] font-medium text-slate-500">MySQL Database (Primary Source)</span>
                  {backupStatus.mysql.enabled ? (
                    <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                      Connected ({backupStatus.mysql.host}:{backupStatus.mysql.port}/{backupStatus.mysql.database})
                    </span>
                  ) : (
                    <span className="font-mono font-semibold text-amber-700 dark:text-amber-400">
                      Inactive (Local JSON Fallback)
                    </span>
                  )}
                </div>
                <div>
                  <span className="block text-[11px] font-medium text-slate-500">MySQL → JSON Sync Status</span>
                  {backupStatus.mysql.enabled ? (
                    <span className="inline-flex items-center gap-1 font-semibold">
                      {backupStatus.inSync ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          In Sync
                        </span>
                      ) : (
                        <span className="text-amber-700 dark:text-amber-400">Sync Recommended</span>
                      )}
                      {backupStatus.mysql.lastSyncAt && (
                        <span className="font-mono text-[11px] font-normal text-slate-500">
                          · {new Date(backupStatus.mysql.lastSyncAt).toLocaleTimeString()}
                        </span>
                      )}
                    </span>
                  ) : (
                    <span className="text-slate-600 dark:text-slate-400">
                      {backupStatus.adminUsers} Admin · {backupStatus.nonAdminUsers} Staff/Other
                    </span>
                  )}
                </div>
              </div>

              {/* MySQL -> JSON Datafile Comparison & Auto-Sync Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-blue-200 bg-blue-50/70 px-3.5 py-2.5 text-xs dark:border-blue-900/60 dark:bg-blue-950/30">
                <div className="space-y-0.5">
                  <div className="font-semibold text-blue-950 dark:text-blue-100">
                    MySQL → JSON Datafile Synchronization ({backupStatus.adminUsers} Admin · {backupStatus.nonAdminUsers} Staff)
                  </div>
                  <div className="font-mono text-[11px] text-slate-600 dark:text-slate-300">
                    JSON: {backupStatus.jsonCounts.consumers} consumers, {backupStatus.jsonCounts.readings} readings, {backupStatus.jsonCounts.bills} bills, {backupStatus.jsonCounts.payments} payments
                    {backupStatus.mysqlCounts && (
                      <>
                        {' · '}
                        MySQL: {backupStatus.mysqlCounts.consumers} consumers, {backupStatus.mysqlCounts.readings} readings, {backupStatus.mysqlCounts.bills} bills, {backupStatus.mysqlCounts.payments} payments
                      </>
                    )}
                  </div>
                </div>
                <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200">
                  <input
                    type="checkbox"
                    disabled={updatingAutoSync}
                    checked={backupStatus.autoSyncMysqlToJson}
                    onChange={(e) => void handleToggleAutoSync(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-blue-800 focus:ring-blue-800"
                  />
                  Auto-sync MySQL → JSON
                </label>
              </div>
            </div>
          )}

          <div className="mt-4 flex flex-wrap gap-3">
            <button
              type="button"
              disabled={syncingMysqlToJson}
              onClick={() => void handleSyncMysqlToJson()}
              className="flex items-center gap-1.5 rounded-md bg-blue-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-950 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncingMysqlToJson ? 'animate-spin' : ''}`} />
              {syncingMysqlToJson ? 'Syncing MySQL → JSON...' : 'Sync MySQL → JSON Datafile'}
            </button>
            <button
              type="button"
              onClick={() => void handleExportBackup()}
              className="flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
            >
              <Download className="h-3.5 w-3.5" />
              Export JSON Backup
            </button>
            <label className="flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200">
              <Upload className="h-3.5 w-3.5" />
              Restore from JSON
              <input type="file" accept="application/json" onChange={(e) => void handleRestoreFile(e)} className="hidden" />
            </label>
            <button
              type="button"
              onClick={() => void handleDownloadMysqlSchema()}
              className="flex items-center gap-1.5 rounded-md bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 dark:bg-slate-800"
            >
              <Download className="h-3.5 w-3.5" />
              Download MySQL DDL Schema
            </button>
            <button
              type="button"
              onClick={openWipeModal}
              className="flex items-center gap-1.5 rounded-md border border-red-300 bg-red-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-red-700 dark:border-red-800"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Wipe JSON &amp; MySQL Databases (Keep Admin Only)
            </button>
          </div>
        </div>
      )}

      {/* Admin-Only Full Database Wipe Confirmation Modal */}
      {isAdmin && wipeModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-lg border border-red-200 bg-white p-6 shadow-xl dark:border-red-900 dark:bg-slate-900">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300">
                  <AlertTriangle className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                    Wipe JSON &amp; MySQL Databases
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Admin-only irreversible reset · Keeps Admin account(s) intact
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={wiping}
                onClick={() => setWipeModalOpen(false)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmDatabaseWipe} className="mt-4 space-y-4">
              <div className="rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-900 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200">
                <p className="font-semibold">This action permanently deletes ALL records from:</p>
                <ul className="mt-1.5 list-disc space-y-0.5 pl-4">
                  <li>
                    JSON Database (<span className="font-mono">{backupStatus?.jsonStore || 'data/wbcs-store.json'}</span>)
                  </li>
                  <li>
                    MySQL Database (
                    <span className="font-mono">
                      {backupStatus?.mysql.enabled
                        ? `${backupStatus.mysql.host}:${backupStatus.mysql.port}/${backupStatus.mysql.database}`
                        : 'Not connected — JSON only'}
                    </span>
                    )
                  </li>
                </ul>
                <p className="mt-2">
                  Cleared modules: consumers, employees, meter readings, bills, adjustments, payments, installations, inventory items, disconnections, reconnections, penalties, ledger entries, complaints, accounting entries, tasks, notifications, and audit logs.
                </p>
                <p className="mt-2 font-semibold text-emerald-800 dark:text-emerald-300">
                  Preserved: {backupStatus?.adminUsers ?? 1} Admin user account(s) and default system rules/rates.
                </p>
              </div>

              <label className="flex cursor-pointer items-start gap-2.5 rounded-md border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-800 dark:bg-slate-950/60">
                <input
                  type="checkbox"
                  checked={wipeKeepOnlyAdminUsers}
                  onChange={(e) => setWipeKeepOnlyAdminUsers(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-red-600 focus:ring-red-600"
                />
                <span>
                  <span className="block font-semibold text-slate-800 dark:text-slate-100">
                    Delete all non-Admin user accounts (keep Admin users only)
                  </span>
                  <span className="text-slate-500 dark:text-slate-400">
                    Also removes {backupStatus?.nonAdminUsers ?? 0} non-Admin staff account(s) from JSON &amp; MySQL and ends their active sessions.
                  </span>
                </span>
              </label>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Type <span className="font-mono font-bold text-red-700 dark:text-red-400">DELETE ALL</span> to confirm
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={wipeConfirmText}
                  onChange={(e) => setWipeConfirmText(e.target.value)}
                  placeholder="DELETE ALL"
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs uppercase dark:border-slate-700 dark:bg-slate-950"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={wiping}
                  onClick={() => setWipeModalOpen(false)}
                  className="rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={wiping || wipeConfirmText.trim().toUpperCase() !== 'DELETE ALL'}
                  className="flex items-center gap-1.5 rounded-md bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {wiping ? 'Wiping Databases...' : 'Confirm Full Database Wipe'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
