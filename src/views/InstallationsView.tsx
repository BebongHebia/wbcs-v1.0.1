import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Package, Pencil, Plus, Power, PowerOff, RotateCcw, Search, Trash2, UserCheck, Wrench, X } from 'lucide-react';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import { apiRequest } from '../lib/api.ts';
import { confirmAction, showErrorAlert, showSuccessToast } from '../lib/swal.ts';
import { formatBillingPeriodMonth, formatPeso, hasActionPermission, STANDARD_ZONES } from '../shared/permissions.ts';
import type {
  ConsumerRecord,
  DisconnectionRecord,
  InstallationLineItem,
  InstallationRecord,
  InstallationStatus,
  InventoryItem,
  ReconnectionRecord,
  SystemSettings,
  UserRecord,
} from '../shared/types.ts';

interface EligibleDisconnectionItem {
  consumer: ConsumerRecord;
  unpaidCount: number;
  unpaidMonthsCount: number;
  unpaidMonths: string[];
  maxOverdueDays: number;
  unpaidBillsTotalCents: number;
  unpaidInstallationsCents: number;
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
  const [allConsumers, setAllConsumers] = useState<ConsumerRecord[]>([]);
  const [zones, setZones] = useState<string[]>([...STANDARD_ZONES]);
  const [inventoryItems, setInventoryItems] = useState<InventoryItem[]>([]);

  // Selection for Bulk Multi-Delete on Installations table
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Modal Create / Edit Installation Request
  const [showInstallModal, setShowInstallModal] = useState(false);
  const [editingInstall, setEditingInstall] = useState<InstallationRecord | null>(null);
  const [savingInstall, setSavingInstall] = useState(false);

  // Consumer selector inside modal
  const [modalConsumerSearch, setModalConsumerSearch] = useState('');
  const [modalZoneFilter, setModalZoneFilter] = useState('');
  const [selectedConsumerId, setSelectedConsumerId] = useState('');

  // Inventory items selector inside modal
  const [selectedLineItems, setSelectedLineItems] = useState<InstallationLineItem[]>([]);
  const [pickInventoryId, setPickInventoryId] = useState('');
  const [pickQty, setPickQty] = useState('1');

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
  const [candidateSearch, setCandidateSearch] = useState('');
  const [candidateZoneFilter, setCandidateZoneFilter] = useState('');
  const [selectedCandidateIds, setSelectedCandidateIds] = useState<string[]>([]);
  const [imposingBatch, setImposingBatch] = useState(false);
  const [meterPrompt, setMeterPrompt] = useState<{ inst: InstallationRecord; meter: string } | null>(null);

  const canCreate = hasActionPermission(user, 'installations', 'create');
  const canUpdate = hasActionPermission(user, 'installations', 'update');
  const canDelete = hasActionPermission(user, 'installations', 'delete');

