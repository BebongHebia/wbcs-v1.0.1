import React, { useCallback, useEffect, useState } from 'react';
import { Archive, BookOpen, Eye, Plus, RefreshCw, RotateCcw, Search, Trash2, X } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { confirmAction, showErrorAlert, showSuccessToast } from '../lib/swal.ts';
import {
  formatAccountNumber,
  formatPeso,
  getConsumerTypeCode,
  getZoneCode,
  hasActionPermission,
  STANDARD_ZONES,
} from '../shared/permissions.ts';
import type {
  BillRecord,
  ComplaintRecord,
  ConsumerAccountStatus,
  ConsumerRecord,
  InstallationRecord,
  PaymentRecord,
  SystemSettings,
  UserRecord,
} from '../shared/types.ts';

interface EnrichedConsumer extends ConsumerRecord {
  outstandingBillCents: number;
  unpaidInstallationsCents: number;
  unpaidReconnectionCents?: number;
  unpaidMonthsCount?: number;
  isDisconnectionCandidate?: boolean;
  totalPayableCents: number;
  latestMeterReading: number;
  hasTransactionHistory?: boolean;
}

interface ConsumerDetailResponse {
  consumer: ConsumerRecord;
  bills: BillRecord[];
  payments: PaymentRecord[];
  installations: InstallationRecord[];
  complaints: ComplaintRecord[];
}

interface ConsumersViewProps {
  user: UserRecord;
  settings: SystemSettings;
  onOpenLedger: (consumerId: string) => void;
  refreshTrigger: number;
}

