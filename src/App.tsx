import { useCallback, useEffect, useState } from 'react';
import { AuthView } from './components/AuthView.tsx';
import { Layout } from './components/Layout.tsx';
import {
  apiRequest,
  getAuthToken,
  getStoredModule,
  setAuthToken,
  setStoredModule,
} from './lib/api.ts';
import { useRealtime } from './lib/useRealtime.ts';
import { canAccessModule } from './shared/permissions.ts';
import type {
  ModuleId,
  NotificationItem,
  RealtimeEvent,
  SystemSettings,
  UserRecord,
  UserRole,
} from './shared/types.ts';
import { AccountingView } from './views/AccountingView.tsx';
import { AuditLogsView } from './views/AuditLogsView.tsx';
import { BillingView } from './views/BillingView.tsx';
import { ComplaintsView } from './views/ComplaintsView.tsx';
import { ConsumersView } from './views/ConsumersView.tsx';
import { DashboardView } from './views/DashboardView.tsx';
import { EmployeesView } from './views/EmployeesView.tsx';
import { InstallationsView } from './views/InstallationsView.tsx';
import { InventoryView } from './views/InventoryView.tsx';
import { LedgerView } from './views/LedgerView.tsx';
import { PaymentsView } from './views/PaymentsView.tsx';
import { ReadingView } from './views/ReadingView.tsx';
import { ReportsView } from './views/ReportsView.tsx';
import { SettingsView } from './views/SettingsView.tsx';
import { TasksView } from './views/TasksView.tsx';
import { UsersView } from './views/UsersView.tsx';

interface AuthStatusResponse {
  bootstrapped: boolean;
  hasEnvPasscode: boolean;
  providerName: string;
  availableUsernames: Array<{ username: string; fullName: string; role: UserRole }>;
}

