import React, { useState } from 'react';
import {
  Activity,
  BarChart3,
  Bell,
  BookOpen,
  ClipboardCheck,
  CreditCard,
  Droplets,
  FileText,
  Gauge,
  History,
  IdCard,
  Landmark,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquareWarning,
  Moon,
  Package,
  Settings,
  Sun,
  UserCog,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import { canAccessModule } from '../shared/permissions.ts';
import type {
  ModuleId,
  NotificationItem,
  OnlinePresenceMember,
  SystemSettings,
  UserRecord,
} from '../shared/types.ts';

export interface NavItemConfig {
  id: ModuleId;
  label: string;
  icon: React.FC<{ className?: string }>;
}

export const NAV_ITEMS: NavItemConfig[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'tasks', label: 'Task Tracker', icon: ClipboardCheck },
  { id: 'employees', label: 'Employees', icon: IdCard },
  { id: 'consumers', label: 'Consumers', icon: Users },
  { id: 'readings', label: 'Meter Reading', icon: Gauge },
  { id: 'bills', label: 'Water Bills', icon: FileText },
  { id: 'payments', label: 'Payments', icon: CreditCard },
  { id: 'installations', label: 'Service Ops', icon: Wrench },
  { id: 'inventory', label: 'Inventory & Pricing', icon: Package },
  { id: 'ledger', label: 'Consumer Ledger', icon: BookOpen },
  { id: 'complaints', label: 'Complaints', icon: MessageSquareWarning },
  { id: 'reports', label: 'Reports', icon: BarChart3 },
  { id: 'accounting', label: 'Accounting', icon: Landmark },
  { id: 'users', label: 'Users & Roles', icon: UserCog },
  { id: 'settings', label: 'Settings', icon: Settings },
  { id: 'audit-logs', label: 'Audit Logs', icon: History },
];

interface LayoutProps {
  user: UserRecord;
  settings: SystemSettings;
  activeModule: ModuleId;
  onSelectModule: (mod: ModuleId) => void;
  onLogout: () => void;
  notifications: Array<NotificationItem & { isRead?: boolean }>;
  onMarkNotificationRead: (id?: string) => void;
  presence: OnlinePresenceMember[];
  wsConnected: boolean;
  liveBanner: string | null;
  darkMode: boolean;
  onToggleDark: () => void;
  children: React.ReactNode;
}

