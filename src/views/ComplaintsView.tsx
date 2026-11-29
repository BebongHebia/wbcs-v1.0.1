import React, { useCallback, useEffect, useState } from 'react';
import { MessageSquareWarning, Pencil, Plus, Trash2, X } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { confirmAction, showErrorAlert, showSuccessToast } from '../lib/swal.ts';
import { hasActionPermission } from '../shared/permissions.ts';
import type {
  ComplaintCategory,
  ComplaintRecord,
  ComplaintStatus,
  ConsumerRecord,
  UserRecord,
} from '../shared/types.ts';

const CATEGORIES: ComplaintCategory[] = [
  'Incorrect Water Bill',
  'Abnormal Consumption',
  'Water Leakage',
  'Damaged Meter',
  'No Water Supply',
  'Low Water Pressure',
  'Payment Dispute',
  'Installation Concern',
  'Other',
];

interface ComplaintsViewProps {
  user: UserRecord;
  refreshTrigger: number;
}

export const ComplaintsView: React.FC<ComplaintsViewProps> = ({ user, refreshTrigger }) => {
  const [complaints, setComplaints] = useState<ComplaintRecord[]>([]);
  const [consumers, setConsumers] = useState<ConsumerRecord[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Modal Create / Edit Complaint
  const [showComplaintModal, setShowComplaintModal] = useState(false);
  const [editingComplaint, setEditingComplaint] = useState<ComplaintRecord | null>(null);
  const [saving, setSaving] = useState(false);

  const [consumerId, setConsumerId] = useState('');
  const [category, setCategory] = useState<ComplaintCategory>('Incorrect Water Bill');
  const [description, setDescription] = useState('');
  const [assignedPersonnelName, setAssignedPersonnelName] = useState('');
  const [status, setStatus] = useState<ComplaintStatus>('Pending');
  const [resolutionText, setResolutionText] = useState('');

  const canCreate = hasActionPermission(user, 'complaints', 'create');
  const canUpdate = hasActionPermission(user, 'complaints', 'update');
  const canDelete = hasActionPermission(user, 'complaints', 'delete');

  const load = useCallback(async () => {
    try {
      const [cmpRes, conRes] = await Promise.all([
        apiRequest<{ complaints: ComplaintRecord[] }>('/api/complaints'),
        apiRequest<{ consumers: ConsumerRecord[] }>('/api/consumers'),
      ]);
      setComplaints(cmpRes.complaints);
      setConsumers(conRes.consumers);
      setSelectedIds((prev) =>
        prev.filter((id) => cmpRes.complaints.some((c) => c.id === id))
      );
      if (!consumerId && conRes.consumers[0]) setConsumerId(conRes.consumers[0].id);
    } catch (err) {
      await showErrorAlert(
        'Load Error',
        err instanceof Error ? err.message : 'Unable to load complaints.'
      );
    }
  }, [consumerId]);

  useEffect(() => {
    void load();
  }, [load, refreshTrigger]);

  const openAddComplaintModal = () => {
    setEditingComplaint(null);
    setConsumerId(consumers[0]?.id || '');
    setCategory('Incorrect Water Bill');
    setDescription('');
    setAssignedPersonnelName('');
    setStatus('Pending');
    setResolutionText('');
    setShowComplaintModal(true);
  };

  const openEditComplaintModal = (c: ComplaintRecord) => {
    setEditingComplaint(c);
    setConsumerId(c.consumerId);
    setCategory(c.category);
    setDescription(c.description);
    setAssignedPersonnelName(c.assignedPersonnelName || '');
    setStatus(c.status);
    setResolutionText(c.resolution || '');
    setShowComplaintModal(true);
  };

  const handleSaveComplaint = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editingComplaint) {
        await apiRequest(`/api/complaints/${editingComplaint.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            consumerId,
            category,
            description,
            assignedPersonnelName,
            status,
            resolution: resolutionText,
          }),
        });
        setShowComplaintModal(false);
        await load();
        await showSuccessToast(
          'Complaint Updated',
          `${editingComplaint.referenceNumber} has been saved.`
        );
      } else {
        await apiRequest('/api/complaints', {
          method: 'POST',
          body: JSON.stringify({ consumerId, category, description, assignedPersonnelName }),
        });
        setShowComplaintModal(false);
        setDescription('');
        setAssignedPersonnelName('');
        await load();
        await showSuccessToast('Complaint Filed', 'Consumer complaint logged and task assigned.');
      }
    } catch (err) {
      await showErrorAlert(
        'Save Failed',
        err instanceof Error ? err.message : 'Failed to save complaint.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteComplaint = async (c: ComplaintRecord) => {
    const ok = await confirmAction({
      title: `Delete Complaint ${c.referenceNumber}?`,
      text: `Permanently delete complaint "${c.category}" for ${c.consumerName}?`,
      confirmButtonText: 'Delete Complaint',
      destructive: true,
    });
    if (!ok) return;

    try {
      await apiRequest(`/api/complaints/${c.id}`, { method: 'DELETE' });
      await load();
      await showSuccessToast('Complaint Deleted', `${c.referenceNumber} has been removed.`);
    } catch (err) {
      await showErrorAlert(
        'Delete Failed',
        err instanceof Error ? err.message : 'Unable to delete complaint.'
      );
    }
  };

  const handleBulkDelete = async (deleteAll: boolean) => {
    const count = deleteAll ? complaints.length : selectedIds.length;
    if (count === 0) return;

    const ok = await confirmAction({
      title: deleteAll
        ? `Delete ALL ${count} Complaints?`
        : `Delete ${count} Selected Complaint(s)?`,
      text: deleteAll
        ? 'This will permanently delete all recorded consumer complaints.'
        : `This will permanently delete the ${count} checked complaint(s).`,
      confirmButtonText: deleteAll ? 'Delete All' : `Delete (${count})`,
      destructive: true,
    });
    if (!ok) return;

    try {
      const res = await apiRequest<{ deletedCount: number }>('/api/complaints/bulk-delete', {
        method: 'POST',
        body: JSON.stringify(deleteAll ? { deleteAll: true } : { ids: selectedIds }),
      });
      setSelectedIds([]);
      await load();
      await showSuccessToast('Bulk Delete Complete', `Removed ${res.deletedCount} complaint(s).`);
    } catch (err) {
      await showErrorAlert(
        'Bulk Delete Failed',
        err instanceof Error ? err.message : 'Unable to complete bulk deletion.'
      );
    }
  };

  const allChecked =
    complaints.length > 0 && complaints.every((c) => selectedIds.includes(c.id));

  const toggleSelectAll = () => {
    if (allChecked) {
      setSelectedIds([]);
    } else {
      setSelectedIds(complaints.map((c) => c.id));
    }
  };

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
            Consumer Complaint Management
          </h2>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Record, assign, edit, and resolve billing, meter, leakage, and water supply concerns
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canDelete && complaints.length > 0 && (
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
          {canCreate && (
            <button
              type="button"
              onClick={openAddComplaintModal}
              className="flex items-center gap-2 whitespace-nowrap rounded-md bg-blue-900 px-4 py-2 text-xs font-medium text-white hover:bg-blue-950"
            >
              <Plus className="h-3.5 w-3.5" />
              Log Complaint
            </button>
          )}
        </div>
      </div>

      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                <th className="w-10 px-4 py-3">
                  <input
                    type="checkbox"
                    checked={allChecked}
                    onChange={toggleSelectAll}
                    aria-label="Select all complaints"
                    className="rounded border-slate-300"
                  />
                </th>
                <th className="px-4 py-3 font-semibold">Ref #</th>
                <th className="px-4 py-3 font-semibold">Consumer</th>
                <th className="px-4 py-3 font-semibold">Category &amp; Details</th>
                <th className="px-4 py-3 font-semibold">Assigned To</th>
                <th className="px-4 py-3 font-semibold">Filed</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                {(canUpdate || canDelete) && (
                  <th className="px-4 py-3 text-right font-semibold">Actions</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {complaints.length === 0 ? (
                <tr>
                  <td
                    colSpan={canUpdate || canDelete ? 8 : 7}
                    className="px-4 py-8 text-center text-slate-500"
                  >
                    No consumer complaints recorded.
                  </td>
                </tr>
              ) : (
                complaints.map((c) => {
                  const isChecked = selectedIds.includes(c.id);
                  return (
                    <tr
                      key={c.id}
                      className={isChecked ? 'bg-blue-50/40 dark:bg-blue-950/20' : ''}
                    >
                      <td className="px-4 py-3">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => toggleSelectOne(c.id)}
                          aria-label={`Select ${c.referenceNumber}`}
                          className="rounded border-slate-300"
                        />
                      </td>
                      <td className="px-4 py-3 font-mono font-semibold">{c.referenceNumber}</td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {c.consumerName}
                        </div>
                        <div className="font-mono text-[11px] text-slate-500">
                          {c.accountNumber}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium">{c.category}</div>
                        <div className="mt-0.5 text-slate-600 dark:text-slate-400">
                          {c.description}
                        </div>
                        {c.resolution && (
                          <div className="mt-1 text-emerald-700 dark:text-emerald-400">
                            Resolution: {c.resolution} ({c.dateResolved})
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">{c.assignedPersonnelName || 'Unassigned'}</td>
                      <td className="px-4 py-3 font-mono">{c.dateFiled}</td>
                      <td className="px-4 py-3 font-semibold">{c.status}</td>
                      {(canUpdate || canDelete) && (
                        <td className="px-4 py-3 text-right">
                          <div className="flex items-center justify-end gap-2.5">
                            {canUpdate && (
                              <button
                                type="button"
                                onClick={() => openEditComplaintModal(c)}
                                className="inline-flex items-center gap-1 text-blue-800 hover:underline dark:text-blue-400"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                                Edit
                              </button>
                            )}
                            {canDelete && (
                              <button
                                type="button"
                                onClick={() => void handleDeleteComplaint(c)}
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

      {/* Modal Add / Edit Complaint */}
      {showComplaintModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <form
            onSubmit={handleSaveComplaint}
            className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-lg border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <MessageSquareWarning className="h-4 w-4 text-blue-800 dark:text-blue-400" />
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                  {editingComplaint
                    ? `Edit Complaint (${editingComplaint.referenceNumber})`
                    : 'File New Consumer Complaint'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowComplaintModal(false)}
                className="rounded p-1 text-slate-400 hover:text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Consumer Account
                </label>
                <select
                  required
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
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Category
                </label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as ComplaintCategory)}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                >
                  {CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Assigned Personnel
                </label>
                <input
                  type="text"
                  value={assignedPersonnelName}
                  onChange={(e) => setAssignedPersonnelName(e.target.value)}
                  placeholder="e.g., Field Technician / Meter Reader"
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Complaint Description
                </label>
                <textarea
                  required
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Describe the billing, meter, or water service concern..."
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>

              {editingComplaint && (
                <>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Status
                    </label>
                    <select
                      value={status}
                      onChange={(e) => setStatus(e.target.value as ComplaintStatus)}
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                    >
                      <option value="Pending">Pending</option>
                      <option value="Under Review">Under Review</option>
                      <option value="In Progress">In Progress</option>
                      <option value="Resolved">Resolved</option>
                      <option value="Rejected">Rejected</option>
                      <option value="Closed">Closed</option>
                    </select>
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Action Taken / Resolution Details
                    </label>
                    <textarea
                      rows={3}
                      value={resolutionText}
                      onChange={(e) => setResolutionText(e.target.value)}
                      placeholder="Record inspection findings or resolution summary..."
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                    />
                  </div>
                </>
              )}
            </div>

            <div className="mt-6 flex justify-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setShowComplaintModal(false)}
                className="rounded-md border border-slate-300 px-3.5 py-1.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-md bg-blue-900 px-4 py-1.5 text-xs font-medium text-white hover:bg-blue-950 disabled:opacity-50"
              >
                {saving
                  ? 'Saving...'
                  : editingComplaint
                  ? 'Save Changes'
                  : 'Submit Complaint'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