export const ConsumersView: React.FC<ConsumersViewProps> = ({
  user,
  settings,
  onOpenLedger,
  refreshTrigger,
}) => {
  const [consumers, setConsumers] = useState<EnrichedConsumer[]>([]);
  const [allZones, setAllZones] = useState<string[]>([]);
  const [nextAccountRef, setNextAccountRef] = useState('00001');
  const [loading, setLoading] = useState(true);

  // Filters
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [zoneFilter, setZoneFilter] = useState('');
  const [includeArchived, setIncludeArchived] = useState(false);

  // Selection for bulk actions
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Modal Form
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<ConsumerRecord | null>(null);
  const [formState, setFormState] = useState({
    accountRefDigits: '00001',
    manualAccountNumber: '',
    firstName: '',
    middleName: '',
    lastName: '',
    contactNumber: '',
    address: '',
    purokZone: STANDARD_ZONES[0] as string,
    consumerType: settings.consumerTypes[0] || 'Residential',
    meterNumber: '',
    accountStatus: 'Active' as ConsumerAccountStatus,
  });
  const [saving, setSaving] = useState(false);

  const [detail, setDetail] = useState<ConsumerDetailResponse | null>(null);

  const canCreate = hasActionPermission(user, 'consumers', 'create');
  const canUpdate = hasActionPermission(user, 'consumers', 'update');
  const canDelete = hasActionPermission(user, 'consumers', 'delete');
  const canOpenLedger = hasActionPermission(user, 'ledger', 'read');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search) params.set('q', search);
      if (statusFilter) params.set('status', statusFilter);
      if (typeFilter) params.set('type', typeFilter);
      if (zoneFilter) params.set('zone', zoneFilter);
      if (includeArchived) params.set('includeArchived', 'true');
      const data = await apiRequest<{
        consumers: EnrichedConsumer[];
        nextAccountRef?: string;
        zones?: string[];
      }>(`/api/consumers?${params.toString()}`);
      setConsumers(data.consumers);
      if (data.nextAccountRef) setNextAccountRef(data.nextAccountRef);
      if (data.zones) setAllZones(data.zones);
      setSelectedIds((prev) => prev.filter((id) => data.consumers.some((c) => c.id === id)));
    } catch (err) {
      await showErrorAlert('Load Error', err instanceof Error ? err.message : 'Unable to load consumers.');
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, typeFilter, zoneFilter, includeArchived]);

  useEffect(() => {
    void load();
  }, [load, refreshTrigger]);

  const computeUniqueRefDigits = (baseRef: string, zone: string, type: string) => {
    let seqNum = Math.max(1, Number(baseRef.replace(/\D/g, '')) || 1);
    while (
      consumers.some(
        (c) =>
          c.accountNumber.toLowerCase() ===
          formatAccountNumber(zone, type, seqNum).toLowerCase()
      )
    ) {
      seqNum++;
    }
    return String(seqNum).padStart(5, '0');
  };

  const openNewForm = () => {
    setEditing(null);
    const initialZone = STANDARD_ZONES[0];
    const initialType = settings.consumerTypes[0] || 'Residential';
    const refDigits = computeUniqueRefDigits(nextAccountRef, initialZone, initialType);
    setFormState({
      accountRefDigits: refDigits,
      manualAccountNumber: '',
      firstName: '',
      middleName: '',
      lastName: '',
      contactNumber: '',
      address: '',
      purokZone: initialZone,
      consumerType: initialType,
      meterNumber: '',
      accountStatus: 'Active',
    });
    setShowForm(true);
  };

  const openEditForm = (c: ConsumerRecord) => {
    setEditing(c);
    setFormState({
      accountRefDigits: c.accountNumber.split('-')[2] || nextAccountRef,
      manualAccountNumber: c.accountNumber,
      firstName: c.firstName,
      middleName: c.middleName || '',
      lastName: c.lastName,
      contactNumber: c.contactNumber,
      address: c.address,
      purokZone: c.purokZone,
      consumerType: c.consumerType,
      meterNumber: c.meterNumber,
      accountStatus: c.accountStatus,
    });
    setShowForm(true);
  };

  const generatedPreviewAccountNumber = editing
    ? formState.manualAccountNumber.trim() || editing.accountNumber
    : formatAccountNumber(
        formState.purokZone,
        formState.consumerType,
        formState.accountRefDigits || nextAccountRef
      );

  const isDuplicatePreview = consumers.some(
    (c) =>
      c.id !== editing?.id &&
      c.accountNumber.toLowerCase() === generatedPreviewAccountNumber.toLowerCase()
  );

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isDuplicatePreview) {
      await showErrorAlert(
        'Duplicate Account Number',
        `Account number ${generatedPreviewAccountNumber} is already assigned. Please enter a unique 5-digit reference number.`
      );
      return;
    }
    setSaving(true);
    try {
      if (editing) {
        await apiRequest(`/api/consumers/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            accountNumber: generatedPreviewAccountNumber,
            firstName: formState.firstName,
            middleName: formState.middleName,
            lastName: formState.lastName,
            contactNumber: formState.contactNumber,
            address: formState.address,
            purokZone: formState.purokZone,
            consumerType: formState.consumerType,
            meterNumber: formState.meterNumber,
            accountStatus: formState.accountStatus,
          }),
        });
        setShowForm(false);
        await load();
        await showSuccessToast('Consumer Updated', `${generatedPreviewAccountNumber} has been updated.`);
      } else {
        await apiRequest('/api/consumers', {
          method: 'POST',
          body: JSON.stringify({
            accountNumber: generatedPreviewAccountNumber,
            accountRefDigits: formState.accountRefDigits,
            firstName: formState.firstName,
            middleName: formState.middleName,
            lastName: formState.lastName,
            contactNumber: formState.contactNumber,
            address: formState.address,
            purokZone: formState.purokZone,
            consumerType: formState.consumerType,
            meterNumber: formState.meterNumber,
            accountStatus: formState.accountStatus,
          }),
        });
        setShowForm(false);
        await load();
        await showSuccessToast('Consumer Registered', `Account ${generatedPreviewAccountNumber} created.`);
      }
    } catch (err) {
      await showErrorAlert('Save Failed', err instanceof Error ? err.message : 'Failed to save consumer.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleArchiveOne = async (c: EnrichedConsumer) => {
    const ok = await confirmAction({
      title: c.isArchived ? 'Restore Consumer Account?' : 'Archive Consumer Account?',
      text: c.isArchived
        ? `Restore ${c.accountNumber} (${c.firstName} ${c.lastName}) to active records?`
        : `Archive ${c.accountNumber} (${c.firstName} ${c.lastName})? All billing, payment, and meter history will be preserved.`,
      confirmButtonText: c.isArchived ? 'Restore' : 'Archive Account',
      icon: 'question',
    });
    if (!ok) return;
    try {
      await apiRequest(`/api/consumers/${c.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          isArchived: !c.isArchived,
          accountStatus: c.isArchived ? 'Active' : 'Inactive',
        }),
      });
      await load();
      await showSuccessToast(
        c.isArchived ? 'Consumer Restored' : 'Consumer Archived',
        `${c.accountNumber} updated.`
      );
    } catch (err) {
      await showErrorAlert('Update Failed', err instanceof Error ? err.message : 'Unable to update consumer.');
    }
  };

  const handleBulkAction = async (action: 'archive' | 'delete') => {
    if (selectedIds.length === 0) return;
    const selectedRows = consumers.filter((c) => selectedIds.includes(c.id));
    const withHistoryCount = selectedRows.filter((c) => c.hasTransactionHistory).length;

    const ok = await confirmAction({
      title:
        action === 'archive'
          ? `Archive ${selectedIds.length} Selected Consumer(s)?`
          : `Process ${selectedIds.length} Selected Consumer(s)?`,
      text:
        action === 'archive'
          ? 'Archived consumers retain all billing, payment, and meter reading history.'
          : withHistoryCount > 0
          ? `${withHistoryCount} selected consumer(s) have existing bills, payments, or readings and will be ARCHIVED to preserve transaction history. ${
              selectedIds.length - withHistoryCount
            } consumer(s) with no history will be permanently deleted.`
          : 'Selected consumers have no billing or payment history and will be permanently deleted.',
      confirmButtonText: action === 'archive' ? 'Archive Selected' : 'Confirm Action',
      destructive: action === 'delete' && withHistoryCount < selectedIds.length,
    });
    if (!ok) return;

    try {
      const res = await apiRequest<{ archivedCount: number; deletedCount: number }>('/api/consumers/bulk-action', {
        method: 'POST',
        body: JSON.stringify({ ids: selectedIds, action }),
      });
      setSelectedIds([]);
      await load();
      const parts = [];
      if (res.archivedCount > 0) parts.push(`${res.archivedCount} archived (history preserved)`);
      if (res.deletedCount > 0) parts.push(`${res.deletedCount} permanently deleted`);
      await showSuccessToast('Bulk Action Completed', parts.join(' · ') || 'No changes made.');
    } catch (err) {
      await showErrorAlert('Bulk Action Failed', err instanceof Error ? err.message : 'Unable to process selection.');
    }
  };

  const viewDetail = async (id: string) => {
    try {
      const res = await apiRequest<ConsumerDetailResponse>(`/api/consumers/${id}`);
      setDetail(res);
    } catch (err) {
      await showErrorAlert('Profile Error', err instanceof Error ? err.message : 'Failed to load consumer profile.');
    }
  };

  const resetFilters = () => {
    setSearch('');
    setStatusFilter('');
    setTypeFilter('');
    setZoneFilter('');
    setIncludeArchived(false);
  };

  const allSelected = consumers.length > 0 && consumers.every((c) => selectedIds.includes(c.id));
  const toggleSelectAll = () => {
    if (allSelected) {
      const currentSet = new Set(consumers.map((c) => c.id));
      setSelectedIds((prev) => prev.filter((id) => !currentSet.has(id)));
    } else {
      const next = new Set(selectedIds);
      for (const c of consumers) next.add(c.id);
      setSelectedIds(Array.from(next));
    }
  };

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const zoneOptions = [...STANDARD_ZONES];
  const filterZoneOptions = Array.from(new Set([...STANDARD_ZONES, ...allZones]));
  const hasActiveFilters = Boolean(search || statusFilter || typeFilter || zoneFilter || includeArchived);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
            Consumer Accounts &amp; Meter Registry
          </h2>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Auto-formatted XXX-XX-XXXXX accounts · Multi-criteria filtering · Safe archival preserving transaction history
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canUpdate && selectedIds.length > 0 && (
            <>
              <button
                type="button"
                onClick={() => void handleBulkAction('archive')}
                className="flex items-center gap-1.5 whitespace-nowrap rounded-md border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-medium text-amber-800 hover:bg-amber-100 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300"
              >
                <Archive className="h-3.5 w-3.5" />
                Archive Selected ({selectedIds.length})
              </button>
              {canDelete && (
                <button
                  type="button"
                  onClick={() => void handleBulkAction('delete')}
                  className="flex items-center gap-1.5 whitespace-nowrap rounded-md border border-red-300 bg-red-50 px-3.5 py-2 text-xs font-medium text-red-700 hover:bg-red-100 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete Selected ({selectedIds.length})
                </button>
              )}
            </>
          )}
          {canCreate && (
            <button
              type="button"
              onClick={openNewForm}
              className="flex items-center gap-2 whitespace-nowrap rounded-md bg-blue-900 px-4 py-2 text-xs font-medium text-white hover:bg-blue-950"
            >
              <Plus className="h-3.5 w-3.5" />
              Register Consumer
            </button>
          )}
        </div>
      </div>

      {/* Search & Filters */}
      <div className="grid gap-3 rounded-lg border border-slate-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="relative lg:col-span-2">
          <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search consumer name or account #..."
            className="w-full rounded-md border border-slate-300 bg-white py-2 pr-3 pl-9 text-xs text-slate-900 focus:border-blue-800 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
        </div>
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
        >
          <option value="">All Consumer Types</option>
          {settings.consumerTypes.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
        <select
          value={zoneFilter}
          onChange={(e) => setZoneFilter(e.target.value)}
          className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
        >
          <option value="">All Zones</option>
          {filterZoneOptions.map((z) => (
            <option key={z} value={z}>
              {z}
            </option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
        >
          <option value="">All Statuses</option>
          <option value="Active">Active</option>
          <option value="Inactive">Inactive</option>
          <option value="Disconnected">Disconnected</option>
          <option value="Pending Installation">Pending Installation</option>
          <option value="Closed">Closed</option>
        </select>
        <div className="flex items-center justify-between gap-2">
          <label className="flex shrink-0 items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400">
            <input
              type="checkbox"
              checked={includeArchived}
              onChange={(e) => setIncludeArchived(e.target.checked)}
              className="rounded border-slate-300"
            />
            Archived
          </label>
          <button
            type="button"
            onClick={resetFilters}
            disabled={!hasActiveFilters}
            className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-300"
          >
            <RotateCcw className="h-3 w-3" />
            Reset Filters
          </button>
        </div>
      </div>

      {/* Selected count bar */}
      {selectedIds.length > 0 && (
        <div className="flex items-center justify-between rounded-md border border-blue-200 bg-blue-50/70 px-4 py-2 text-xs text-blue-900 dark:border-blue-900 dark:bg-blue-950/30 dark:text-blue-200">
          <span className="font-semibold">
            {selectedIds.length} consumer record(s) selected
          </span>
          <button
            type="button"
            onClick={() => setSelectedIds([])}
            className="font-medium hover:underline"
          >
            Clear selection
          </button>
        </div>
      )}

      {/* Consumer Table */}
      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                <th className="w-10 px-4 py-3">
                  <input
                    type="checkbox"
                    checked={allSelected}
                    onChange={toggleSelectAll}
                    aria-label="Select all consumers"
                    className="rounded border-slate-300"
                  />
                </th>
                <th className="px-4 py-3 font-semibold">Account #</th>
                <th className="px-4 py-3 font-semibold">Consumer Name</th>
                <th className="px-4 py-3 font-semibold">Type &amp; Zone</th>
                <th className="px-4 py-3 font-semibold">Meter #</th>
                <th className="px-4 py-3 text-right font-semibold">Latest Read</th>
                <th className="px-4 py-3 text-right font-semibold">Total Payable</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 text-right font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loading ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-slate-500">
                    Loading consumer accounts...
                  </td>
                </tr>
              ) : consumers.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-slate-500">
                    No consumers match the current search/filter criteria.
                  </td>
                </tr>
              ) : (
                consumers.map((c) => {
                  const isChecked = selectedIds.includes(c.id);
                  return (
                    <tr
                      key={c.id}
                      className={`hover:bg-slate-50 dark:hover:bg-slate-800/40 ${
                        isChecked ? 'bg-blue-50/40 dark:bg-blue-950/20' : ''
                      }`}
                    >
                      <td className="px-4 py-3">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => toggleSelectOne(c.id)}
                          aria-label={`Select ${c.accountNumber}`}
                          className="rounded border-slate-300"
                        />
                      </td>
                      <td className="px-4 py-3 font-mono font-medium text-slate-900 dark:text-slate-100">
                        {c.accountNumber}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {c.firstName} {c.middleName ? `${c.middleName} ` : ''}
                          {c.lastName}
                        </div>
                        <div className="text-[11px] text-slate-500">{c.address}</div>
                      </td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                        {c.consumerType} · {c.purokZone}
                      </td>
                      <td className="px-4 py-3 font-mono text-slate-700 dark:text-slate-300">
                        {c.meterNumber}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {c.latestMeterReading} m³
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                        <div>{formatPeso(c.totalPayableCents)}</div>
                        {c.accountStatus === 'Disconnected' && (c.unpaidReconnectionCents || 0) > 0 && (
                          <div className="text-[11px] font-normal text-red-700 dark:text-red-400">
                            incl. {formatPeso(c.unpaidReconnectionCents || 0)} fee
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`font-medium ${
                            c.accountStatus === 'Active' && !c.isArchived
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : c.accountStatus === 'Disconnected'
                              ? 'text-red-700 dark:text-red-400'
                              : 'text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          {c.isArchived ? `${c.accountStatus} (Archived)` : c.accountStatus}
                        </span>
                        {c.isDisconnectionCandidate && (
                          <div className="mt-0.5 text-[11px] font-medium text-red-700 dark:text-red-400">
                            Disconnection Candidate ({c.unpaidMonthsCount} mos)
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="flex items-center justify-end gap-2.5">
                          <button
                            type="button"
                            onClick={() => void viewDetail(c.id)}
                            className="inline-flex items-center gap-1 text-blue-800 hover:underline dark:text-blue-400"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            Profile
                          </button>
                          {canOpenLedger && (
                            <button
                              type="button"
                              onClick={() => onOpenLedger(c.id)}
                              className="inline-flex items-center gap-1 text-slate-700 hover:underline dark:text-slate-300"
                            >
                              <BookOpen className="h-3.5 w-3.5" />
                              Ledger
                            </button>
                          )}
                          {canUpdate && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEditForm(c)}
                                className="text-slate-700 hover:underline dark:text-slate-300"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleToggleArchiveOne(c)}
                                className="inline-flex items-center gap-1 text-amber-700 hover:underline dark:text-amber-400"
                              >
                                <Archive className="h-3.5 w-3.5" />
                                {c.isArchived ? 'Restore' : 'Archive'}
                              </button>
                            </>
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

      {/* Modal-Based Consumer Registration / Edit */}
      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <form
            onSubmit={handleSave}
            className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-lg border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-800">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                {editing ? `Edit Consumer ${editing.accountNumber}` : 'Register New Consumer'}
              </h3>
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="rounded p-1 text-slate-400 hover:text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Automatic Account Number Generator & Live Preview */}
            <div className="mt-4 rounded-lg border border-blue-200 bg-blue-50/50 p-4 dark:border-blue-900/60 dark:bg-blue-950/20">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-blue-900 dark:text-blue-300">
                    Real-Time Account Number Preview (XXX-XX-XXXXX)
                  </div>
                  <div className="mt-1 font-mono text-lg font-bold tracking-wide text-slate-900 dark:text-slate-100">
                    {generatedPreviewAccountNumber}
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400">
                    Zone {getZoneCode(formState.purokZone)} · Type {getConsumerTypeCode(formState.consumerType)} ({formState.consumerType}) · Ref {formState.accountRefDigits.padStart(5, '0')}
                  </div>
                </div>
                {isDuplicatePreview && (
                  <div className="text-xs font-semibold text-red-700 dark:text-red-400">
                    Duplicate account number detected — adjust reference digits
                  </div>
                )}
              </div>

              {!editing ? (
                <div className="mt-3 grid gap-3 sm:grid-cols-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Zone
                    </label>
                    <select
                      value={formState.purokZone}
                      onChange={(e) => setFormState({ ...formState, purokZone: e.target.value })}
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                    >
                      {zoneOptions.map((z) => (
                        <option key={z} value={z}>
                          {z}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Consumer Type
                    </label>
                    <select
                      value={formState.consumerType}
                      onChange={(e) => setFormState({ ...formState, consumerType: e.target.value })}
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                    >
                      {settings.consumerTypes.map((t) => (
                        <option key={t} value={t}>
                          {t} (Code {getConsumerTypeCode(t)})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      5-Digit Reference Number
                    </label>
                    <div className="mt-1 flex gap-1.5">
                      <input
                        type="text"
                        required
                        maxLength={5}
                        value={formState.accountRefDigits}
                        onChange={(e) =>
                          setFormState({
                            ...formState,
                            accountRefDigits: e.target.value.replace(/\D/g, '').slice(0, 5),
                          })
                        }
                        placeholder="00005"
                        className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                      />
                      <button
                        type="button"
                        title="Auto-generate next unique reference"
                        onClick={() =>
                          setFormState((prev) => ({
                            ...prev,
                            accountRefDigits: computeUniqueRefDigits(
                              nextAccountRef,
                              prev.purokZone,
                              prev.consumerType
                            ),
                          }))
                        }
                        className="rounded-md border border-slate-300 bg-white px-2.5 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="mt-3 grid gap-3 sm:grid-cols-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Account Number
                    </label>
                    <input
                      type="text"
                      required
                      value={formState.manualAccountNumber}
                      onChange={(e) => setFormState({ ...formState, manualAccountNumber: e.target.value })}
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Zone
                    </label>
                    <select
                      value={formState.purokZone}
                      onChange={(e) => setFormState({ ...formState, purokZone: e.target.value })}
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                    >
                      {(zoneOptions.includes(formState.purokZone as (typeof STANDARD_ZONES)[number])
                        ? zoneOptions
                        : [formState.purokZone, ...zoneOptions]
                      ).map((z) => (
                        <option key={z} value={z}>
                          {z}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Consumer Type
                    </label>
                    <select
                      value={formState.consumerType}
                      onChange={(e) => setFormState({ ...formState, consumerType: e.target.value })}
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                    >
                      {settings.consumerTypes.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}
            </div>

            {/* Consumer Personal & Meter Details */}
            <div className="mt-4 grid gap-4 sm:grid-cols-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">First Name</label>
                <input
                  type="text"
                  required
                  value={formState.firstName}
                  onChange={(e) => setFormState({ ...formState, firstName: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Middle Name</label>
                <input
                  type="text"
                  value={formState.middleName}
                  onChange={(e) => setFormState({ ...formState, middleName: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Last Name</label>
                <input
                  type="text"
                  required
                  value={formState.lastName}
                  onChange={(e) => setFormState({ ...formState, lastName: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Contact Number</label>
                <input
                  type="text"
                  value={formState.contactNumber}
                  onChange={(e) => setFormState({ ...formState, contactNumber: e.target.value })}
                  placeholder="0917-000-0000"
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Meter Number</label>
                <input
                  type="text"
                  required
                  value={formState.meterNumber}
                  onChange={(e) => setFormState({ ...formState, meterNumber: e.target.value })}
                  placeholder="MTR-4409"
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Account Status</label>
                <select
                  value={formState.accountStatus}
                  onChange={(e) => setFormState({ ...formState, accountStatus: e.target.value as ConsumerAccountStatus })}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="Active">Active</option>
                  <option value="Inactive">Inactive</option>
                  <option value="Pending Installation">Pending Installation</option>
                  <option value="Disconnected">Disconnected</option>
                  <option value="Closed">Closed</option>
                </select>
              </div>
              <div className="sm:col-span-3">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Service Address</label>
                <input
                  type="text"
                  required
                  value={formState.address}
                  onChange={(e) => setFormState({ ...formState, address: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
            </div>

            <div className="mt-6 flex justify-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="rounded-md border border-slate-300 px-3.5 py-1.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || isDuplicatePreview}
                className="rounded-md bg-blue-900 px-4 py-1.5 text-xs font-medium text-white hover:bg-blue-950 disabled:opacity-50"
              >
                {saving ? 'Saving...' : editing ? 'Save Changes' : 'Register Consumer'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Consumer 360 Detail Modal */}
      {detail && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="max-h-[88vh] w-full max-w-3xl overflow-y-auto rounded-lg border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-start justify-between border-b border-slate-200 pb-4 dark:border-slate-800">
              <div>
                <div className="font-mono text-xs text-slate-500">
                  {detail.consumer.accountNumber} · Meter {detail.consumer.meterNumber}
                </div>
                <h3 className="mt-1 font-display text-lg font-bold text-slate-900 dark:text-slate-100">
                  {detail.consumer.firstName} {detail.consumer.lastName}
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  {detail.consumer.address} ({detail.consumer.purokZone}) · {detail.consumer.consumerType} · Status:{' '}
                  {detail.consumer.accountStatus}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetail(null)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-5 space-y-5 text-xs">
              <div>
                <h4 className="font-display font-semibold text-slate-900 dark:text-slate-100">
                  Billing History ({detail.bills.length})
                </h4>
                <div className="mt-2 overflow-x-auto">
                  <table className="w-full text-left">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                        <th className="py-1.5">Bill #</th>
                        <th className="py-1.5">Period</th>
                        <th className="py-1.5 text-right">Consumption</th>
                        <th className="py-1.5 text-right">Total Due</th>
                        <th className="py-1.5 text-right">Remaining</th>
                        <th className="py-1.5 text-right">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {detail.bills.map((b) => (
                        <tr key={b.id}>
                          <td className="py-1.5 font-mono">{b.billNumber}</td>
                          <td className="py-1.5 font-mono">{b.billingPeriod}</td>
                          <td className="py-1.5 text-right font-mono tabular-nums">{b.consumption} m³</td>
                          <td className="py-1.5 text-right font-mono tabular-nums">
                            {formatPeso(b.totalAmountDueCents)}
                          </td>
                          <td className="py-1.5 text-right font-mono tabular-nums">
                            {formatPeso(b.remainingBalanceCents)}
                          </td>
                          <td className="py-1.5 text-right font-medium">{b.status}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div>
                <h4 className="font-display font-semibold text-slate-900 dark:text-slate-100">
                  Payment History ({detail.payments.length})
                </h4>
                <div className="mt-2 overflow-x-auto">
                  <table className="w-full text-left">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                        <th className="py-1.5">Receipt #</th>
                        <th className="py-1.5">Date</th>
                        <th className="py-1.5">Method</th>
                        <th className="py-1.5 text-right">Amount</th>
                        <th className="py-1.5 text-right">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {detail.payments.map((p) => (
                        <tr key={p.id}>
                          <td className="py-1.5 font-mono">{p.receiptNumber}</td>
                          <td className="py-1.5 font-mono">{p.paymentDate.slice(0, 10)}</td>
                          <td className="py-1.5">{p.method}</td>
                          <td className="py-1.5 text-right font-mono tabular-nums">{formatPeso(p.amountCents)}</td>
                          <td className="py-1.5 text-right">{p.status}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