  const load = useCallback(async () => {
    try {
      const [instData, disConData, allConData, invData] = await Promise.all([
        apiRequest<{
          installations: InstallationRecord[];
          disconnections: DisconnectionRecord[];
          reconnections: ReconnectionRecord[];
          eligibleForDisconnection: EligibleDisconnectionItem[];
        }>('/api/installations'),
        apiRequest<{ consumers: ConsumerRecord[] }>('/api/consumers?status=Disconnected'),
        apiRequest<{ consumers: ConsumerRecord[]; zones?: string[] }>('/api/consumers'),
        apiRequest<{ items: InventoryItem[] }>('/api/inventory?activeOnly=true').catch(() => ({ items: [] })),
      ]);
      setInstallations(instData.installations);
      setDisconnections(instData.disconnections);
      setReconnections(instData.reconnections);
      setEligibleList(instData.eligibleForDisconnection);
      setDisconnectedConsumers(disConData.consumers);
      setAllConsumers(allConData.consumers);
      setZones(Array.from(new Set([...STANDARD_ZONES, ...(allConData.zones || [])])));
      setInventoryItems(invData.items || []);
      setSelectedIds((prev) =>
        prev.filter((id) => instData.installations.some((inst) => inst.id === id))
      );
      setSelectedCandidateIds((prev) =>
        prev.filter((id) =>
          instData.eligibleForDisconnection.some((e) => e.meetsThreshold && e.consumer.id === id)
        )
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

  const filteredModalConsumers = useMemo(() => {
    const q = modalConsumerSearch.trim().toLowerCase();
    return allConsumers.filter((c) => {
      if (modalZoneFilter && c.purokZone !== modalZoneFilter) return false;
      if (!q) return true;
      const fullName = `${c.firstName} ${c.middleName || ''} ${c.lastName}`.toLowerCase();
      return (
        fullName.includes(q) ||
        c.accountNumber.toLowerCase().includes(q) ||
        c.meterNumber.toLowerCase().includes(q) ||
        c.purokZone.toLowerCase().includes(q)
      );
    });
  }, [allConsumers, modalConsumerSearch, modalZoneFilter]);

  const selectedModalConsumer = useMemo(
    () => allConsumers.find((c) => c.id === selectedConsumerId) || null,
    [allConsumers, selectedConsumerId]
  );

  const handleSelectConsumerInModal = (c: ConsumerRecord) => {
    const fullName = `${c.firstName} ${c.middleName ? `${c.middleName} ` : ''}${c.lastName}`.trim();
    setSelectedConsumerId(c.id);
    setInstForm((prev) => ({
      ...prev,
      applicantName: fullName,
      contactNumber: c.contactNumber || '',
      installationAddress: c.address,
      purokZone: c.purokZone,
      consumerType: c.consumerType,
    }));
  };

  const syncTotalsFromLineItems = (lines: InstallationLineItem[]) => {
    let serviceCents = 0;
    let materialCents = 0;
    for (const line of lines) {
      const cat = inventoryItems.find((x) => x.id === line.itemId);
      const isService = cat ? cat.category === 'Service' || cat.unit === 'service' : line.unit === 'service';
      if (isService) serviceCents += line.totalCents;
      else materialCents += line.totalCents;
    }
    setInstForm((prev) => ({
      ...prev,
      installationFeePesos: (serviceCents / 100).toFixed(2),
      additionalChargesPesos: (materialCents / 100).toFixed(2),
    }));
  };

  const handleAddLineItem = () => {
    const item = inventoryItems.find((x) => x.id === pickInventoryId);
    const qty = Number(pickQty);
    if (!item || !Number.isFinite(qty) || qty <= 0) return;

    const cleanQty = Math.round(qty * 100) / 100;
    let updated: InstallationLineItem[];
    const existingIdx = selectedLineItems.findIndex((l) => l.itemId === item.id);
    if (existingIdx >= 0) {
      updated = selectedLineItems.map((l, idx) => {
        if (idx !== existingIdx) return l;
        const nextQty = Math.round((l.quantity + cleanQty) * 100) / 100;
        return {
          ...l,
          quantity: nextQty,
          totalCents: Math.round(item.unitPriceCents * nextQty),
        };
      });
    } else {
      updated = [
        ...selectedLineItems,
        {
          itemId: item.id,
          itemCode: item.itemCode,
          name: item.name,
          unit: item.unit,
          unitPriceCents: item.unitPriceCents,
          quantity: cleanQty,
          totalCents: Math.round(item.unitPriceCents * cleanQty),
        },
      ];
    }
    setSelectedLineItems(updated);
    syncTotalsFromLineItems(updated);
    setPickQty('1');
  };

  const handleUpdateLineItemQty = (itemId: string, nextQtyRaw: string) => {
    const qty = Number(nextQtyRaw);
    if (!Number.isFinite(qty) || qty <= 0) return;
    const cleanQty = Math.round(qty * 100) / 100;
    const updated = selectedLineItems.map((l) =>
      l.itemId === itemId
        ? { ...l, quantity: cleanQty, totalCents: Math.round(l.unitPriceCents * cleanQty) }
        : l
    );
    setSelectedLineItems(updated);
    syncTotalsFromLineItems(updated);
  };

  const handleRemoveLineItem = (itemId: string) => {
    const updated = selectedLineItems.filter((l) => l.itemId !== itemId);
    setSelectedLineItems(updated);
    if (updated.length > 0) {
      syncTotalsFromLineItems(updated);
    } else {
      setInstForm((prev) => ({
        ...prev,
        installationFeePesos: '0.00',
        additionalChargesPesos: '0.00',
      }));
    }
  };

  const openAddInstallModal = () => {
    setEditingInstall(null);
    setSelectedConsumerId('');
    setModalConsumerSearch('');
    setModalZoneFilter('');
    setSelectedLineItems([]);
    setPickInventoryId(inventoryItems[0]?.id || '');
    setPickQty('1');
    setInstForm({
      applicantName: '',
      contactNumber: '',
      installationAddress: '',
      purokZone: STANDARD_ZONES[0],
      consumerType: settings.consumerTypes[0] || 'Residential',
      requestedDate: new Date().toISOString().slice(0, 10),
      scheduledDate: '',
      installationFeePesos:
        inventoryItems.length > 0
          ? '0.00'
          : (settings.standardInstallationFeeCents / 100).toFixed(2),
      additionalChargesPesos: '0.00',
      status: 'Pending',
      meterNumberAssigned: '',
      notes: '',
    });
    setShowInstallModal(true);
  };

  const openEditInstallModal = (inst: InstallationRecord) => {
    setEditingInstall(inst);
    setSelectedConsumerId(inst.consumerId || '');
    setModalConsumerSearch('');
    setModalZoneFilter('');
    setSelectedLineItems(inst.lineItems || []);
    setPickInventoryId(inventoryItems[0]?.id || '');
    setPickQty('1');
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
    if (!editingInstall && !selectedConsumerId) {
      await showErrorAlert(
        'Consumer Required',
        'Please select an applicant from the Consumer list before submitting.'
      );
      return;
    }
    setSavingInstall(true);
    try {
      const payloadLineItems = selectedLineItems.map((l) => ({
        itemId: l.itemId,
        quantity: l.quantity,
      }));

      if (editingInstall) {
        await apiRequest(`/api/installations/${editingInstall.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            consumerId: selectedConsumerId || undefined,
            applicantName: instForm.applicantName,
            contactNumber: instForm.contactNumber,
            installationAddress: instForm.installationAddress,
            purokZone: instForm.purokZone,
            consumerType: instForm.consumerType,
            requestedDate: instForm.requestedDate,
            scheduledDate: instForm.scheduledDate,
            installationFeePesos: Number(instForm.installationFeePesos),
            additionalChargesPesos: Number(instForm.additionalChargesPesos || 0),
            lineItems: payloadLineItems,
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
            consumerId: selectedConsumerId,
            applicantName: instForm.applicantName,
            contactNumber: instForm.contactNumber,
            installationAddress: instForm.installationAddress,
            purokZone: instForm.purokZone,
            consumerType: instForm.consumerType,
            requestedDate: instForm.requestedDate,
            installationFeePesos: Number(instForm.installationFeePesos),
            additionalChargesPesos: Number(instForm.additionalChargesPesos || 0),
            lineItems: payloadLineItems,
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

  const disconnectionCandidates = useMemo(
    () => eligibleList.filter((item) => item.meetsThreshold),
    [eligibleList]
  );

  const belowThresholdAccounts = useMemo(
    () => eligibleList.filter((item) => !item.meetsThreshold),
    [eligibleList]
  );

  const filteredCandidates = useMemo(() => {
    const q = candidateSearch.trim().toLowerCase();
    return disconnectionCandidates.filter((item) => {
      if (candidateZoneFilter && item.consumer.purokZone !== candidateZoneFilter) return false;
      if (!q) return true;
      const fullName = `${item.consumer.firstName} ${item.consumer.middleName || ''} ${item.consumer.lastName}`.toLowerCase();
      return (
        fullName.includes(q) ||
        item.consumer.accountNumber.toLowerCase().includes(q) ||
        item.consumer.purokZone.toLowerCase().includes(q)
      );
    });
  }, [disconnectionCandidates, candidateSearch, candidateZoneFilter]);

  const toggleCandidateSelectAll = () => {
    const visibleIds = filteredCandidates.map((c) => c.consumer.id);
    const allSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedCandidateIds.includes(id));
    if (allSelected) {
      setSelectedCandidateIds((prev) => prev.filter((id) => !visibleIds.includes(id)));
    } else {
      setSelectedCandidateIds(Array.from(new Set([...selectedCandidateIds, ...visibleIds])));
    }
  };

  const openSingleDisconnectConfirm = (item: EligibleDisconnectionItem) => {
    const monthLabels = (item.unpaidMonths || []).map((m) => formatBillingPeriodMonth(m)).join(', ');
    setDisconnectTarget(item);
    setDisconnectReason(
      `${item.unpaidMonthsCount} months unpaid bills${monthLabels ? ` (${monthLabels})` : ''}`
    );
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

  const handleImposeBatchDisconnection = async (useSelectedOnly: boolean) => {
    const targetIds = useSelectedOnly
      ? selectedCandidateIds
      : filteredCandidates.map((c) => c.consumer.id);
    if (targetIds.length === 0) return;

    const ok = await confirmAction({
      title: `Impose Disconnection on ${targetIds.length} Candidate(s)?`,
      text: `This will mark ${targetIds.length} active consumer account(s) with ${settings.disconnectionUnpaidBillsThreshold || 2}+ unpaid billing months as Disconnected. When they pay, a ${formatPeso(settings.reconnectionFeeCents || 20000)} reconnection fee will automatically apply.`,
      confirmButtonText: `Impose Disconnection (${targetIds.length})`,
      destructive: true,
    });
    if (!ok) return;

    setImposingBatch(true);
    try {
      const res = await apiRequest<{ disconnectedCount: number }>('/api/disconnections/impose-candidates', {
        method: 'POST',
        body: JSON.stringify({ consumerIds: targetIds }),
      });
      setSelectedCandidateIds([]);
      await load();
      await showSuccessToast(
        'Disconnections Imposed',
        `Marked ${res.disconnectedCount} consumer account(s) as Disconnected.`
      );
    } catch (err) {
      await showErrorAlert(
        'Batch Disconnection Failed',
        err instanceof Error ? err.message : 'Failed to impose disconnections.'
      );
    } finally {
      setImposingBatch(false);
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
            Manage new connection pipelines, disconnection candidates ({settings.disconnectionUnpaidBillsThreshold || 2}+ months unpaid bills), and reconnection clearances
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
          Disconnection Candidates ({disconnectionCandidates.length})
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
                          {inst.lineItems && inst.lineItems.length > 0 && (
                            <div className="mt-1 text-[11px] text-blue-800 dark:text-blue-400">
                              Items: {inst.lineItems.map((l) => `${l.name} (${l.quantity} ${l.unit})`).join(', ')}
                            </div>
                          )}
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
          {/* Primary List: Disconnection Candidates (2+ Months Unpaid Bills) */}
          <div className="overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <div className="border-b border-slate-200 p-4 dark:border-slate-800">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Disconnection Candidates ({filteredCandidates.length})
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Basis of disconnection: active consumers with {settings.disconnectionUnpaidBillsThreshold || 2} or more unpaid billing months.
                    Disconnected accounts automatically incur a {formatPeso(settings.reconnectionFeeCents || 20000)} fee upon payment.
                  </p>
                </div>

                {canUpdate && filteredCandidates.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    {selectedCandidateIds.length > 0 && (
                      <button
                        type="button"
                        disabled={imposingBatch}
                        onClick={() => void handleImposeBatchDisconnection(true)}
                        className="inline-flex items-center gap-1.5 rounded-md bg-red-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-red-800 disabled:opacity-50"
                      >
                        <PowerOff className="h-3.5 w-3.5" />
                        Impose Selected ({selectedCandidateIds.length})
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={imposingBatch}
                      onClick={() => void handleImposeBatchDisconnection(false)}
                      className="inline-flex items-center gap-1.5 rounded-md border border-red-300 bg-red-50 px-3 py-1.5 text-xs font-medium text-red-800 hover:bg-red-100 disabled:opacity-50 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300"
                    >
                      <PowerOff className="h-3.5 w-3.5" />
                      Impose Disconnection on All ({filteredCandidates.length})
                    </button>
                  </div>
                )}
              </div>

              <div className="mt-3 grid gap-3 sm:grid-cols-12">
                <div className="sm:col-span-7">
                  <div className="relative">
                    <Search className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5 text-slate-400" />
                    <input
                      type="text"
                      value={candidateSearch}
                      onChange={(e) => setCandidateSearch(e.target.value)}
                      placeholder="Search candidate name, account #, or zone..."
                      className="w-full rounded-md border border-slate-300 bg-white py-1.5 pr-3 pl-8 text-xs dark:border-slate-700 dark:bg-slate-950"
                    />
                  </div>
                </div>
                <div className="sm:col-span-5">
                  <select
                    value={candidateZoneFilter}
                    onChange={(e) => setCandidateZoneFilter(e.target.value)}
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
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

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                    {canUpdate && (
                      <th className="w-10 px-4 py-3">
                        <input
                          type="checkbox"
                          checked={
                            filteredCandidates.length > 0 &&
                            filteredCandidates.every((c) => selectedCandidateIds.includes(c.consumer.id))
                          }
                          onChange={toggleCandidateSelectAll}
                          aria-label="Select all disconnection candidates"
                          className="rounded border-slate-300"
                        />
                      </th>
                    )}
                    <th className="px-4 py-3 font-semibold">Account #</th>
                    <th className="px-4 py-3 font-semibold">Consumer &amp; Zone</th>
                    <th className="px-4 py-3 font-semibold">Unpaid Months</th>
                    <th className="px-4 py-3 text-right font-semibold">Water Bills</th>
                    <th className="px-4 py-3 text-right font-semibold">Installations</th>
                    <th className="px-4 py-3 text-right font-semibold">Total Payable</th>
                    <th className="px-4 py-3 text-right font-semibold">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredCandidates.length === 0 ? (
                    <tr>
                      <td colSpan={canUpdate ? 8 : 7} className="px-4 py-8 text-center text-slate-500">
                        No disconnection candidates currently meet the {settings.disconnectionUnpaidBillsThreshold || 2}-month unpaid bills basis.
                      </td>
                    </tr>
                  ) : (
                    filteredCandidates.map((item) => {
                      const isChecked = selectedCandidateIds.includes(item.consumer.id);
                      const monthList = (item.unpaidMonths || [])
                        .map((m) => formatBillingPeriodMonth(m))
                        .join(', ');
                      return (
                        <tr key={item.consumer.id} className={isChecked ? 'bg-red-50/40 dark:bg-red-950/20' : ''}>
                          {canUpdate && (
                            <td className="px-4 py-3">
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={() =>
                                  setSelectedCandidateIds((prev) =>
                                    prev.includes(item.consumer.id)
                                      ? prev.filter((id) => id !== item.consumer.id)
                                      : [...prev, item.consumer.id]
                                  )
                                }
                                aria-label={`Select ${item.consumer.accountNumber}`}
                                className="rounded border-slate-300"
                              />
                            </td>
                          )}
                          <td className="px-4 py-3 font-mono font-semibold text-slate-900 dark:text-slate-100">
                            {item.consumer.accountNumber}
                          </td>
                          <td className="px-4 py-3">
                            <div className="font-medium text-slate-900 dark:text-slate-100">
                              {item.consumer.firstName} {item.consumer.middleName ? `${item.consumer.middleName} ` : ''}
                              {item.consumer.lastName}
                            </div>
                            <div className="text-[11px] text-slate-500">{item.consumer.purokZone}</div>
                          </td>
                          <td className="px-4 py-3">
                            <div className="font-mono font-bold text-red-700 dark:text-red-400">
                              {item.unpaidMonthsCount} month{item.unpaidMonthsCount === 1 ? '' : 's'}
                            </div>
                            {monthList && (
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">{monthList}</div>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums">
                            {formatPeso(item.unpaidBillsTotalCents ?? item.totalOwedCents)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                            {formatPeso(item.unpaidInstallationsCents ?? 0)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono font-bold tabular-nums text-red-700 dark:text-red-400">
                            {formatPeso(item.totalOwedCents)}
                          </td>
                          <td className="px-4 py-3 text-right">
                            {canUpdate && (
                              <button
                                type="button"
                                onClick={() => openSingleDisconnectConfirm(item)}
                                className="inline-flex items-center gap-1 rounded bg-red-700 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-red-800"
                              >
                                <PowerOff className="h-3 w-3" />
                                Impose Disconnection
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Accounts with 1 Unpaid Month (Below 2-Month Disconnection Basis) */}
          {belowThresholdAccounts.length > 0 && (
            <div className="overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
              <div className="border-b border-slate-200 px-4 py-3 dark:border-slate-800">
                <h3 className="font-display text-sm font-semibold">
                  Accounts Below Disconnection Basis ({belowThresholdAccounts.length})
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Active consumers with 1 unpaid month (monitoring only — disconnection requires {settings.disconnectionUnpaidBillsThreshold || 2} unpaid months).
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                      <th className="px-4 py-2.5 font-semibold">Account #</th>
                      <th className="px-4 py-2.5 font-semibold">Consumer &amp; Zone</th>
                      <th className="px-4 py-2.5 font-semibold">Unpaid Months</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Total Payable</th>
                      <th className="px-4 py-2.5 font-semibold">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {belowThresholdAccounts.map((item) => (
                      <tr key={item.consumer.id}>
                        <td className="px-4 py-2.5 font-mono font-medium">{item.consumer.accountNumber}</td>
                        <td className="px-4 py-2.5">
                          {item.consumer.firstName} {item.consumer.lastName} ·{' '}
                          <span className="text-slate-500">{item.consumer.purokZone}</span>
                        </td>
                        <td className="px-4 py-2.5">
                          <span className="font-mono font-medium">
                            {item.unpaidMonthsCount} month
                          </span>{' '}
                          <span className="text-slate-500">
                            ({(item.unpaidMonths || []).map((m) => formatBillingPeriodMonth(m)).join(', ')})
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums">
                          {formatPeso(item.totalOwedCents)}
                        </td>
                        <td className="px-4 py-2.5 text-slate-500">Below 2-Month Basis</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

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
                    <th className="px-4 py-3 font-semibold">Unpaid Months</th>
                    <th className="px-4 py-3 text-right font-semibold">Payable at Disconnect</th>
                    <th className="px-4 py-3 font-semibold">Reason &amp; Personnel</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {disconnections.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-6 text-center text-slate-500">
                        No disconnection records yet.
                      </td>
                    </tr>
                  ) : (
                    disconnections.map((d) => (
                      <tr key={d.id}>
                        <td className="px-4 py-3 font-mono">{d.disconnectionDate}</td>
                        <td className="px-4 py-3 font-mono">{d.accountNumber}</td>
                        <td className="px-4 py-3 font-medium">{d.consumerName}</td>
                        <td className="px-4 py-3 font-mono">
                          {d.unpaidMonthsCount ? `${d.unpaidMonthsCount} mo(s)` : '—'}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums">
                          {formatPeso(d.overdueAmountCents)}
                        </td>
                        <td className="px-4 py-3 text-slate-600 dark:text-slate-400">
                          {d.reason} · {d.responsiblePersonnel}
                        </td>
                      </tr>
                    ))
                  )}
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
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-display text-sm font-semibold">Disconnected Consumers</h3>
                <span className="text-xs text-slate-500">
                  {formatPeso(settings.reconnectionFeeCents || 20000)} reconnection fee is automatically added when paying.
                </span>
              </div>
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
            className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-lg border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900"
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

            <div className="mt-4 space-y-5">
              {/* Step 1: Select Applicant from Consumers */}
              <div className="rounded-lg border border-slate-200 bg-slate-50/50 p-4 dark:border-slate-800 dark:bg-slate-950/40">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <UserCheck className="h-4 w-4 text-blue-800 dark:text-blue-400" />
                    <h4 className="font-display text-xs font-semibold text-slate-900 dark:text-slate-100">
                      1. Select Consumer Applicant ({filteredModalConsumers.length})
                    </h4>
                  </div>
                  {(modalConsumerSearch || modalZoneFilter) && (
                    <button
                      type="button"
                      onClick={() => {
                        setModalConsumerSearch('');
                        setModalZoneFilter('');
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-800 hover:underline dark:text-blue-400"
                    >
                      <RotateCcw className="h-3 w-3" />
                      Reset Filter
                    </button>
                  )}
                </div>

                <div className="mt-2.5 grid gap-2 sm:grid-cols-12">
                  <div className="relative sm:col-span-7">
                    <Search className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5 text-slate-400" />
                    <input
                      type="text"
                      value={modalConsumerSearch}
                      onChange={(e) => setModalConsumerSearch(e.target.value)}
                      placeholder="Search consumer name, account #, or meter #..."
                      className="w-full rounded-md border border-slate-300 bg-white py-1.5 pr-3 pl-8 text-xs dark:border-slate-700 dark:bg-slate-950"
                    />
                  </div>
                  <div className="sm:col-span-5">
                    <select
                      value={modalZoneFilter}
                      onChange={(e) => setModalZoneFilter(e.target.value)}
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

                <div className="mt-2.5 max-h-40 overflow-x-auto overflow-y-auto rounded-md border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 z-10">
                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                        <th className="px-3 py-1.5 font-semibold">Account #</th>
                        <th className="px-3 py-1.5 font-semibold">Consumer Name</th>
                        <th className="px-3 py-1.5 font-semibold">Zone</th>
                        <th className="px-3 py-1.5 font-semibold">Type</th>
                        <th className="px-3 py-1.5 text-right font-semibold">Select</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {filteredModalConsumers.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="px-3 py-4 text-center text-slate-500">
                            No consumers found. Register the consumer in Consumers page first.
                          </td>
                        </tr>
                      ) : (
                        filteredModalConsumers.map((c) => {
                          const isSelected = c.id === selectedConsumerId;
                          return (
                            <tr
                              key={c.id}
                              onClick={() => handleSelectConsumerInModal(c)}
                              className={`cursor-pointer ${
                                isSelected ? '!bg-blue-50/90 dark:!bg-blue-950/50' : ''
                              }`}
                            >
                              <td className="px-3 py-1.5 font-mono font-semibold text-blue-800 dark:text-blue-400">
                                {c.accountNumber}
                              </td>
                              <td className="px-3 py-1.5 font-medium text-slate-900 dark:text-slate-100">
                                {c.firstName} {c.middleName ? `${c.middleName} ` : ''}
                                {c.lastName}
                              </td>
                              <td className="px-3 py-1.5">{c.purokZone}</td>
                              <td className="px-3 py-1.5">{c.consumerType}</td>
                              <td className="px-3 py-1.5 text-right">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleSelectConsumerInModal(c);
                                  }}
                                  className={`rounded px-2 py-0.5 text-[11px] font-medium ${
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

                {selectedModalConsumer && (
                  <div className="mt-2.5 rounded-md border border-blue-200 bg-blue-50/70 px-3 py-2 text-xs text-blue-950 dark:border-blue-900 dark:bg-blue-950/30 dark:text-blue-100">
                    Populated from{' '}
                    <span className="font-mono font-semibold">{selectedModalConsumer.accountNumber}</span>:{' '}
                    <span className="font-semibold">{instForm.applicantName}</span> · {instForm.purokZone} ·{' '}
                    {instForm.consumerType}
                  </div>
                )}
              </div>

              {/* Populated Consumer Details */}
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Applicant Name
                  </label>
                  <input
                    type="text"
                    required
                    value={instForm.applicantName}
                    onChange={(e) => setInstForm({ ...instForm, applicantName: e.target.value })}
                    placeholder="Select consumer above to populate"
                    className="mt-1 w-full rounded-md border border-slate-300 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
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
                    {(zones.includes(instForm.purokZone)
                      ? zones
                      : [instForm.purokZone, ...zones]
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
              </div>

              {/* Step 2: Inventory & Pricing Item Selection */}
              <div className="rounded-lg border border-slate-200 bg-slate-50/50 p-4 dark:border-slate-800 dark:bg-slate-950/40">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Package className="h-4 w-4 text-blue-800 dark:text-blue-400" />
                    <h4 className="font-display text-xs font-semibold text-slate-900 dark:text-slate-100">
                      2. Installation Items &amp; Materials (from Inventory &amp; Pricing)
                    </h4>
                  </div>
                  <div className="font-mono text-xs font-bold text-blue-900 dark:text-blue-400">
                    Total Charges:{' '}
                    {formatPeso(
                      Math.round(
                        (Number(instForm.installationFeePesos || 0) +
                          Number(instForm.additionalChargesPesos || 0)) *
                          100
                      )
                    )}
                  </div>
                </div>

                {inventoryItems.length === 0 ? (
                  <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">
                    No active items in Inventory &amp; Pricing yet. Add items on the Inventory &amp; Pricing page, or enter fee totals below.
                  </p>
                ) : (
                  <div className="mt-3 grid gap-2 sm:grid-cols-12">
                    <div className="sm:col-span-7">
                      <select
                        value={pickInventoryId}
                        onChange={(e) => setPickInventoryId(e.target.value)}
                        className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                      >
                        <option value="">Select service or material item...</option>
                        {inventoryItems.map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.name} — {formatPeso(item.unitPriceCents)} / {item.unit}
                            {item.category !== 'Service' && item.unit !== 'service'
                              ? ` (Stock: ${item.stockQty})`
                              : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="sm:col-span-3">
                      <input
                        type="number"
                        min={0.01}
                        step="0.01"
                        value={pickQty}
                        onChange={(e) => setPickQty(e.target.value)}
                        placeholder="Qty / Meters"
                        className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <button
                        type="button"
                        onClick={handleAddLineItem}
                        disabled={!pickInventoryId}
                        className="flex w-full items-center justify-center gap-1 rounded-md bg-blue-900 px-3 py-2 text-xs font-medium text-white hover:bg-blue-950 disabled:opacity-50"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Add
                      </button>
                    </div>
                  </div>
                )}

                {selectedLineItems.length > 0 && (
                  <div className="mt-3 overflow-x-auto rounded-md border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                          <th className="px-3 py-2 font-semibold">Item / Service</th>
                          <th className="px-3 py-2 text-right font-semibold">Unit Price</th>
                          <th className="px-3 py-2 text-right font-semibold">Qty / Unit</th>
                          <th className="px-3 py-2 text-right font-semibold">Subtotal</th>
                          <th className="px-3 py-2 text-right font-semibold">Remove</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {selectedLineItems.map((line) => (
                          <tr key={line.itemId}>
                            <td className="px-3 py-2 font-medium text-slate-900 dark:text-slate-100">
                              {line.name}{' '}
                              <span className="font-mono text-[11px] text-slate-500">
                                ({line.itemCode})
                              </span>
                            </td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums">
                              {formatPeso(line.unitPriceCents)} / {line.unit}
                            </td>
                            <td className="px-3 py-2 text-right">
                              <div className="inline-flex items-center gap-1">
                                <input
                                  type="number"
                                  min={0.01}
                                  step="0.01"
                                  value={line.quantity}
                                  onChange={(e) => handleUpdateLineItemQty(line.itemId, e.target.value)}
                                  className="w-20 rounded border border-slate-300 bg-white px-2 py-1 text-right font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                                />
                                <span className="text-[11px] text-slate-500">{line.unit}</span>
                              </div>
                            </td>
                            <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums">
                              {formatPeso(line.totalCents)}
                            </td>
                            <td className="px-3 py-2 text-right">
                              <button
                                type="button"
                                onClick={() => handleRemoveLineItem(line.itemId)}
                                className="inline-flex items-center gap-1 text-red-700 hover:underline dark:text-red-400"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Service / Installation Fee (₱)
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      readOnly={selectedLineItems.length > 0}
                      value={instForm.installationFeePesos}
                      onChange={(e) =>
                        setInstForm({ ...instForm, installationFeePesos: e.target.value })
                      }
                      className={`mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 ${
                        selectedLineItems.length > 0
                          ? 'bg-slate-100 text-slate-700 dark:bg-slate-900 dark:text-slate-300'
                          : 'bg-white dark:bg-slate-950'
                      }`}
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Materials Subtotal (Hose, Elbow, Fittings ₱)
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      readOnly={selectedLineItems.length > 0}
                      value={instForm.additionalChargesPesos}
                      onChange={(e) =>
                        setInstForm({ ...instForm, additionalChargesPesos: e.target.value })
                      }
                      className={`mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 ${
                        selectedLineItems.length > 0
                          ? 'bg-slate-100 text-slate-700 dark:bg-slate-900 dark:text-slate-300'
                          : 'bg-white dark:bg-slate-950'
                      }`}
                    />
                  </div>
                </div>
              </div>

              <div>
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