export default function App() {
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse | null>(null);
  const [user, setUser] = useState<UserRecord | null>(null);
  const [settings, setSettings] = useState<SystemSettings | null>(null);
  const [activeModule, setActiveModule] = useState<ModuleId>('dashboard');
  const [ledgerConsumerId, setLedgerConsumerId] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<Array<NotificationItem & { isRead?: boolean }>>([]);
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [liveBanner, setLiveBanner] = useState<string | null>(null);
  const [sessionExpiredNotice, setSessionExpiredNotice] = useState<string | null>(null);
  const [darkMode, setDarkMode] = useState(false);

  const [restoringSession, setRestoringSession] = useState(() => Boolean(getAuthToken()));

  const loadAuthStatus = useCallback(async () => {
    const status = await apiRequest<AuthStatusResponse>('/api/auth/status');
    setAuthStatus(status);
  }, []);

  useEffect(() => {
    let active = true;
    const init = async () => {
      try {
        await loadAuthStatus();
        const token = getAuthToken();
        if (token) {
          try {
            const me = await apiRequest<{ user: UserRecord; settings: SystemSettings }>('/api/auth/me');
            if (!active) return;
            setUser(me.user);
            setSettings(me.settings);
            const savedMod = getStoredModule() as ModuleId | null;
            if (savedMod && canAccessModule(me.user.role, savedMod)) {
              setActiveModule(savedMod);
            }
          } catch {
            if (!active) return;
            setAuthToken(null);
            setStoredModule(null);
          }
        }
      } finally {
        if (active) setRestoringSession(false);
      }
    };
    void init();
    return () => {
      active = false;
    };
  }, [loadAuthStatus]);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add('dark');
    else root.classList.remove('dark');
  }, [darkMode]);

  const loadNotifications = useCallback(async () => {
    if (!user) return;
    try {
      const res = await apiRequest<{ notifications: Array<NotificationItem & { isRead?: boolean }> }>(
        '/api/notifications'
      );
      setNotifications(res.notifications);
    } catch {
      // Ignore transient notification fetch failure
    }
  }, [user]);

  useEffect(() => {
    if (user) {
      void loadNotifications();
    }
  }, [user, loadNotifications, refreshTrigger]);

  // Client-side session inactivity watcher complementing server-side session expiration
  useEffect(() => {
    if (!user || !settings) return;
    let timer: ReturnType<typeof setTimeout>;
    const timeoutMs = Math.max(5, settings.sessionTimeoutMinutes) * 60 * 1000;

    const resetTimer = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        setAuthToken(null);
        setUser(null);
        setSessionExpiredNotice('Session signed out automatically due to inactivity timeout.');
        void loadAuthStatus();
      }, timeoutMs);
    };

    const events = ['mousedown', 'keydown', 'scroll', 'touchstart'];
    events.forEach((ev) => window.addEventListener(ev, resetTimer, { passive: true }));
    resetTimer();

    return () => {
      clearTimeout(timer);
      events.forEach((ev) => window.removeEventListener(ev, resetTimer));
    };
  }, [user, settings, loadAuthStatus]);

  const handleRealtimeEvent = useCallback((event: RealtimeEvent) => {
    setRefreshTrigger((n) => n + 1);
    if (event.summary) {
      const prefix = event.actorName ? `${event.actorName} (${event.actorRole}): ` : '';
      setLiveBanner(`${prefix}${event.summary}`);
      setTimeout(() => {
        setLiveBanner((curr) => (curr === `${prefix}${event.summary}` ? null : curr));
      }, 6000);
    }
  }, []);

  const { connected: wsConnected, presence } = useRealtime(
    Boolean(user),
    activeModule,
    handleRealtimeEvent
  );

  const handleAuthenticated = (authUser: UserRecord, sysSettings: SystemSettings) => {
    setUser(authUser);
    setSettings(sysSettings);
    setSessionExpiredNotice(null);
    setActiveModule('dashboard');
    setStoredModule('dashboard');
  };

  const handleLogout = async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // Ignore logout network errors
    }
    setAuthToken(null);
    setStoredModule(null);
    setUser(null);
    setNotifications([]);
    await loadAuthStatus();
  };

  const handleMarkNotificationRead = async (id?: string) => {
    try {
      await apiRequest('/api/notifications/mark-read', {
        method: 'POST',
        body: JSON.stringify({ id }),
      });
      await loadNotifications();
    } catch {
      // Ignore
    }
  };

  const handleNavigate = (mod: ModuleId) => {
    if (user && canAccessModule(user.role, mod)) {
      setActiveModule(mod);
      setStoredModule(mod);
    }
  };

  const handleOpenLedger = (consumerId: string) => {
    if (user && canAccessModule(user.role, 'ledger')) {
      setLedgerConsumerId(consumerId);
      setActiveModule('ledger');
      setStoredModule('ledger');
    }
  };

  if (!authStatus || restoringSession) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500 dark:bg-slate-950">
        Connecting to AquaLedger WBCS...
      </div>
    );
  }

  if (!user || !settings) {
    return (
      <AuthView
        status={authStatus}
        onAuthenticated={handleAuthenticated}
        sessionExpiredNotice={sessionExpiredNotice}
      />
    );
  }

  const renderModule = () => {
    if (!canAccessModule(user.role, activeModule)) {
      return <DashboardView onNavigate={handleNavigate} refreshTrigger={refreshTrigger} />;
    }

    switch (activeModule) {
      case 'dashboard':
        return <DashboardView onNavigate={handleNavigate} refreshTrigger={refreshTrigger} />;
      case 'tasks':
        return <TasksView user={user} onNavigate={handleNavigate} refreshTrigger={refreshTrigger} />;
      case 'employees':
        return <EmployeesView user={user} refreshTrigger={refreshTrigger} />;
      case 'consumers':
        return (
          <ConsumersView
            user={user}
            settings={settings}
            onOpenLedger={handleOpenLedger}
            refreshTrigger={refreshTrigger}
          />
        );
      case 'readings':
        return (
          <ReadingView
            user={user}
            settings={settings}
            refreshTrigger={refreshTrigger}
            onNavigateToBills={() => handleNavigate('bills')}
          />
        );
      case 'bills':
        return (
          <BillingView
            user={user}
            settings={settings}
            refreshTrigger={refreshTrigger}
            onNavigateToReading={() => handleNavigate('readings')}
          />
        );
      case 'payments':
        return <PaymentsView user={user} settings={settings} refreshTrigger={refreshTrigger} />;
      case 'installations':
        return <InstallationsView user={user} settings={settings} refreshTrigger={refreshTrigger} />;
      case 'inventory':
        return <InventoryView user={user} refreshTrigger={refreshTrigger} />;
      case 'ledger':
        return (
          <LedgerView
            settings={settings}
            initialConsumerId={ledgerConsumerId}
            refreshTrigger={refreshTrigger}
          />
        );
      case 'complaints':
        return <ComplaintsView user={user} refreshTrigger={refreshTrigger} />;
      case 'reports':
        return <ReportsView refreshTrigger={refreshTrigger} />;
      case 'accounting':
        return <AccountingView refreshTrigger={refreshTrigger} />;
      case 'users':
        return <UsersView user={user} refreshTrigger={refreshTrigger} />;
      case 'settings':
        return (
          <SettingsView
            user={user}
            onSettingsSaved={(s) => setSettings(s)}
            refreshTrigger={refreshTrigger}
          />
        );
      case 'audit-logs':
        return <AuditLogsView refreshTrigger={refreshTrigger} />;
      default:
        return <DashboardView onNavigate={handleNavigate} refreshTrigger={refreshTrigger} />;
    }
  };

  return (
    <Layout
      user={user}
      settings={settings}
      activeModule={activeModule}
      onSelectModule={handleNavigate}
      onLogout={() => void handleLogout()}
      notifications={notifications}
      onMarkNotificationRead={(id) => void handleMarkNotificationRead(id)}
      presence={presence}
      wsConnected={wsConnected}
      liveBanner={liveBanner}
      darkMode={darkMode}
      onToggleDark={() => setDarkMode((d) => !d)}
    >
      {renderModule()}
    </Layout>
  );
}
