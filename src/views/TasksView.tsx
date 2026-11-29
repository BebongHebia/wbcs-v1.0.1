import React, { useCallback, useEffect, useState } from 'react';
import { ArrowUpRight, MessageSquare, Pencil, Plus, Send, Trash2, UserCheck, X } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { confirmAction, showErrorAlert, showSuccessToast } from '../lib/swal.ts';
import { ALL_ROLES, hasActionPermission } from '../shared/permissions.ts';
import type {
  EmployeeRecord,
  ModuleId,
  OperationalTask,
  TaskPriority,
  TaskStatus,
  UserRecord,
  UserRole,
} from '../shared/types.ts';

interface TasksViewProps {
  user: UserRecord;
  onNavigate: (mod: ModuleId) => void;
  refreshTrigger: number;
}

const STATUSES: TaskStatus[] = ['Pending', 'In Progress', 'Needs Approval', 'Completed'];

export const TasksView: React.FC<TasksViewProps> = ({ user, onNavigate, refreshTrigger }) => {
  const [tasks, setTasks] = useState<OperationalTask[]>([]);
  const [employees, setEmployees] = useState<EmployeeRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [roleFilter, setRoleFilter] = useState<string>('ALL');
  const [selectedTask, setSelectedTask] = useState<OperationalTask | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [commentText, setCommentText] = useState('');
  const [postingComment, setPostingComment] = useState(false);

  // Add / Edit Task Modal
  const [showTaskModal, setShowTaskModal] = useState(false);
  const [editingTask, setEditingTask] = useState<OperationalTask | null>(null);
  const [taskForm, setTaskForm] = useState({
    title: '',
    description: '',
    assignedRole: 'Manager' as UserRole,
    assignedEmployeeId: '',
    priority: 'Normal' as TaskPriority,
    status: 'Pending' as TaskStatus,
    dueDate: new Date().toISOString().slice(0, 10),
  });
  const [savingTask, setSavingTask] = useState(false);

  const canCreate = hasActionPermission(user, 'tasks', 'create');
  const canUpdate = hasActionPermission(user, 'tasks', 'update');
  const canDelete = hasActionPermission(user, 'tasks', 'delete');

  const loadTasks = useCallback(async () => {
    setLoading(true);
    try {
      const [taskData, empData] = await Promise.all([
        apiRequest<{ tasks: OperationalTask[] }>('/api/tasks'),
        apiRequest<{ employees: EmployeeRecord[] }>('/api/employees'),
      ]);
      setTasks(taskData.tasks);
      setEmployees(empData.employees);
      setSelectedIds((prev) => prev.filter((id) => taskData.tasks.some((t) => t.id === id)));
      setSelectedTask((prev) => {
        if (!prev) return taskData.tasks[0] || null;
        return taskData.tasks.find((t) => t.id === prev.id) || taskData.tasks[0] || null;
      });
    } catch (err) {
      await showErrorAlert('Load Error', err instanceof Error ? err.message : 'Failed to load tasks.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadTasks();
  }, [loadTasks, refreshTrigger]);

  const openCreateModal = () => {
    setEditingTask(null);
    setTaskForm({
      title: '',
      description: '',
      assignedRole: 'Manager',
      assignedEmployeeId: '',
      priority: 'Normal',
      status: 'Pending',
      dueDate: new Date().toISOString().slice(0, 10),
    });
    setShowTaskModal(true);
  };

  const openEditModal = (task: OperationalTask) => {
    setEditingTask(task);
    setTaskForm({
      title: task.title,
      description: task.description,
      assignedRole: task.assignedRole,
      assignedEmployeeId: task.assignedEmployeeId || '',
      priority: task.priority,
      status: task.status,
      dueDate: task.dueDate,
    });
    setShowTaskModal(true);
  };

  const handleSaveTask = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingTask(true);
    try {
      if (editingTask) {
        await apiRequest(`/api/tasks/${editingTask.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            title: taskForm.title,
            description: taskForm.description,
            assignedRole: taskForm.assignedRole,
            assignedEmployeeId: taskForm.assignedEmployeeId || null,
            priority: taskForm.priority,
            status: taskForm.status,
            dueDate: taskForm.dueDate,
          }),
        });
        setShowTaskModal(false);
        await loadTasks();
        await showSuccessToast('Task Updated', `${editingTask.taskCode} has been updated.`);
      } else {
        await apiRequest('/api/tasks', {
          method: 'POST',
          body: JSON.stringify({
            title: taskForm.title,
            description: taskForm.description,
            assignedRole: taskForm.assignedRole,
            assignedEmployeeId: taskForm.assignedEmployeeId || undefined,
            priority: taskForm.priority,
            dueDate: taskForm.dueDate,
          }),
        });
        setShowTaskModal(false);
        await loadTasks();
        await showSuccessToast('Task Created', 'New operational task has been added.');
      }
    } catch (err) {
      await showErrorAlert('Save Failed', err instanceof Error ? err.message : 'Failed to save task.');
    } finally {
      setSavingTask(false);
    }
  };

  const handleDeleteTask = async (task: OperationalTask) => {
    const ok = await confirmAction({
      title: 'Delete Task?',
      text: `Delete ${task.taskCode} ("${task.title}")? This only removes the task and will not affect consumer or billing records.`,
      confirmButtonText: 'Delete Task',
      destructive: true,
    });
    if (!ok) return;
    try {
      await apiRequest(`/api/tasks/${task.id}`, { method: 'DELETE' });
      await loadTasks();
      await showSuccessToast('Task Deleted', `${task.taskCode} has been deleted.`);
    } catch (err) {
      await showErrorAlert('Delete Failed', err instanceof Error ? err.message : 'Could not delete task.');
    }
  };

  const handleBulkDeleteSelected = async () => {
    if (selectedIds.length === 0) return;
    const ok = await confirmAction({
      title: `Delete ${selectedIds.length} Selected Task(s)?`,
      text: 'Selected tasks will be permanently removed without affecting unrelated consumer, billing, or payment records.',
      confirmButtonText: `Delete ${selectedIds.length} Task(s)`,
      destructive: true,
    });
    if (!ok) return;
    try {
      const res = await apiRequest<{ deletedCount: number }>('/api/tasks/bulk-delete', {
        method: 'POST',
        body: JSON.stringify({ ids: selectedIds }),
      });
      setSelectedIds([]);
      await loadTasks();
      await showSuccessToast('Tasks Deleted', `Removed ${res.deletedCount} selected task(s).`);
    } catch (err) {
      await showErrorAlert('Bulk Delete Failed', err instanceof Error ? err.message : 'Could not delete selected tasks.');
    }
  };

  const handleDeleteAllTasks = async () => {
    if (tasks.length === 0) return;
    const ok = await confirmAction({
      title: `Delete All ${tasks.length} Tasks?`,
      text: 'This will remove every task in the Task Tracker. Unrelated records (consumers, bills, payments, ledger) will remain untouched.',
      confirmButtonText: 'Delete All Tasks',
      destructive: true,
    });
    if (!ok) return;
    try {
      const res = await apiRequest<{ deletedCount: number }>('/api/tasks/bulk-delete', {
        method: 'POST',
        body: JSON.stringify({ deleteAll: true }),
      });
      setSelectedIds([]);
      await loadTasks();
      await showSuccessToast('All Tasks Cleared', `Deleted ${res.deletedCount} task(s).`);
    } catch (err) {
      await showErrorAlert('Delete All Failed', err instanceof Error ? err.message : 'Could not clear tasks.');
    }
  };

  const handleStatusChange = async (taskId: string, status: TaskStatus) => {
    try {
      await apiRequest(`/api/tasks/${taskId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      await loadTasks();
      await showSuccessToast('Status Updated', `Task moved to ${status}.`);
    } catch (err) {
      await showErrorAlert('Update Failed', err instanceof Error ? err.message : 'Could not update task status.');
    }
  };

  const handleRoleReassign = async (taskId: string, assignedRole: UserRole) => {
    try {
      await apiRequest(`/api/tasks/${taskId}`, {
        method: 'PATCH',
        body: JSON.stringify({ assignedRole }),
      });
      await loadTasks();
      await showSuccessToast('Role Reassigned', `Task assigned to ${assignedRole}.`);
    } catch (err) {
      await showErrorAlert('Update Failed', err instanceof Error ? err.message : 'Could not reassign role.');
    }
  };

  const handleEmployeeReassign = async (taskId: string, assignedEmployeeId: string) => {
    try {
      await apiRequest(`/api/tasks/${taskId}`, {
        method: 'PATCH',
        body: JSON.stringify({ assignedEmployeeId: assignedEmployeeId || null }),
      });
      await loadTasks();
      await showSuccessToast('Assignee Updated', 'Task employee assignment saved.');
    } catch (err) {
      await showErrorAlert('Update Failed', err instanceof Error ? err.message : 'Could not assign employee.');
    }
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTask || !commentText.trim()) return;
    setPostingComment(true);
    try {
      await apiRequest(`/api/tasks/${selectedTask.id}/comments`, {
        method: 'POST',
        body: JSON.stringify({ body: commentText }),
      });
      setCommentText('');
      await loadTasks();
    } catch (err) {
      await showErrorAlert('Comment Error', err instanceof Error ? err.message : 'Failed to post comment.');
    } finally {
      setPostingComment(false);
    }
  };

  const filteredTasks = tasks.filter((t) => {
    if (statusFilter !== 'ALL' && t.status !== statusFilter) return false;
    if (roleFilter !== 'ALL' && t.assignedRole !== roleFilter) return false;
    return true;
  });

  const activeEmployees = employees.filter((e) => e.status === 'Active');
  const allFilteredSelected =
    filteredTasks.length > 0 && filteredTasks.every((t) => selectedIds.includes(t.id));

  const toggleSelectAll = () => {
    if (allFilteredSelected) {
      const filteredSet = new Set(filteredTasks.map((t) => t.id));
      setSelectedIds((prev) => prev.filter((id) => !filteredSet.has(id)));
    } else {
      const next = new Set(selectedIds);
      for (const t of filteredTasks) next.add(t.id);
      setSelectedIds(Array.from(next));
    }
  };

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
            Real-Time Collaboration &amp; Automated Task Tracker
          </h2>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Assign employees from the Employee Directory · Track workflows, edit tasks, or run bulk cleanup safely
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canDelete && selectedIds.length > 0 && (
            <button
              type="button"
              onClick={() => void handleBulkDeleteSelected()}
              className="flex items-center gap-1.5 whitespace-nowrap rounded-md border border-red-300 bg-red-50 px-3.5 py-2 text-xs font-medium text-red-700 hover:bg-red-100 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete Selected ({selectedIds.length})
            </button>
          )}
          {canDelete && tasks.length > 0 && (
            <button
              type="button"
              onClick={() => void handleDeleteAllTasks()}
              className="flex items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-red-700 hover:bg-red-50 dark:border-slate-700 dark:bg-slate-900 dark:text-red-400"
            >
              Delete All Tasks
            </button>
          )}
          {canCreate && (
            <button
              type="button"
              onClick={openCreateModal}
              className="flex items-center gap-2 whitespace-nowrap rounded-md bg-blue-900 px-4 py-2 text-xs font-medium text-white hover:bg-blue-950"
            >
              <Plus className="h-3.5 w-3.5" />
              New Operational Task
            </button>
          )}
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-200/70 p-1 dark:bg-slate-800">
          {['ALL', ...STATUSES].map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                statusFilter === st
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              {st === 'ALL' ? `All (${tasks.length})` : st}
            </button>
          ))}
        </div>

        <select
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value)}
          className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
        >
          <option value="ALL">All Assigned Roles</option>
          {ALL_ROLES.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>
      </div>

      {/* Split Board: Task List + Real-time Collaborative Discussion */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="rounded-lg border border-slate-200 bg-white lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
          {filteredTasks.length > 0 && (
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-5 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-950">
              <label className="flex cursor-pointer items-center gap-2 font-medium text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={allFilteredSelected}
                  onChange={toggleSelectAll}
                  className="rounded border-slate-300"
                />
                Select All ({filteredTasks.length})
              </label>
              {selectedIds.length > 0 && (
                <span className="font-mono font-semibold text-blue-900 dark:text-blue-400">
                  {selectedIds.length} selected
                </span>
              )}
            </div>
          )}

          {loading && tasks.length === 0 ? (
            <div className="p-6 text-sm text-slate-500">Loading automated tasks...</div>
          ) : filteredTasks.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              No operational tasks match the active filter.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredTasks.map((task) => {
                const isSelected = selectedTask?.id === task.id;
                const isChecked = selectedIds.includes(task.id);
                return (
                  <div
                    key={task.id}
                    className={`flex items-start gap-3 px-5 py-4 transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/50 ${
                      isSelected ? 'bg-blue-50/60 dark:bg-blue-950/30' : ''
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => toggleSelectOne(task.id)}
                      aria-label={`Select task ${task.taskCode}`}
                      className="mt-1 rounded border-slate-300"
                    />
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => setSelectedTask(task)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') setSelectedTask(task);
                      }}
                      className="min-w-0 flex-1 cursor-pointer text-left"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <div>
                          <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">
                            {task.taskCode}
                          </span>
                          <span aria-hidden="true"> · </span>
                          <span>{task.autoGenerated ? 'Auto-Triggered' : 'Manual'}</span>
                          <span aria-hidden="true"> · </span>
                          <span>{task.assignedRole}</span>
                        </div>
                        <span
                          className={`font-semibold ${
                            task.status === 'Completed'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : task.status === 'Needs Approval'
                              ? 'text-red-700 dark:text-red-400'
                              : task.status === 'In Progress'
                              ? 'text-blue-800 dark:text-blue-400'
                              : 'text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          {task.status}
                        </span>
                      </div>

                      <div className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {task.title}
                      </div>

                      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <span>{task.priority} Priority</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono">Due {task.dueDate}</span>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 font-medium text-slate-700 dark:text-slate-300">
                            <UserCheck className="h-3 w-3 text-blue-800 dark:text-blue-400" />
                            {task.assignedEmployeeName || 'Unassigned'}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1">
                            <MessageSquare className="h-3 w-3" />
                            {task.comments.length}
                          </span>
                        </div>

                        <div
                          className="flex items-center gap-3"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {canUpdate && (
                            <button
                              type="button"
                              onClick={() => openEditModal(task)}
                              className="inline-flex items-center gap-1 font-medium text-blue-800 hover:underline dark:text-blue-400"
                            >
                              <Pencil className="h-3 w-3" />
                              Edit
                            </button>
                          )}
                          {canDelete && (
                            <button
                              type="button"
                              onClick={() => void handleDeleteTask(task)}
                              className="inline-flex items-center gap-1 font-medium text-red-700 hover:underline dark:text-red-400"
                            >
                              <Trash2 className="h-3 w-3" />
                              Delete
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Collaborative Thread & Workflow Controls */}
        <div className="rounded-lg border border-slate-200 bg-white p-5 lg:col-span-5 dark:border-slate-800 dark:bg-slate-900">
          {!selectedTask ? (
            <div className="py-12 text-center text-sm text-slate-500">
              Select a task to view details and collaborate in real time.
            </div>
          ) : (
            <div className="flex h-full flex-col justify-between space-y-5">
              <div>
                <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                    {selectedTask.taskCode}
                  </span>
                  <div className="flex items-center gap-3">
                    {canUpdate && (
                      <button
                        type="button"
                        onClick={() => openEditModal(selectedTask)}
                        className="font-medium text-blue-800 hover:underline dark:text-blue-400"
                      >
                        Edit Task
                      </button>
                    )}
                    {selectedTask.linkedModule !== 'tasks' && (
                      <button
                        type="button"
                        onClick={() => onNavigate(selectedTask.linkedModule)}
                        className="flex items-center gap-1 font-medium text-blue-800 hover:underline dark:text-blue-400"
                      >
                        Open {selectedTask.linkedModule}
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <h3 className="mt-2 font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  {selectedTask.title}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                  {selectedTask.description || 'No description provided.'}
                </p>

                <div className="mt-4 grid grid-cols-1 gap-3 border-y border-slate-100 py-3 sm:grid-cols-3 dark:border-slate-800">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-500">Workflow Status</label>
                    <select
                      value={selectedTask.status}
                      onChange={(e) => void handleStatusChange(selectedTask.id, e.target.value as TaskStatus)}
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium dark:border-slate-700 dark:bg-slate-950"
                    >
                      {STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-500">Assigned Role</label>
                    <select
                      value={selectedTask.assignedRole}
                      onChange={(e) => void handleRoleReassign(selectedTask.id, e.target.value as UserRole)}
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium dark:border-slate-700 dark:bg-slate-950"
                    >
                      {ALL_ROLES.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-500">Assigned Employee</label>
                    <select
                      value={selectedTask.assignedEmployeeId || ''}
                      onChange={(e) => void handleEmployeeReassign(selectedTask.id, e.target.value)}
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium dark:border-slate-700 dark:bg-slate-950"
                    >
                      <option value="">Unassigned</option>
                      {employees.map((emp) => (
                        <option key={emp.id} value={emp.id}>
                          {emp.firstName} {emp.lastName} ({emp.roleName})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Real-time Comments */}
                <div className="mt-4">
                  <div className="mb-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Team Discussion ({selectedTask.comments.length})
                  </div>
                  <div className="max-h-60 space-y-2.5 overflow-y-auto">
                    {selectedTask.comments.length === 0 ? (
                      <p className="text-xs text-slate-500">No notes yet. Post a live update for other roles.</p>
                    ) : (
                      selectedTask.comments.map((c) => (
                        <div key={c.id} className="rounded-md border border-slate-100 bg-slate-50 p-2.5 dark:border-slate-800 dark:bg-slate-950">
                          <div className="flex items-center justify-between text-[11px] text-slate-500">
                            <span className="font-semibold text-slate-800 dark:text-slate-200">
                              {c.authorName} · {c.authorRole}
                            </span>
                            <span className="font-mono">
                              {new Date(c.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                            </span>
                          </div>
                          <p className="mt-1 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                            {c.body}
                          </p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>

              <form onSubmit={handleAddComment} className="flex gap-2 pt-2">
                <input
                  type="text"
                  value={commentText}
                  onChange={(e) => setCommentText(e.target.value)}
                  placeholder="Write a real-time note or handoff..."
                  className="flex-1 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-800 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
                <button
                  type="submit"
                  disabled={postingComment || !commentText.trim()}
                  className="flex items-center gap-1.5 whitespace-nowrap rounded-md bg-blue-900 px-3 py-2 text-xs font-medium text-white hover:bg-blue-950 disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" />
                  Send
                </button>
              </form>
            </div>
          )}
        </div>
      </div>

      {/* Add / Edit Task Modal */}
      {showTaskModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <form
            onSubmit={handleSaveTask}
            className="w-full max-w-xl rounded-lg border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-800">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                {editingTask ? `Edit Task ${editingTask.taskCode}` : 'Create Operational Task'}
              </h3>
              <button
                type="button"
                onClick={() => setShowTaskModal(false)}
                className="rounded p-1 text-slate-400 hover:text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Task Title</label>
                <input
                  type="text"
                  required
                  value={taskForm.title}
                  onChange={(e) => setTaskForm({ ...taskForm, title: e.target.value })}
                  placeholder="e.g., Inspect Purok 2 mainline pressure valve"
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Assign Employee (from Directory)
                </label>
                <select
                  value={taskForm.assignedEmployeeId}
                  onChange={(e) => setTaskForm({ ...taskForm, assignedEmployeeId: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="">Unassigned / Role Queue</option>
                  {activeEmployees.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.firstName} {emp.lastName} — {emp.roleName}
                    </option>
                  ))}
                  {editingTask?.assignedEmployeeId &&
                    !activeEmployees.some((e) => e.id === editingTask.assignedEmployeeId) &&
                    employees
                      .filter((e) => e.id === editingTask.assignedEmployeeId)
                      .map((emp) => (
                        <option key={emp.id} value={emp.id}>
                          {emp.firstName} {emp.lastName} — {emp.roleName} (Inactive)
                        </option>
                      ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Assigned Role</label>
                <select
                  value={taskForm.assignedRole}
                  onChange={(e) => setTaskForm({ ...taskForm, assignedRole: e.target.value as UserRole })}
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
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Priority</label>
                <select
                  value={taskForm.priority}
                  onChange={(e) => setTaskForm({ ...taskForm, priority: e.target.value as TaskPriority })}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="Low">Low</option>
                  <option value="Normal">Normal</option>
                  <option value="High">High</option>
                  <option value="Urgent">Urgent</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Due Date</label>
                <input
                  type="date"
                  required
                  value={taskForm.dueDate}
                  onChange={(e) => setTaskForm({ ...taskForm, dueDate: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>

              {editingTask && (
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Workflow Status</label>
                  <select
                    value={taskForm.status}
                    onChange={(e) => setTaskForm({ ...taskForm, status: e.target.value as TaskStatus })}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                  >
                    {STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Task Details</label>
                <textarea
                  rows={3}
                  value={taskForm.description}
                  onChange={(e) => setTaskForm({ ...taskForm, description: e.target.value })}
                  placeholder="Instructions, consumer context, or inspection checklist..."
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
            </div>

            <div className="mt-6 flex justify-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setShowTaskModal(false)}
                className="rounded-md border border-slate-300 px-3.5 py-1.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingTask}
                className="rounded-md bg-blue-900 px-4 py-1.5 text-xs font-medium text-white hover:bg-blue-950 disabled:opacity-50"
              >
                {savingTask ? 'Saving...' : editingTask ? 'Save Task Changes' : 'Create Task'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
