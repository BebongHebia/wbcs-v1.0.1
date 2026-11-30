import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Package, Pencil, Plus, RotateCcw, Search, Sparkles, Trash2, X } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { confirmAction, showErrorAlert, showSuccessToast } from '../lib/swal.ts';
import { formatPeso, hasActionPermission } from '../shared/permissions.ts';
import type { InventoryItem, UserRecord } from '../shared/types.ts';

interface InventoryViewProps {
  user: UserRecord;
  refreshTrigger: number;
}

const INVENTORY_CATEGORIES = [
  'Service',
  'Pipe & Hose',
  'Fittings & Valves',
  'Meter & Accessories',
  'Tools & Hardware',
  'Other',
];

const PRICING_UNITS = ['service', 'meter', 'piece', 'set', 'roll', 'unit'];

export const InventoryView: React.FC<InventoryViewProps> = ({ user, refreshTrigger }) => {
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [categories, setCategories] = useState<string[]>(INVENTORY_CATEGORIES);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Modal Add / Edit
  const [showModal, setShowModal] = useState(false);
  const [editingItem, setEditingItem] = useState<InventoryItem | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    itemCode: '',
    name: '',
    category: 'Pipe & Hose',
    unit: 'meter',
    unitPricePesos: '',
    stockQty: '100',
    isActive: true,
    description: '',
  });

  const canCreate = hasActionPermission(user, 'inventory', 'create');
  const canUpdate = hasActionPermission(user, 'inventory', 'update');
  const canDelete = hasActionPermission(user, 'inventory', 'delete');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ items: InventoryItem[]; categories: string[] }>('/api/inventory');
      setItems(res.items);
      if (res.categories?.length) setCategories(res.categories);
      setSelectedIds((prev) => prev.filter((id) => res.items.some((item) => item.id === id)));
    } catch (err) {
      await showErrorAlert(
        'Load Error',
        err instanceof Error ? err.message : 'Unable to load inventory and pricing items.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshTrigger]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (categoryFilter && item.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.itemCode.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q)
      );
    });
  }, [items, search, categoryFilter]);

  const openAddModal = () => {
    setEditingItem(null);
    setForm({
      itemCode: '',
      name: '',
      category: 'Pipe & Hose',
      unit: 'meter',
      unitPricePesos: '',
      stockQty: '100',
      isActive: true,
      description: '',
    });
    setShowModal(true);
  };

  const openEditModal = (item: InventoryItem) => {
    setEditingItem(item);
    setForm({
      itemCode: item.itemCode,
      name: item.name,
      category: item.category,
      unit: item.unit,
      unitPricePesos: (item.unitPriceCents / 100).toFixed(2),
      stockQty: String(item.stockQty),
      isActive: item.isActive,
      description: item.description,
    });
    setShowModal(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        itemCode: form.itemCode.trim() || undefined,
        name: form.name.trim(),
        category: form.category,
        unit: form.unit,
        unitPricePesos: Number(form.unitPricePesos),
        stockQty: Number(form.stockQty || 0),
        isActive: form.isActive,
        description: form.description.trim(),
      };

      if (editingItem) {
        await apiRequest(`/api/inventory/${editingItem.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        setShowModal(false);
        await load();
        await showSuccessToast('Item Updated', `${payload.name} pricing and stock updated.`);
      } else {
        await apiRequest('/api/inventory', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setShowModal(false);
        await load();
        await showSuccessToast('Item Added', `${payload.name} added to Inventory & Pricing.`);
      }
    } catch (err) {
      await showErrorAlert(
        'Save Failed',
        err instanceof Error ? err.message : 'Unable to save inventory item.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSeedDefaults = async () => {
    const ok = await confirmAction({
      title: 'Load Standard Waterworks Items?',
      text: 'This adds common installation services and plumbing materials (Installation Fee ₱3,500, HDPE Hose ₱20/meter, Elbow ₱35, Gate Valve ₱280, etc.) if not yet present.',
      confirmButtonText: 'Load Standard Items',
    });
    if (!ok) return;

    try {
      const res = await apiRequest<{ addedCount: number }>('/api/inventory/seed-defaults', {
        method: 'POST',
      });
      await load();
      await showSuccessToast(
        'Catalog Updated',
        res.addedCount > 0
          ? `Added ${res.addedCount} standard waterworks item(s).`
          : 'All standard waterworks items already exist.'
      );
    } catch (err) {
      await showErrorAlert(
        'Preset Load Failed',
        err instanceof Error ? err.message : 'Unable to load standard items.'
      );
    }
  };

  const handleDelete = async (item: InventoryItem) => {
    const ok = await confirmAction({
      title: `Delete ${item.name}?`,
      text: `Remove ${item.itemCode} (${formatPeso(item.unitPriceCents)} / ${item.unit}) from Inventory & Pricing?`,
      confirmButtonText: 'Delete Item',
      destructive: true,
    });
    if (!ok) return;

    try {
      await apiRequest(`/api/inventory/${item.id}`, { method: 'DELETE' });
      await load();
      await showSuccessToast('Item Deleted', `${item.name} has been removed.`);
    } catch (err) {
      await showErrorAlert(
        'Delete Failed',
        err instanceof Error ? err.message : 'Unable to delete item.'
      );
    }
  };

  const handleBulkDelete = async (deleteAll: boolean) => {
    const count = deleteAll ? items.length : selectedIds.length;
    if (count === 0) return;

    const ok = await confirmAction({
      title: deleteAll ? `Delete ALL ${count} Inventory Items?` : `Delete ${count} Selected Item(s)?`,
      text: deleteAll
        ? 'This will remove all items from the Inventory & Pricing catalog.'
        : `This will permanently delete the ${count} checked item(s).`,
      confirmButtonText: deleteAll ? 'Delete All' : `Delete (${count})`,
      destructive: true,
    });
    if (!ok) return;

    try {
      const res = await apiRequest<{ deletedCount: number }>('/api/inventory/bulk-delete', {
        method: 'POST',
        body: JSON.stringify(deleteAll ? { deleteAll: true } : { ids: selectedIds }),
      });
      setSelectedIds([]);
      await load();
      await showSuccessToast('Bulk Delete Complete', `Removed ${res.deletedCount} item(s).`);
    } catch (err) {
      await showErrorAlert(
        'Bulk Delete Failed',
        err instanceof Error ? err.message : 'Unable to complete bulk deletion.'
      );
    }
  };

  const allChecked =
    filteredItems.length > 0 && filteredItems.every((item) => selectedIds.includes(item.id));

  const toggleSelectAll = () => {
    if (allChecked) {
      setSelectedIds((prev) => prev.filter((id) => !filteredItems.some((item) => item.id === id)));
    } else {
      const merged = new Set([...selectedIds, ...filteredItems.map((item) => item.id)]);
      setSelectedIds(Array.from(merged));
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
            Inventory &amp; Materials Pricing
          </h2>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Manage installation service fees, pipes, hoses (per meter), elbows, valves, and unit pricing for Service Ops
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canDelete && items.length > 0 && (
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
            <>
              <button
                type="button"
                onClick={() => void handleSeedDefaults()}
                className="flex items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                <Sparkles className="h-3.5 w-3.5 text-blue-700 dark:text-blue-400" />
                Load Standard Items
              </button>
              <button
                type="button"
                onClick={openAddModal}
                className="flex items-center gap-2 whitespace-nowrap rounded-md bg-blue-900 px-4 py-2 text-xs font-medium text-white hover:bg-blue-950"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Item
              </button>
            </>
          )}
        </div>
      </div>

      {/* Filters */}
      <div className="grid gap-3 rounded-lg border border-slate-200 bg-white p-4 sm:grid-cols-12 dark:border-slate-800 dark:bg-slate-900">
        <div className="sm:col-span-6">
          <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
            Search Inventory
          </label>
          <div className="relative">
            <Search className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search item name, code, or description..."
              className="w-full rounded-md border border-slate-300 bg-white py-2 pr-3 pl-8 text-xs dark:border-slate-700 dark:bg-slate-950"
            />
          </div>
        </div>

        <div className="sm:col-span-4">
          <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
            Category
          </label>
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="">All Categories</option>
            {categories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-end sm:col-span-2">
          <button
            type="button"
            disabled={!search && !categoryFilter}
            onClick={() => {
              setSearch('');
              setCategoryFilter('');
            }}
            className="flex w-full items-center justify-center gap-1.5 rounded-md border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-300"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset
          </button>
        </div>
      </div>

      {/* Inventory Table */}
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
                      aria-label="Select all inventory items"
                      className="rounded border-slate-300"
                    />
                  </th>
                )}
                <th className="px-4 py-3 font-semibold">Code</th>
                <th className="px-4 py-3 font-semibold">Item / Service Name</th>
                <th className="px-4 py-3 font-semibold">Category</th>
                <th className="px-4 py-3 text-right font-semibold">Unit Price</th>
                <th className="px-4 py-3 font-semibold">Unit</th>
                <th className="px-4 py-3 text-right font-semibold">Stock Qty</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                {(canUpdate || canDelete) && (
                  <th className="px-4 py-3 text-right font-semibold">Actions</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loading && items.length === 0 ? (
                <tr>
                  <td colSpan={canDelete ? 9 : 8} className="px-4 py-8 text-center text-slate-500">
                    Loading inventory catalog...
                  </td>
                </tr>
              ) : filteredItems.length === 0 ? (
                <tr>
                  <td colSpan={canDelete ? 9 : 8} className="px-4 py-10 text-center text-slate-500">
                    {items.length === 0
                      ? 'No inventory items yet. Click "Add Item" or "Load Standard Items" to set up installation fees and materials.'
                      : 'No inventory items match the selected filter.'}
                  </td>
                </tr>
              ) : (
                filteredItems.map((item) => {
                  const isChecked = selectedIds.includes(item.id);
                  return (
                    <tr
                      key={item.id}
                      className={isChecked ? '!bg-blue-50/60 dark:!bg-blue-950/30' : ''}
                    >
                      {canDelete && (
                        <td className="px-4 py-3">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleSelectOne(item.id)}
                            aria-label={`Select ${item.name}`}
                            className="rounded border-slate-300"
                          />
                        </td>
                      )}
                      <td className="px-4 py-3 font-mono font-semibold text-slate-700 dark:text-slate-300">
                        {item.itemCode}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {item.name}
                        </div>
                        {item.description && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {item.description}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">{item.category}</td>
                      <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                        {formatPeso(item.unitPriceCents)}
                      </td>
                      <td className="px-4 py-3 font-mono text-slate-600 dark:text-slate-300">
                        per {item.unit}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        {item.category === 'Service' || item.unit === 'service' ? '—' : item.stockQty}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`font-medium ${
                            item.isActive
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {item.isActive ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      {(canUpdate || canDelete) && (
                        <td className="px-4 py-3 text-right">
                          <div className="flex items-center justify-end gap-2.5">
                            {canUpdate && (
                              <button
                                type="button"
                                onClick={() => openEditModal(item)}
                                className="inline-flex items-center gap-1 text-blue-800 hover:underline dark:text-blue-400"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                                Edit
                              </button>
                            )}
                            {canDelete && (
                              <button
                                type="button"
                                onClick={() => void handleDelete(item)}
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

      {/* Add / Edit Item Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <form
            onSubmit={handleSave}
            className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-lg border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Package className="h-4 w-4 text-blue-800 dark:text-blue-400" />
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                  {editingItem ? `Edit ${editingItem.name}` : 'Add Inventory & Pricing Item'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="rounded p-1 text-slate-400 hover:text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Item Code (Optional)
                </label>
                <input
                  type="text"
                  value={form.itemCode}
                  onChange={(e) => setForm({ ...form, itemCode: e.target.value })}
                  placeholder="Auto-generated if blank"
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Category
                </label>
                <select
                  value={form.category}
                  onChange={(e) => {
                    const nextCat = e.target.value;
                    setForm({
                      ...form,
                      category: nextCat,
                      unit: nextCat === 'Service' ? 'service' : form.unit === 'service' ? 'piece' : form.unit,
                    });
                  }}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                >
                  {INVENTORY_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Item / Service Name
                </label>
                <input
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="e.g., Installation Fee, HDPE Hose 1/2&quot;, GI Elbow 1/2&quot;"
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Unit Price (₱)
                </label>
                <input
                  type="number"
                  required
                  min={0}
                  step="0.01"
                  value={form.unitPricePesos}
                  onChange={(e) => setForm({ ...form, unitPricePesos: e.target.value })}
                  placeholder="e.g., 20.00 or 3500.00"
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Pricing Unit
                </label>
                <select
                  value={form.unit}
                  onChange={(e) => setForm({ ...form, unit: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                >
                  {PRICING_UNITS.map((u) => (
                    <option key={u} value={u}>
                      per {u}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Available Stock Qty
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={form.stockQty}
                  onChange={(e) => setForm({ ...form, stockQty: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>

              <div className="flex items-end pb-2">
                <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={form.isActive}
                    onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
                    className="rounded border-slate-300"
                  />
                  Active for selection in Service Ops
                </label>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Description / Notes
                </label>
                <textarea
                  rows={2}
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder="Optional specifications (pipe size, material grade, scope)..."
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
            </div>

            <div className="mt-6 flex justify-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="rounded-md border border-slate-300 px-3.5 py-1.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-md bg-blue-900 px-4 py-1.5 text-xs font-medium text-white hover:bg-blue-950 disabled:opacity-50"
              >
                {saving ? 'Saving...' : editingItem ? 'Save Changes' : 'Add Item'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
