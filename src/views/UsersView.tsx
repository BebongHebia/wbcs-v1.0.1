import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Shield, X } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { ALL_ROLES, ROLE_ACCESS_MATRIX } from '../shared/permissions.ts';
import type { ModuleId, UserRecord, UserRole } from '../shared/types.ts';

const MATRIX_MODULES: Array<{ id: ModuleId; label: string }> = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'tasks', label: 'Task Tracker' },
  { id: 'users', label: 'Users' },
  { id: 'consumers', label: 'Consumers' },
  { id: 'readings', label: 'Meter Reading' },
  { id: 'bills', label: 'Water Bills' },
  { id: 'payments', label: 'Payments' },
  { id: 'installations', label: 'Installations' },
  { id: 'ledger', label: 'Ledger' },
  { id: 'reports', label: 'Reports' },
  { id: 'accounting', label: 'Accounting' },
  { id: 'complaints', label: 'Complaints' },
  { id: 'settings', label: 'Settings' },
  { id: 'audit-logs', label: 'Audit Logs' },
];

export const UsersView: React.FC<{ user: UserRecord; refreshTrigger: number }> = ({
  user,
  refreshTrigger,
}) => {
  const [users, setUsers] = useState<UserRecord[]>([]);
  const [showCreate, setShowCreate] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [form, setForm] = useState({
    username: '',
    fullName: '',
    email: '',
    role: 'Teller' as UserRole,
    password: '',
    assignedZones: 'All Zones',
  });

  const isAdmin = user.role === 'Admin';

  const load = useCallback(async () => {
    try {
      const res = await apiRequest<{ users: UserRecord[] }>('/api/users');
      setUsers(res.users);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load users.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshTrigger]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiRequest('/api/users', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          assignedZones: form.assignedZones
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
        }),
      });
      setShowCreate(false);
      setForm({ username: '', fullName: '', email: '', role: 'Teller', password: '', assignedZones: 'All Zones' });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create user.');
    }
  };

  const toggleActive = async (target: UserRecord) => {
    setError(null);
    try {
      await apiRequest(`/api/users/${target.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !target.isActive }),
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update user.');
    }
  };

  const changeRole = async (target: UserRecord, role: UserRole) => {
    setError(null);
    try {
      await apiRequest(`/api/users/${target.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ role }),
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to change role.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
            Users &amp; Role-Based Access Matrix
          </h2>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Default Admin account is protected · Managers may manage existing non-Admin users without creating new accounts
          </p>
        </div>

        {isAdmin && (
          <button
            type="button"
            onClick={() => setShowCreate((v) => !v)}
            className="flex items-center gap-2 whitespace-nowrap rounded-md bg-blue-900 px-4 py-2 text-xs font-medium text-white hover:bg-blue-950"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Staff User
          </button>
        )}
      </div>

      {error && (
        <div className="rounded-md border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/30 dark:text-red-200">
          {error}
        </div>
      )}

      {showCreate && isAdmin && (
        <form
          onSubmit={handleCreate}
          className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="mb-4 flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold">Create New User Account</h3>
            <button type="button" onClick={() => setShowCreate(false)}>
              <X className="h-4 w-4 text-slate-400" />
            </button>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label className="block text-xs font-medium">Username</label>
              <input
                type="text"
                required
                value={form.username}
                onChange={(e) => setForm({ ...form, username: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium">Full Name</label>
              <input
                type="text"
                required
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium">Email</label>
              <input
                type="email"
                required
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium">Role</label>
              <select
                value={form.role}
                onChange={(e) => setForm({ ...form, role: e.target.value as UserRole })}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                {ALL_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium">Password (min 6 chars)</label>
              <input
                type="password"
                required
                minLength={6}
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium">Assigned Zones (comma-separated)</label>
              <input
                type="text"
                value={form.assignedZones}
                onChange={(e) => setForm({ ...form, assignedZones: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" onClick={() => setShowCreate(false)} className="rounded border px-3 py-1.5 text-xs">
              Cancel
            </button>
            <button type="submit" className="rounded bg-blue-900 px-4 py-1.5 text-xs font-medium text-white">
              Create Account
            </button>
          </div>
        </form>
      )}

      {/* User Directory */}
      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                <th className="px-4 py-3 font-semibold">Staff Member</th>
                <th className="px-4 py-3 font-semibold">Username</th>
                <th className="px-4 py-3 font-semibold">Role</th>
                <th className="px-4 py-3 font-semibold">Assigned Zones</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 text-right font-semibold">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {users.map((u) => (
                <tr key={u.id}>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-1.5 font-medium text-slate-900 dark:text-slate-100">
                      {u.isProtectedAdmin && <Shield className="h-3.5 w-3.5 text-blue-800 dark:text-blue-400" />}
                      {u.fullName}
                    </div>
                    <div className="text-[11px] text-slate-500">{u.email}</div>
                  </td>
                  <td className="px-4 py-3 font-mono">{u.username}</td>
                  <td className="px-4 py-3">
                    {u.isProtectedAdmin ? (
                      <span className="font-semibold text-blue-800 dark:text-blue-400">Admin (Protected)</span>
                    ) : (
                      <select
                        value={u.role}
                        onChange={(e) => void changeRole(u, e.target.value as UserRole)}
                        className="rounded border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950"
                      >
                        {ALL_ROLES.filter((r) => isAdmin || r !== 'Admin').map((r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ))}
                      </select>
                    )}
                  </td>
                  <td className="px-4 py-3 text-slate-600 dark:text-slate-400">{u.assignedZones.join(', ')}</td>
                  <td className="px-4 py-3">
                    <span className={u.isActive ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'}>
                      {u.isActive ? 'Active' : 'Suspended'}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    {!u.isProtectedAdmin && (
                      <button
                        type="button"
                        onClick={() => void toggleActive(u)}
                        className="text-blue-800 hover:underline dark:text-blue-400"
                      >
                        {u.isActive ? 'Suspend' : 'Activate'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Section 18 Access Matrix Reference */}
      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <h3 className="font-display text-sm font-semibold">Enforced Server-Side Access Matrix (Section 18)</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                <th className="px-4 py-2.5 font-semibold">Module</th>
                {ALL_ROLES.map((r) => (
                  <th key={r} className="px-3 py-2.5 font-semibold">
                    {r}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {MATRIX_MODULES.map((mod) => (
                <tr key={mod.id}>
                  <td className="px-4 py-2 font-medium">{mod.label}</td>
                  {ALL_ROLES.map((role) => {
                    const lvl = ROLE_ACCESS_MATRIX[role][mod.id];
                    return (
                      <td
                        key={role}
                        className={`px-3 py-2 ${
                          lvl === 'Full'
                            ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                            : lvl === 'No'
                            ? 'text-slate-400'
                            : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {lvl}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
