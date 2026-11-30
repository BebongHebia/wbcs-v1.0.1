import React, { useCallback, useEffect, useState } from 'react';
import { Pencil, Plus, Power, PowerOff, Trash2, Wrench, X } from 'lucide-react';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import { apiRequest } from '../lib/api.ts';
import { confirmAction, showErrorAlert, showSuccessToast } from '../lib/swal.ts';
import { formatPeso, hasActionPermission, STANDARD_ZONES } from '../shared/permissions.ts';
import type {
  ConsumerRecord,
  DisconnectionRecord,
  InstallationRecord,
  InstallationStatus,
  ReconnectionRecord,
  SystemSettings,
  UserRecord,
} from '../shared/types.ts';

interface EligibleDisconnectionItem {
  consumer: ConsumerRecord;
  unpaidCount: number;
  maxOverdueDays: number;
  totalOwedCents: number;
  meetsThreshold: boolean;
}

interface InstallationsViewProps {
  user: UserRecord;
  settings: SystemSettings;
  refreshTrigger: number;
}

export const InstallationsView: React.FC<InstallationsViewProps> = ({
  user,
  settings,
  refreshTrigger,
}) => {
  const [tab, setTab] = useState<'installations' | 'disconnections' | 'reconnections'>('installations');
  const [installations, setInstallations] = useState<InstallationRecord[]>([]);
  const [disconnections, setDisconnections] = useState<DisconnectionRecord[]>([]);
  const [reconnections, setReconnections] = useState<ReconnectionRecord[]>([]);
  const [eligibleList, setEligibleList] = useState<EligibleDisconnectionItem[]>([]);
  const [disconnectedConsumers, setDisconnectedConsumers] = useState<ConsumerRecord[]>([]);

  // Selection for Bulk Multi-Delete on Installations table
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Modal Create / Edit Installation Request
  const [showInstallModal, setShowInstallModal] = useState(false);
  const [editingInstall, setEditingInstall] = useState<InstallationRecord | null>(null);
  const [savingInstall, setSavingInstall] = useState(false);
  const [instForm, setInstForm] = useState({
    applicantName: '',
    contactNumber: '',
    installationAddress: '',
    purokZone: STANDARD_ZONES[0] as string,
    consumerType: settings.consumerTypes[0] || 'Residential',
    requestedDate: new Date().toISOString().slice(0, 10),
    scheduledDate: '',
    installationFeePesos: (settings.standardInstallationFeeCents / 100).toFixed(2),
    additionalChargesPesos: '0',
    status: 'Pending' as InstallationStatus,
    meterNumberAssigned: '',
    notes: '',
  });

  const [disconnectTarget, setDisconnectTarget] = useState<EligibleDisconnectionItem | null>(null);
  const [disconnectReason, setDisconnectReason] = useState('');
  const [meterPrompt, setMeterPrompt] = useState<{ inst: InstallationRecord; meter: string } | null>(null);

  const canCreate = hasActionPermission(user, 'installations', 'create');
  const canUpdate = hasActionPermission(user, 'installations', 'update');
  const canDelete = hasActionPermission(user, 'installations', 'delete');

  const load = useCallback(async () => {
    try {
      const [instData, conData] = await Promise.all([
        apiRequest<{
          installations: InstallationRecord[];
          disconnections: DisconnectionRecord[];
          reconnections: ReconnectionRecord[];
          eligibleForDisconnection: EligibleDisconnectionItem[];
        }>('/api/installations'),
        apiRequest<{ consumers: ConsumerRecord[] }>('/api/consumers?status=Disconnected'),
      ]);
      setInstallations(instData.installations);
      setDisconnections(instData.disconnections);
      setReconnections(instData.reconnections);
      setEligibleList(instData.eligibleForDisconnection);
      setDisconnectedConsumers(conData.consumers);
      setSelectedIds((prev) =>
        prev.filter((id) => instData.installations.some((inst) => inst.id === id))
      );
    } catch (err) {
      await showErrorAlert(
        'Load Error',
        err instanceof Error ? err.message : 'Unable to load service operations.'
      );
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshTrigger]);

  const openAddInstallModal = () => {
    setEditingInstall(null);
    setInstForm({
      applicantName: '',
      contactNumber: '',
      installationAddress: '',
      purokZone: STANDARD_ZONES[0],
      consumerType: settings.consumerTypes[0] || 'Residential',
      requestedDate: new Date().toISOString().slice(0, 10),
      scheduledDate: '',
      installationFeePesos: (settings.standardInstallationFeeCents / 100).toFixed(2),
      additionalChargesPesos: '0',
      status: 'Pending',
      meterNumberAssigned: '',
      notes: '',
    });
    setShowInstallModal(true);
  };

  const openEditInstallModal = (inst: InstallationRecord) => {
    setEditingInstall(inst);
    setInstForm({
      applicantName: inst.applicantName,
      contactNumber: inst.contactNumber || '',
      installationAddress: inst.installationAddress,
      purokZone: inst.purokZone,
      consumerType: inst.consumerType,
      requestedDate: inst.requestedDate,
      scheduledDate: inst.scheduledDate || '',
      installationFeePesos: (inst.installationFeeCents / 100).toFixed(2),
      additionalChargesPesos: (inst.additionalChargesCents / 100).toFixed(2),
      status: inst.status,
      meterNumberAssigned: inst.meterNumberAssigned || '',
      notes: inst.notes || '',
    });
    setShowInstallModal(true);
  };

  const handleSaveInstall = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingInstall(true);
    try {
      if (editingInstall) {
        await apiRequest(`/api/installations/${editingInstall.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            applicantName: instForm.applicantName,
            contactNumber: instForm.contactNumber,
            installationAddress: instForm.installationAddress,
            purokZone: instForm.purokZone,
            consumerType: instForm.consumerType,
            requestedDate: instForm.requestedDate,
            scheduledDate: instForm.scheduledDate,
            installationFeePesos: Number(instForm.installationFeePesos),
            additionalChargesPesos: Number(instForm.additionalChargesPesos || 0),
            status: instForm.status,
            meterNumberAssigned: instForm.meterNumberAssigned,
            notes: instForm.notes,
          }),
        });
        setShowInstallModal(false);
        await load();
        await showSuccessToast(
          'Installation Updated',
          `${editingInstall.referenceNumber} has been updated.`
        );
      } else {
        await apiRequest('/api/installations', {
          method: 'POST',
          body: JSON.stringify({
            applicantName: instForm.applicantName,
            contactNumber: instForm.contactNumber,
            installationAddress: instForm.installationAddress,
            purokZone: instForm.purokZone,
            consumerType: instForm.consumerType,
            requestedDate: instForm.requestedDate,
            installationFeePesos: Number(instForm.installationFeePesos),
            additionalChargesPesos: Number(instForm.additionalChargesPesos || 0),
            notes: instForm.notes,
          }),
        });
        setShowInstallModal(false);
        await load();
        await showSuccessToast(
          'Installation Request Created',
          `New water connection request for ${instForm.applicantName} submitted.`
        );
      }
    } catch (err) {
      await showErrorAlert(
        'Save Failed',
        err instanceof Error ? err.message : 'Failed to save installation request.'
      );
    } finally {
      setSavingInstall(false);
    }
  };

  const handleDeleteInstall = async (inst: InstallationRecord) => {
    const ok = await confirmAction({
      title: `Delete ${inst.referenceNumber}?`,
      text: `Permanently delete installation request for ${inst.applicantName} (${formatPeso(
        inst.installationFeeCents + inst.additionalChargesCents
      )})?`,
      confirmButtonText: 'Delete Request',
      destructive: true,
    });
    if (!ok) return;

    try {
      await apiRequest(`/api/installations/${inst.id}`, { method: 'DELETE' });
      await load();
      await showSuccessToast('Installation Deleted', `${inst.referenceNumber} has been removed.`);
    } catch (err) {
      await showErrorAlert(
        'Delete Failed',
        err instanceof Error ? err.message : 'Unable to delete installation request.'
      );
    }
  };

  const handleBulkDelete = async (deleteAll: boolean) => {
    const count = deleteAll ? installations.length : selectedIds.length;
    if (count === 0) return;

    const ok = await confirmAction({
      title: deleteAll
        ? `Delete ALL ${count} Installation Requests?`
        : `Delete ${count} Selected Installation Request(s)?`,
      text: deleteAll
        ? 'This will permanently delete all water installation requests and their pending installation fees.'
        : `This will permanently delete the ${count} checked installation request(s).`,
      confirmButtonText: deleteAll ? 'Delete All' : `Delete (${count})`,
      destructive: true,
    });
    if (!ok) return;

    try {
      const res = await apiRequest<{ deletedCount: number }>('/api/installations/bulk-delete', {
        method: 'POST',
        body: JSON.stringify(deleteAll ? { deleteAll: true } : { ids: selectedIds }),
      });
      setSelectedIds([]);
      await load();
      await showSuccessToast(
        'Bulk Delete Complete',
        `Removed ${res.deletedCount} installation request(s).`
      );
    } catch (err) {
      await showErrorAlert(
        'Bulk Delete Failed',
        err instanceof Error ? err.message : 'Unable to complete bulk deletion.'
      );
    }
  };

  const allChecked =
    installations.length > 0 && installations.every((inst) => selectedIds.includes(inst.id));

  const toggleSelectAll = () => {
    if (allChecked) {
      setSelectedIds([]);
    } else {
      setSelectedIds(installations.map((inst) => inst.id));
    }
  };

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleStatusChange = async (inst: InstallationRecord, status: InstallationStatus) => {
    if (status === 'Completed' && !inst.meterNumberAssigned) {
      setMeterPrompt({ inst, meter: `MTR-${Math.floor(4500 + Math.random() * 500)}` });
      return;
    }
    try {
      await apiRequest(`/api/installations/${inst.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      await load();
      await showSuccessToast('Status Updated', `${inst.referenceNumber} moved to ${status}.`);
    } catch (err) {
      await showErrorAlert(
        'Update Failed',
        err instanceof Error ? err.message : 'Failed to update installation.'
      );
    }
  };

  const handleCompleteWithMeter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!meterPrompt) return;
    try {
      await apiRequest(`/api/installations/${meterPrompt.inst.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'Completed', meterNumberAssigned: meterPrompt.meter }),
      });
      const ref = meterPrompt.inst.referenceNumber;
      setMeterPrompt(null);
      await load();
      await showSuccessToast('Installation Completed', `${ref} activated with meter ${meterPrompt.meter}.`);
    } catch (err) {
      await showErrorAlert(
        'Completion Failed',
        err instanceof Error ? err.message : 'Failed to complete installation.'
      );
    }
  };

  const handleDisconnect = async () => {
    if (!disconnectTarget) return;
    try {
      await apiRequest('/api/disconnections', {
        method: 'POST',
        body: JSON.stringify({
          consumerId: disconnectTarget.consumer.id,
          reason: disconnectReason,
        }),
      });
      const acct = disconnectTarget.consumer.accountNumber;
      setDisconnectTarget(null);
      setDisconnectReason('');
      await load();
      await showSuccessToast('Service Disconnected', `Account ${acct} marked Disconnected.`);
    } catch (err) {
      await showErrorAlert(
        'Disconnection Failed',
        err instanceof Error ? err.message : 'Failed to execute disconnection.'
      );
    }
  };

  const handleInitiateReconnection = async (consumerId: string) => {
    try {
      await apiRequest('/api/reconnections', {
        method: 'POST',
        body: JSON.stringify({ consumerId }),
      });
      await load();
      await showSuccessToast('Reconnection Initiated', 'Payables order created for settlement.');
    } catch (err) {
      await showErrorAlert(
        'Reconnection Error',
        err instanceof Error ? err.message : 'Failed to initiate reconnection.'
      );
    }
  };

  const handleCompleteReconnection = async (recId: string) => {
    try {
      await apiRequest(`/api/reconnections/${recId}/complete`, { method: 'POST' });
      await load();
      await showSuccessToast('Service Activated', 'Consumer account restored to Active.');
    } catch (err) {
      await showErrorAlert(
        'Activation Blocked',
        err instanceof Error ? err.message : 'Cannot complete reconnection.'
      );
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
            Installations, Disconnections &amp; Reconnections
          </h2>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Manage new connection pipelines, overdue disconnection thresholds ({settings.disconnectionUnpaidBillsThreshold} bills / {settings.disconnectionOverdueDaysThreshold} days), and reconnection clearances
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canDelete && tab === 'installations' && installations.length > 0 && (
            <>
              {selectedIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => void handleBulkDelete(false)}
                  className="flex items-center gap-1.5 whitespace-nowrap rounded-md bg-red-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-red-800"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete Selected ({selectedIds.length})
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleBulkDelete(true)}
                className="flex items-center gap-1.5 whitespace-nowrap rounded-md border border-red-300 bg-white px-3.5 py-2 text-xs font-medium text-red-700 hover:bg-red-50 dark:border-red-900 dark:bg-slate-900 dark:text-red-400"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete All
              </button>
            </>
          )}
          {canCreate && tab === 'installations' && (
            <button
              type="button"
              onClick={openAddInstallModal}
              className="flex items-center gap-2 whitespace-nowrap rounded-md bg-blue-900 px-4 py-2 text-xs font-medium text-white hover:bg-blue-950"
            >
              <Plus className="h-3.5 w-3.5" />
              New Installation Request
            </button>
          )}
        </div>
      </div>

      <div className="flex items-center gap-1 rounded-lg bg-slate-200/70 p-1 w-fit dark:bg-slate-800">
        <button
          type="button"
          onClick={() => setTab('installations')}
          className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium ${
            tab === 'installations'
              ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
              : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          Installations ({installations.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('disconnections')}
          className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium ${
            tab === 'disconnections'
              ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
              : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          Disconnection Queue ({eligibleList.filter((e) => e.meetsThreshold).length})
        </button>
        <button
          type="button"
          onClick={() => setTab('reconnections')}
          className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium ${
            tab === 'reconnections'
              ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
              : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          Reconnections ({reconnections.length})
        </button>
      </div>

      {/* Installations Table with Checkboxes, Edit & Delete */}
      {tab === 'installations' && (
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                  {canDelete && (
                    <th className="w-10 px-4 py-3">
                      <input
                        type="checkbox"
                        checked={allChecked}
                        onChange={toggleSelectAll}
                        aria-label="Select all installation requests"
                        className="rounded border-slate-300"
                      />
                    </th>
                  )}
                  <th className="px-4 py-3 font-semibold">Reference #</th>
                  <th className="px-4 py-3 font-semibold">Applicant &amp; Address</th>
                  <th className="px-4 py-3 font-semibold">Requested</th>
                  <th className="px-4 py-3 text-right font-semibold">Total Fees</th>
                  <th className="px-4 py-3 text-right font-semibold">Paid</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  {(canUpdate || canDelete) && (
                    <th className="px-4 py-3 text-right font-semibold">Actions</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {installations.length === 0 ? (
                  <tr>
                    <td
                      colSpan={canDelete ? 8 : canUpdate ? 7 : 6}
                      className="px-4 py-8 text-center text-slate-500"
                    >
                      No water installation requests recorded.
                    </td>
                  </tr>
                ) : (
                  installations.map((inst) => {
                    const isChecked = selectedIds.includes(inst.id);
                    return (
                      <tr
                        key={inst.id}
                        className={isChecked ? 'bg-blue-50/40 dark:bg-blue-950/20' : ''}
                      >
                        {canDelete && (
                          <td className="px-4 py-3">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => toggleSelectOne(inst.id)}
                              aria-label={`Select ${inst.referenceNumber}`}
                              className="rounded border-slate-300"
                            />
                          </td>
                        )}
                        <td className="px-4 py-3 font-mono font-semibold">{inst.referenceNumber}</td>
                        <td className="px-4 py-3">
                          <div className="font-medium text-slate-900 dark:text-slate-100">
                            {inst.applicantName}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {inst.installationAddress} ({inst.purokZone}) · {inst.consumerType}
                          </div>
                        </td>
                        <td className="px-4 py-3 font-mono">{inst.requestedDate}</td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums">
                          {formatPeso(inst.installationFeeCents + inst.additionalChargesCents)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums">
                          {formatPeso(inst.amountPaidCents)}
                        </td>
                        <td className="px-4 py-3">
                          {canUpdate ? (
                            <select
                              value={inst.status}
                              onChange={(e) =>
                                void handleStatusChange(inst, e.target.value as InstallationStatus)
                              }
                              className="rounded border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950"
                            >
                              <option value="Pending">Pending</option>
                              <option value="Approved">Approved</option>
                              <option value="Scheduled">Scheduled</option>
                              <option value="In Progress">In Progress</option>
                              <option value="Completed">Completed</option>
                              <option value="Cancelled">Cancelled</option>
                            </select>
                          ) : (
                            <span className="font-medium">{inst.status}</span>
                          )}
                        </td>
                        {(canUpdate || canDelete) && (
                          <td className="px-4 py-3 text-right">
                            <div className="flex items-center justify-end gap-2.5">
                              {canUpdate && (
                                <button
                                  type="button"
                                  onClick={() => openEditInstallModal(inst)}
                                  className="inline-flex items-center gap-1 text-blue-800 hover:underline dark:text-blue-400"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                  Edit
                                </button>
                              )}
                              {canDelete && (
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteInstall(inst)}
                                  className="inline-flex items-center gap-1 text-red-700 hover:underline dark:text-red-400"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                  Delete
                                </button>
                              )}
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Disconnections Tab */}
      {tab === 'disconnections' && (
        <div className="space-y-6">
          <div className="overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <div className="border-b border-slate-200 px-4 py-3 dark:border-slate-800">
              <h3 className="font-display text-sm font-semibold">
                Accounts with Unpaid Bills &amp; Disconnection Eligibility
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                    <th className="px-4 py-3 font-semibold">Account #</th>
                    <th className="px-4 py-3 font-semibold">Consumer</th>
                    <th className="px-4 py-3 text-right font-semibold">Unpaid Bills</th>
                    <th className="px-4 py-3 text-right font-semibold">Max Overdue Days</th>
                    <th className="px-4 py-3 text-right font-semibold">Total Owed</th>
                    <th className="px-4 py-3 font-semibold">Eligibility</th>
                    <th className="px-4 py-3 text-right font-semibold">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {eligibleList.map((item) => (
                    <tr key={item.consumer.id}>
                      <td className="px-4 py-3 font-mono font-medium">{item.consumer.accountNumber}</td>
                      <td className="px-4 py-3">
                        {item.consumer.firstName} {item.consumer.lastName}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">{item.unpaidCount}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        {item.maxOverdueDays} days
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums">
                        {formatPeso(item.totalOwedCents)}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={
                            item.meetsThreshold
                              ? 'font-semibold text-red-700 dark:text-red-400'
                              : 'text-slate-500'
                          }
                        >
                          {item.meetsThreshold ? 'Eligible for Disconnection' : 'Below Threshold'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        {canUpdate && (
                          <button
                            type="button"
                            onClick={() => setDisconnectTarget(item)}
                            className="inline-flex items-center gap-1 text-red-700 hover:underline dark:text-red-400"
                          >
                            <PowerOff className="h-3.5 w-3.5" />
                            Disconnect
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <div className="border-b border-slate-200 px-4 py-3 dark:border-slate-800">
              <h3 className="font-display text-sm font-semibold">
                Disconnection History ({disconnections.length})
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                    <th className="px-4 py-3 font-semibold">Date</th>
                    <th className="px-4 py-3 font-semibold">Account #</th>
                    <th className="px-4 py-3 font-semibold">Consumer</th>
                    <th className="px-4 py-3 text-right font-semibold">Overdue Amount</th>
                    <th className="px-4 py-3 font-semibold">Reason &amp; Personnel</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {disconnections.map((d) => (
                    <tr key={d.id}>
                      <td className="px-4 py-3 font-mono">{d.disconnectionDate}</td>
                      <td className="px-4 py-3 font-mono">{d.accountNumber}</td>
                      <td className="px-4 py-3 font-medium">{d.consumerName}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        {formatPeso(d.overdueAmountCents)}
                      </td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-400">
                        {d.reason} · {d.responsiblePersonnel}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Reconnections Tab */}
      {tab === 'reconnections' && (
        <div className="space-y-6">
          {canUpdate && disconnectedConsumers.length > 0 && (
            <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <h3 className="font-display text-sm font-semibold">Disconnected Consumers</h3>
              <div className="mt-3 flex flex-wrap gap-3">
                {disconnectedConsumers.map((c) => {
                  const hasOrder = reconnections.some(
                    (r) => r.consumerId === c.id && r.status !== 'Completed'
                  );
                  return (
                    <div
                      key={c.id}
                      className="flex items-center justify-between gap-4 rounded-md border border-slate-200 px-3 py-2 text-xs dark:border-slate-800"
                    >
                      <div>
                        <span className="font-mono font-semibold">{c.accountNumber}</span> · {c.firstName}{' '}
                        {c.lastName}
                      </div>
                      {!hasOrder && (
                        <button
                          type="button"
                          onClick={() => void handleInitiateReconnection(c.id)}
                          className="rounded bg-blue-900 px-2.5 py-1 text-white hover:bg-blue-950"
                        >
                          Generate Reconnection Payables
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                    <th className="px-4 py-3 font-semibold">Account #</th>
                    <th className="px-4 py-3 font-semibold">Consumer</th>
                    <th className="px-4 py-3 text-right font-semibold">Unpaid Bills</th>
                    <th className="px-4 py-3 text-right font-semibold">Penalty</th>
                    <th className="px-4 py-3 text-right font-semibold">Reconnection Fee</th>
                    <th className="px-4 py-3 text-right font-semibold">Total Payable</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    <th className="px-4 py-3 text-right font-semibold">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {reconnections.map((r) => (
                    <tr key={r.id}>
                      <td className="px-4 py-3 font-mono font-medium">{r.accountNumber}</td>
                      <td className="px-4 py-3 font-medium">{r.consumerName}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        {formatPeso(r.unpaidBillsCents)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        {formatPeso(r.penaltiesCents)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        {formatPeso(r.reconnectionFeeCents)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums">
                        {formatPeso(r.totalPayableCents)}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`font-medium ${
                            r.status === 'Completed'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : r.status === 'Cleared'
                              ? 'text-blue-800 dark:text-blue-400'
                              : 'text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          {r.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        {canUpdate && r.status !== 'Completed' && (
                          <button
                            type="button"
                            onClick={() => void handleCompleteReconnection(r.id)}
                            className="inline-flex items-center gap-1 text-emerald-700 hover:underline dark:text-emerald-400"
                          >
                            <Power className="h-3.5 w-3.5" />
                            Activate Service
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Modal Add / Edit Installation Request */}
      {showInstallModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <form
            onSubmit={handleSaveInstall}
            className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-lg border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Wrench className="h-4 w-4 text-blue-800 dark:text-blue-400" />
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                  {editingInstall
                    ? `Edit Installation Request (${editingInstall.referenceNumber})`
                    : 'Create New Water Connection Request'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowInstallModal(false)}
                className="rounded p-1 text-slate-400 hover:text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Applicant Name
                </label>
                <input
                  type="text"
                  required
                  value={instForm.applicantName}
                  onChange={(e) => setInstForm({ ...instForm, applicantName: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Contact Number
                </label>
                <input
                  type="text"
                  value={instForm.contactNumber}
                  onChange={(e) => setInstForm({ ...instForm, contactNumber: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Zone
                </label>
                <select
                  required
                  value={instForm.purokZone}
                  onChange={(e) => setInstForm({ ...instForm, purokZone: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                >
                  {(STANDARD_ZONES.includes(instForm.purokZone as (typeof STANDARD_ZONES)[number])
                    ? STANDARD_ZONES
                    : [instForm.purokZone, ...STANDARD_ZONES]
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
                  value={instForm.consumerType}
                  onChange={(e) => setInstForm({ ...instForm, consumerType: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                >
                  {settings.consumerTypes.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Installation Address
                </label>
                <input
                  type="text"
                  required
                  value={instForm.installationAddress}
                  onChange={(e) => setInstForm({ ...instForm, installationAddress: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Requested Date
                </label>
                <input
                  type="date"
                  required
                  value={instForm.requestedDate}
                  onChange={(e) => setInstForm({ ...instForm, requestedDate: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Standard Fee (₱)
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={instForm.installationFeePesos}
                  onChange={(e) => setInstForm({ ...instForm, installationFeePesos: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Additional Materials (₱)
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={instForm.additionalChargesPesos}
                  onChange={(e) => setInstForm({ ...instForm, additionalChargesPesos: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>

              {editingInstall && (
                <>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Status
                    </label>
                    <select
                      value={instForm.status}
                      onChange={(e) =>
                        setInstForm({ ...instForm, status: e.target.value as InstallationStatus })
                      }
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                    >
                      <option value="Pending">Pending</option>
                      <option value="Approved">Approved</option>
                      <option value="Scheduled">Scheduled</option>
                      <option value="In Progress">In Progress</option>
                      <option value="Completed">Completed</option>
                      <option value="Cancelled">Cancelled</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Scheduled Date
                    </label>
                    <input
                      type="date"
                      value={instForm.scheduledDate}
                      onChange={(e) => setInstForm({ ...instForm, scheduledDate: e.target.value })}
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Assigned Meter Number
                    </label>
                    <input
                      type="text"
                      value={instForm.meterNumberAssigned}
                      onChange={(e) =>
                        setInstForm({ ...instForm, meterNumberAssigned: e.target.value })
                      }
                      placeholder="e.g., MTR-4601"
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                    />
                  </div>
                </>
              )}

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Installation Notes
                </label>
                <textarea
                  rows={2}
                  value={instForm.notes}
                  onChange={(e) => setInstForm({ ...instForm, notes: e.target.value })}
                  placeholder="Optional site inspection, pipe distance, or schedule remarks..."
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
            </div>

            <div className="mt-6 flex justify-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setShowInstallModal(false)}
                className="rounded-md border border-slate-300 px-3.5 py-1.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingInstall}
                className="rounded-md bg-blue-900 px-4 py-1.5 text-xs font-medium text-white hover:bg-blue-950 disabled:opacity-50"
              >
                {savingInstall
                  ? 'Saving...'
                  : editingInstall
                  ? 'Save Changes'
                  : 'Submit Request'}
              </button>
            </div>
          </form>
        </div>
      )}

      {meterPrompt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <form
            onSubmit={handleCompleteWithMeter}
            className="w-full max-w-sm rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center gap-2">
              <Wrench className="h-4 w-4 text-blue-800" />
              <h3 className="font-display text-sm font-semibold">
                Assign Meter &amp; Complete Installation
              </h3>
            </div>
            <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">
              Completing {meterPrompt.inst.referenceNumber} will activate{' '}
              {meterPrompt.inst.applicantName}&apos;s water account.
            </p>
            <div className="mt-3">
              <label className="block text-xs font-medium">Assigned Water Meter Number</label>
              <input
                type="text"
                required
                value={meterPrompt.meter}
                onChange={(e) => setMeterPrompt({ ...meterPrompt, meter: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setMeterPrompt(null)}
                className="rounded border px-3 py-1.5 text-xs"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded bg-blue-900 px-3.5 py-1.5 text-xs font-medium text-white"
              >
                Complete &amp; Activate
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(disconnectTarget)}
        title={`Disconnect ${disconnectTarget?.consumer.accountNumber || ''}`}
        description={`Execute service disconnection for ${disconnectTarget?.consumer.firstName} ${disconnectTarget?.consumer.lastName}? All financial history and unpaid bills (${formatPeso(disconnectTarget?.totalOwedCents || 0)}) will be retained.`}
        confirmLabel="Execute Disconnection"
        destructive
        requireReason
        reasonLabel="Disconnection Reason"
        reasonValue={disconnectReason}
        onReasonChange={setDisconnectReason}
        onConfirm={() => void handleDisconnect()}
        onCancel={() => {
          setDisconnectTarget(null);
          setDisconnectReason('');
        }}
      />
    </div>
  );
};
