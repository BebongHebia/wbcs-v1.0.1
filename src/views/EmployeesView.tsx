import React, { useCallback, useEffect, useState } from 'react';
import { Briefcase, Pencil, Plus, Search, Trash2, Upload, UserPlus, X } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { confirmAction, showErrorAlert, showSuccessToast } from '../lib/swal.ts';
import { hasActionPermission } from '../shared/permissions.ts';
import type { EmployeeRecord, EmployeeRoleConfig, UserRecord } from '../shared/types.ts';

interface EmployeesViewProps {
  user: UserRecord;
  refreshTrigger: number;
}

export const EmployeesView: React.FC<EmployeesViewProps> = ({ user, refreshTrigger }) => {
  const [tab, setTab] = useState<'employees' | 'roles'>('employees');
  const [employees, setEmployees] = useState<EmployeeRecord[]>([]);
  const [roles, setRoles] = useState<EmployeeRoleConfig[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  // Employee Modal
  const [showEmpModal, setShowEmpModal] = useState(false);
  const [editingEmp, setEditingEmp] = useState<EmployeeRecord | null>(null);
  const [empForm, setEmpForm] = useState({
    firstName: '',
    middleName: '',
    lastName: '',
    contactNumber: '',
    email: '',
    address: '',
    roleId: '',
    status: 'Active' as 'Active' | 'Inactive',
    hireDate: new Date().toISOString().slice(0, 10),
    profilePicture: '',
  });
  const [savingEmp, setSavingEmp] = useState(false);

  // Role Modal
  const [showRoleModal, setShowRoleModal] = useState(false);
  const [editingRole, setEditingRole] = useState<EmployeeRoleConfig | null>(null);
  const [roleForm, setRoleForm] = useState({ name: '', description: '' });
  const [savingRole, setSavingRole] = useState(false);

  const canCreate = hasActionPermission(user, 'employees', 'create');
  const canUpdate = hasActionPermission(user, 'employees', 'update');
  const canDelete = hasActionPermission(user, 'employees', 'delete');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiRequest<{ employees: EmployeeRecord[]; roles: EmployeeRoleConfig[] }>('/api/employees');
      setEmployees(data.employees);
      setRoles(data.roles);
    } catch (err) {
      await showErrorAlert('Load Error', err instanceof Error ? err.message : 'Unable to load employees.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshTrigger]);

  const openNewEmployee = () => {
    setEditingEmp(null);
    setEmpForm({
      firstName: '',
      middleName: '',
      lastName: '',
      contactNumber: '',
      email: '',
      address: '',
      roleId: roles[0]?.id || '',
      status: 'Active',
      hireDate: new Date().toISOString().slice(0, 10),
      profilePicture: '',
    });
    setShowEmpModal(true);
  };

  const openEditEmployee = (emp: EmployeeRecord) => {
    setEditingEmp(emp);
    setEmpForm({
      firstName: emp.firstName,
      middleName: emp.middleName || '',
      lastName: emp.lastName,
      contactNumber: emp.contactNumber,
      email: emp.email,
      address: emp.address,
      roleId: emp.roleId,
      status: emp.status,
      hireDate: emp.hireDate,
      profilePicture: emp.profilePicture || '',
    });
    setShowEmpModal(true);
  };

  const handlePictureUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/jpg', 'image/webp'].includes(file.type)) {
      void showErrorAlert('Invalid Image', 'Please select a PNG, JPG, or WEBP image file.');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      void showErrorAlert('Image Too Large', 'Profile picture must be 2MB or smaller.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setEmpForm((prev) => ({ ...prev, profilePicture: reader.result as string }));
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSaveEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingEmp(true);
    try {
      if (editingEmp) {
        await apiRequest(`/api/employees/${editingEmp.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            ...empForm,
            clearProfilePicture: !empForm.profilePicture,
          }),
        });
        setShowEmpModal(false);
        await load();
        await showSuccessToast('Employee Updated', `${empForm.firstName} ${empForm.lastName} has been updated.`);
      } else {
        await apiRequest('/api/employees', {
          method: 'POST',
          body: JSON.stringify(empForm),
        });
        setShowEmpModal(false);
        await load();
        await showSuccessToast('Employee Added', `${empForm.firstName} ${empForm.lastName} has been added.`);
      }
    } catch (err) {
      await showErrorAlert('Save Failed', err instanceof Error ? err.message : 'Unable to save employee.');
    } finally {
      setSavingEmp(false);
    }
  };

  const handleDeleteEmployee = async (emp: EmployeeRecord) => {
    const ok = await confirmAction({
      title: 'Delete Employee Record?',
      text: `Remove ${emp.firstName} ${emp.lastName} (${emp.employeeCode}) from the employee directory? This does not affect user login accounts.`,
      confirmButtonText: 'Delete Employee',
      destructive: true,
    });
    if (!ok) return;
    try {
      await apiRequest(`/api/employees/${emp.id}`, { method: 'DELETE' });
      await load();
      await showSuccessToast('Employee Deleted', `${emp.firstName} ${emp.lastName} has been removed.`);
    } catch (err) {
      await showErrorAlert('Delete Failed', err instanceof Error ? err.message : 'Unable to delete employee.');
    }
  };

  const openNewRole = () => {
    setEditingRole(null);
    setRoleForm({ name: '', description: '' });
    setShowRoleModal(true);
  };

  const openEditRole = (role: EmployeeRoleConfig) => {
    setEditingRole(role);
    setRoleForm({ name: role.name, description: role.description });
    setShowRoleModal(true);
  };

  const handleSaveRole = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingRole(true);
    try {
      if (editingRole) {
        await apiRequest(`/api/employee-roles/${editingRole.id}`, {
          method: 'PATCH',
          body: JSON.stringify(roleForm),
        });
        setShowRoleModal(false);
        await load();
        await showSuccessToast('Role Updated', `Position "${roleForm.name}" updated.`);
      } else {
        await apiRequest('/api/employee-roles', {
          method: 'POST',
          body: JSON.stringify(roleForm),
        });
        setShowRoleModal(false);
        await load();
        await showSuccessToast('Role Created', `Position "${roleForm.name}" added.`);
      }
    } catch (err) {
      await showErrorAlert('Role Error', err instanceof Error ? err.message : 'Unable to save role.');
    } finally {
      setSavingRole(false);
    }
  };

  const handleDeleteRole = async (role: EmployeeRoleConfig) => {
    const ok = await confirmAction({
      title: 'Delete Employee Role?',
      text: `Remove "${role.name}" from available employee positions?`,
      confirmButtonText: 'Delete Role',
      destructive: true,
    });
    if (!ok) return;
    try {
      await apiRequest(`/api/employee-roles/${role.id}`, { method: 'DELETE' });
      await load();
      await showSuccessToast('Role Deleted', `"${role.name}" has been removed.`);
    } catch (err) {
      await showErrorAlert('Cannot Delete Role', err instanceof Error ? err.message : 'Unable to delete role.');
    }
  };

  const filteredEmployees = employees.filter((emp) => {
    if (roleFilter && emp.roleId !== roleFilter) return false;
    if (statusFilter && emp.status !== statusFilter) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      const hay = `${emp.employeeCode} ${emp.firstName} ${emp.middleName || ''} ${emp.lastName} ${emp.roleName} ${emp.contactNumber}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const getInitials = (first: string, last: string) =>
    `${first.charAt(0)}${last.charAt(0)}`.toUpperCase() || 'EM';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
            Employee Directory &amp; Role Maintenance
          </h2>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Manage utility staff records, profile photos, and operational roles for task assignments
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {tab === 'employees' && canCreate && (
            <button
              type="button"
              onClick={openNewEmployee}
              className="flex items-center gap-2 whitespace-nowrap rounded-md bg-blue-900 px-4 py-2 text-xs font-medium text-white hover:bg-blue-950"
            >
              <UserPlus className="h-3.5 w-3.5" />
              Add Employee
            </button>
          )}
          {tab === 'roles' && canCreate && (
            <button
              type="button"
              onClick={openNewRole}
              className="flex items-center gap-2 whitespace-nowrap rounded-md bg-blue-900 px-4 py-2 text-xs font-medium text-white hover:bg-blue-950"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Role / Position
            </button>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1 self-start rounded-lg bg-slate-200/70 p-1 w-fit dark:bg-slate-800">
        <button
          type="button"
          onClick={() => setTab('employees')}
          className={`whitespace-nowrap rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors ${
            tab === 'employees'
              ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
              : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
          }`}
        >
          Employees ({employees.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('roles')}
          className={`flex items-center gap-1.5 whitespace-nowrap rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors ${
            tab === 'roles'
              ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
              : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
          }`}
        >
          <Briefcase className="h-3.5 w-3.5" />
          Roles &amp; Positions ({roles.length})
        </button>
      </div>

      {tab === 'employees' ? (
        <>
          {/* Filter Bar */}
          <div className="grid gap-3 rounded-lg border border-slate-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="relative lg:col-span-2">
              <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search employee code, name, role, or phone..."
                className="w-full rounded-md border border-slate-300 bg-white py-2 pr-3 pl-9 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
            >
              <option value="">All Roles / Positions</option>
              {roles.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
            <div className="flex gap-2">
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="flex-1 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="">All Statuses</option>
                <option value="Active">Active</option>
                <option value="Inactive">Inactive</option>
              </select>
              {(search || roleFilter || statusFilter) && (
                <button
                  type="button"
                  onClick={() => {
                    setSearch('');
                    setRoleFilter('');
                    setStatusFilter('');
                  }}
                  className="rounded-md border border-slate-300 px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                >
                  Reset
                </button>
              )}
            </div>
          </div>

          {/* Employee Table */}
          <div className="overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                    <th className="px-4 py-3 font-semibold">Employee</th>
                    <th className="px-4 py-3 font-semibold">Code</th>
                    <th className="px-4 py-3 font-semibold">Role / Position</th>
                    <th className="px-4 py-3 font-semibold">Contact &amp; Address</th>
                    <th className="px-4 py-3 font-semibold">Hire Date</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    {(canUpdate || canDelete) && <th className="px-4 py-3 text-right font-semibold">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {loading ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                        Loading employee records...
                      </td>
                    </tr>
                  ) : filteredEmployees.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                        No employees match the current filters.
                      </td>
                    </tr>
                  ) : (
                    filteredEmployees.map((emp) => (
                      <tr key={emp.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-3">
                            {emp.profilePicture ? (
                              <img
                                src={emp.profilePicture}
                                alt={`${emp.firstName} ${emp.lastName}`}
                                className="h-9 w-9 shrink-0 rounded-md object-cover border border-slate-200 dark:border-slate-700"
                              />
                            ) : (
                              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-blue-900/10 font-display text-xs font-bold text-blue-900 dark:bg-blue-900/30 dark:text-blue-300">
                                {getInitials(emp.firstName, emp.lastName)}
                              </div>
                            )}
                            <div>
                              <div className="font-semibold text-slate-900 dark:text-slate-100">
                                {emp.firstName} {emp.middleName ? `${emp.middleName} ` : ''}
                                {emp.lastName}
                              </div>
                              <div className="text-[11px] text-slate-500">{emp.email || 'No email provided'}</div>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3 font-mono font-medium text-slate-700 dark:text-slate-300">
                          {emp.employeeCode}
                        </td>
                        <td className="px-4 py-3 font-medium text-slate-800 dark:text-slate-200">
                          {emp.roleName}
                        </td>
                        <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                          <div className="font-mono">{emp.contactNumber || '—'}</div>
                          <div className="text-[11px] text-slate-500">{emp.address || '—'}</div>
                        </td>
                        <td className="px-4 py-3 font-mono text-slate-600 dark:text-slate-400">
                          {emp.hireDate}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`font-medium ${
                              emp.status === 'Active'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {emp.status}
                          </span>
                        </td>
                        {(canUpdate || canDelete) && (
                          <td className="px-4 py-3 text-right">
                            <div className="flex items-center justify-end gap-3">
                              {canUpdate && (
                                <button
                                  type="button"
                                  onClick={() => openEditEmployee(emp)}
                                  className="inline-flex items-center gap-1 text-blue-800 hover:underline dark:text-blue-400"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                  Edit
                                </button>
                              )}
                              {canDelete && (
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteEmployee(emp)}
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
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : (
        /* Role Maintenance Tab */
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                  <th className="px-4 py-3 font-semibold">Role / Position Name</th>
                  <th className="px-4 py-3 font-semibold">Description</th>
                  <th className="px-4 py-3 text-right font-semibold">Assigned Staff</th>
                  {(canUpdate || canDelete) && <th className="px-4 py-3 text-right font-semibold">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {roles.map((r) => {
                  const count = employees.filter((e) => e.roleId === r.id).length;
                  return (
                    <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-3 font-semibold text-slate-900 dark:text-slate-100">{r.name}</td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-400">{r.description || '—'}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {count}
                      </td>
                      {(canUpdate || canDelete) && (
                        <td className="px-4 py-3 text-right">
                          <div className="flex items-center justify-end gap-3">
                            {canUpdate && (
                              <button
                                type="button"
                                onClick={() => openEditRole(r)}
                                className="inline-flex items-center gap-1 text-blue-800 hover:underline dark:text-blue-400"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                                Edit
                              </button>
                            )}
                            {canDelete && (
                              <button
                                type="button"
                                onClick={() => void handleDeleteRole(r)}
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
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Employee Add / Edit Modal */}
      {showEmpModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <form
            onSubmit={handleSaveEmployee}
            className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-lg border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-800">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                {editingEmp ? `Edit Employee ${editingEmp.employeeCode}` : 'Add New Employee'}
              </h3>
              <button
                type="button"
                onClick={() => setShowEmpModal(false)}
                className="rounded p-1 text-slate-400 hover:text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Profile Picture Upload */}
            <div className="mt-4 flex flex-wrap items-center gap-4 rounded-lg border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950">
              {empForm.profilePicture ? (
                <img
                  src={empForm.profilePicture}
                  alt="Employee preview"
                  className="h-16 w-16 rounded-md object-cover border border-slate-300 dark:border-slate-700"
                />
              ) : (
                <div className="flex h-16 w-16 items-center justify-center rounded-md bg-blue-900/10 font-display text-lg font-bold text-blue-900 dark:bg-blue-900/30 dark:text-blue-300">
                  {getInitials(empForm.firstName, empForm.lastName)}
                </div>
              )}
              <div className="flex-1 min-w-[200px]">
                <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">Profile Picture</div>
                <p className="mt-0.5 text-[11px] text-slate-500">PNG, JPG, or WEBP up to 2MB</p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
                    <Upload className="h-3.5 w-3.5" />
                    {empForm.profilePicture ? 'Change Photo' : 'Upload Photo'}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={handlePictureUpload}
                      className="hidden"
                    />
                  </label>
                  {empForm.profilePicture && (
                    <button
                      type="button"
                      onClick={() => setEmpForm((prev) => ({ ...prev, profilePicture: '' }))}
                      className="rounded-md border border-red-200 px-2.5 py-1.5 text-xs text-red-700 hover:bg-red-50 dark:border-red-900 dark:text-red-300"
                    >
                      Remove Photo
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="mt-4 grid gap-4 sm:grid-cols-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">First Name</label>
                <input
                  type="text"
                  required
                  value={empForm.firstName}
                  onChange={(e) => setEmpForm({ ...empForm, firstName: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Middle Name</label>
                <input
                  type="text"
                  value={empForm.middleName}
                  onChange={(e) => setEmpForm({ ...empForm, middleName: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Last Name</label>
                <input
                  type="text"
                  required
                  value={empForm.lastName}
                  onChange={(e) => setEmpForm({ ...empForm, lastName: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Role / Position</label>
                <select
                  required
                  value={empForm.roleId}
                  onChange={(e) => setEmpForm({ ...empForm, roleId: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="">Select role...</option>
                  {roles.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Employment Status</label>
                <select
                  value={empForm.status}
                  onChange={(e) => setEmpForm({ ...empForm, status: e.target.value as 'Active' | 'Inactive' })}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="Active">Active</option>
                  <option value="Inactive">Inactive</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Hire Date</label>
                <input
                  type="date"
                  value={empForm.hireDate}
                  onChange={(e) => setEmpForm({ ...empForm, hireDate: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Contact Number</label>
                <input
                  type="text"
                  value={empForm.contactNumber}
                  onChange={(e) => setEmpForm({ ...empForm, contactNumber: e.target.value })}
                  placeholder="0917-000-0000"
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Email Address</label>
                <input
                  type="email"
                  value={empForm.email}
                  onChange={(e) => setEmpForm({ ...empForm, email: e.target.value })}
                  placeholder="employee@aqualedger.local"
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>

              <div className="sm:col-span-3">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Home Address</label>
                <input
                  type="text"
                  value={empForm.address}
                  onChange={(e) => setEmpForm({ ...empForm, address: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
            </div>

            <div className="mt-6 flex justify-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setShowEmpModal(false)}
                className="rounded-md border border-slate-300 px-3.5 py-1.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingEmp}
                className="rounded-md bg-blue-900 px-4 py-1.5 text-xs font-medium text-white hover:bg-blue-950 disabled:opacity-50"
              >
                {savingEmp ? 'Saving...' : editingEmp ? 'Save Employee' : 'Add Employee'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Role Add / Edit Modal */}
      {showRoleModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <form
            onSubmit={handleSaveRole}
            className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-800">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                {editingRole ? 'Edit Employee Role' : 'Add Employee Role'}
              </h3>
              <button
                type="button"
                onClick={() => setShowRoleModal(false)}
                className="rounded p-1 text-slate-400 hover:text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Role / Position Title</label>
                <input
                  type="text"
                  required
                  value={roleForm.name}
                  onChange={(e) => setRoleForm({ ...roleForm, name: e.target.value })}
                  placeholder="e.g., Plumber, Inspector, Field Supervisor"
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Role Description</label>
                <textarea
                  rows={3}
                  value={roleForm.description}
                  onChange={(e) => setRoleForm({ ...roleForm, description: e.target.value })}
                  placeholder="Brief summary of responsibilities..."
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
            </div>
            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowRoleModal(false)}
                className="rounded-md border border-slate-300 px-3.5 py-1.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingRole}
                className="rounded-md bg-blue-900 px-4 py-1.5 text-xs font-medium text-white hover:bg-blue-950 disabled:opacity-50"
              >
                {savingRole ? 'Saving...' : editingRole ? 'Save Role' : 'Create Role'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