export const Layout: React.FC<LayoutProps> = ({
  user,
  settings,
  activeModule,
  onSelectModule,
  onLogout,
  notifications,
  onMarkNotificationRead,
  presence,
  wsConnected,
  liveBanner,
  darkMode,
  onToggleDark,
  children,
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [presenceOpen, setPresenceOpen] = useState(false);

  const permittedNav = NAV_ITEMS.filter((item) => canAccessModule(user.role, item.id));
  const unreadCount = notifications.filter((n) => !n.isRead).length;
  const activeNavLabel = NAV_ITEMS.find((n) => n.id === activeModule)?.label || 'Dashboard';

  const todayFormatted = new Date().toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

  const handleNavClick = (id: ModuleId) => {
    onSelectModule(id);
    setMobileMenuOpen(false);
  };

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden w-64 shrink-0 flex-col border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 lg:flex">
        <div className="flex h-16 items-center gap-3 border-b border-slate-200 px-5 dark:border-slate-800">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-blue-900 text-white">
            <Droplets className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="truncate font-display text-sm font-bold tracking-tight text-slate-900 dark:text-slate-100">
              AquaLedger WBCS
            </div>
            <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">
              {settings.providerName}
            </div>
          </div>
        </div>

        <nav className="flex-1 space-y-0.5 overflow-y-auto px-3 py-4" aria-label="Primary Navigation">
          {permittedNav.map((item) => {
            const Icon = item.icon;
            const active = activeModule === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavClick(item.id)}
                className={`flex w-full items-center gap-3 rounded-md px-3 py-2 text-left text-sm font-medium transition-colors ${
                  active
                    ? 'bg-blue-900 text-white'
                    : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate whitespace-nowrap">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-200 p-4 dark:border-slate-800">
          <div className="text-xs font-medium text-slate-900 dark:text-slate-100">{user.fullName}</div>
          <div className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
            <span>{user.role}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono">@{user.username}</span>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="no-print fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-slate-950/50" onClick={() => setMobileMenuOpen(false)} />
          <aside className="relative flex w-64 flex-col bg-white dark:bg-slate-900">
            <div className="flex h-16 items-center justify-between border-b border-slate-200 px-4 dark:border-slate-800">
              <span className="font-display text-sm font-bold">AquaLedger WBCS</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="rounded p-1.5 text-slate-600 hover:bg-slate-100 dark:text-slate-300"
                aria-label="Close navigation menu"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 space-y-0.5 overflow-y-auto p-3">
              {permittedNav.map((item) => {
                const Icon = item.icon;
                const active = activeModule === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNavClick(item.id)}
                    className={`flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left text-sm font-medium ${
                      active
                        ? 'bg-blue-900 text-white'
                        : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="border-t border-slate-200 p-4 dark:border-slate-800">
              <button
                type="button"
                onClick={onLogout}
                className="flex w-full items-center justify-center gap-2 rounded-md border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-200"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign Out
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 sm:px-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-md p-2 text-slate-600 hover:bg-slate-100 lg:hidden dark:text-slate-300 dark:hover:bg-slate-800"
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-sm">
                <span className="hidden text-slate-400 sm:inline">WBCS</span>
                <span className="hidden text-slate-300 sm:inline">/</span>
                <h1 className="truncate font-display font-semibold text-slate-900 dark:text-slate-100">
                  {activeNavLabel}
                </h1>
              </div>
              <p className="hidden text-xs text-slate-500 sm:block dark:text-slate-400">
                {todayFormatted} · {user.role} Workspace
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {/* Live Presence Button */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setPresenceOpen((v) => !v);
                  setNotifOpen(false);
                }}
                className="flex items-center gap-2 whitespace-nowrap rounded-md border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <Activity className={`h-3.5 w-3.5 ${wsConnected ? 'text-emerald-600' : 'text-amber-600'}`} />
                <span className="tabular-nums">{presence.length} Online</span>
              </button>

              {presenceOpen && (
                <div className="absolute right-0 mt-2 w-72 rounded-lg border border-slate-200 bg-white p-4 shadow-lg dark:border-slate-800 dark:bg-slate-900">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="font-display text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Live Connected Staff
                    </span>
                    <span className="text-[11px] text-slate-500">
                      {wsConnected ? 'WebSocket Active' : 'Reconnecting'}
                    </span>
                  </div>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {presence.length === 0 ? (
                      <p className="py-2 text-xs text-slate-500">No active connections.</p>
                    ) : (
                      presence.map((member) => (
                        <div key={member.clientId} className="flex items-center justify-between py-2 text-xs">
                          <div>
                            <div className="font-medium text-slate-900 dark:text-slate-100">
                              {member.fullName}
                            </div>
                            <div className="text-slate-500">{member.role}</div>
                          </div>
                          <span className="font-mono text-[11px] text-blue-700 dark:text-blue-400">
                            {member.activeModule}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Notifications Button */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setNotifOpen((v) => !v);
                  setPresenceOpen(false);
                }}
                aria-label="Open notifications"
                className="relative flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <Bell className="h-3.5 w-3.5" />
                <span className="tabular-nums">{unreadCount}</span>
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 rounded-lg border border-slate-200 bg-white p-4 shadow-lg sm:w-96 dark:border-slate-800 dark:bg-slate-900">
                  <div className="mb-3 flex items-center justify-between">
                    <span className="font-display text-xs font-semibold text-slate-900 dark:text-slate-100">
                      System Alerts &amp; Reminders
                    </span>
                    <button
                      type="button"
                      onClick={() => onMarkNotificationRead()}
                      className="text-xs font-medium text-blue-800 hover:underline dark:text-blue-400"
                    >
                      Mark all read
                    </button>
                  </div>
                  <div className="max-h-80 space-y-2.5 overflow-y-auto">
                    {notifications.length === 0 ? (
                      <p className="py-4 text-center text-xs text-slate-500">No notifications for your role.</p>
                    ) : (
                      notifications.map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => {
                            onMarkNotificationRead(n.id);
                            onSelectModule(n.targetModule);
                            setNotifOpen(false);
                          }}
                          className={`block w-full rounded-md border p-2.5 text-left transition-colors ${
                            n.isRead
                              ? 'border-slate-100 bg-white dark:border-slate-800 dark:bg-slate-900'
                              : 'border-blue-200 bg-blue-50/50 dark:border-blue-900 dark:bg-blue-950/30'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                            <span>{n.title}</span>
                            <span className="font-normal text-slate-400">
                              {new Date(n.createdAt).toLocaleDateString()}
                            </span>
                          </div>
                          <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                            {n.message}
                          </p>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={onToggleDark}
              aria-label="Toggle color theme"
              className="rounded-md border border-slate-200 bg-white p-1.5 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </header>

        {liveBanner && (
          <div className="no-print border-b border-blue-200 bg-blue-50 px-6 py-2 text-xs font-medium text-blue-900 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-200">
            Live Update: {liveBanner}
          </div>
        )}

        <main className="flex-1 p-4 sm:p-6">{children}</main>
      </div>
    </div>
  );
};
