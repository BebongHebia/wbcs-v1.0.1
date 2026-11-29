import React, { useState } from 'react';
import { Droplets, KeyRound, Lock, ShieldCheck, Users } from 'lucide-react';
import type { SystemSettings, UserRecord, UserRole } from '../shared/types.ts';
import { apiRequest, setAuthToken } from '../lib/api.ts';

interface AuthStatusResponse {
  bootstrapped: boolean;
  hasEnvPasscode: boolean;
  providerName: string;
  availableUsernames: Array<{ username: string; fullName: string; role: UserRole }>;
}

interface AuthViewProps {
  status: AuthStatusResponse;
  onAuthenticated: (user: UserRecord, settings: SystemSettings) => void;
  sessionExpiredNotice?: string | null;
}

export const AuthView: React.FC<AuthViewProps> = ({
  status,
  onAuthenticated,
  sessionExpiredNotice,
}) => {
  const [username, setUsername] = useState(status.availableUsernames[0]?.username || 'admin');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // First-run setup state
  const [adminFullName, setAdminFullName] = useState('System Administrator');
  const [adminEmail, setAdminEmail] = useState('admin@aqualedger.local');
  const [adminPassword, setAdminPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [provisionTeamRoles, setProvisionTeamRoles] = useState(true);
  const [teamPassword, setTeamPassword] = useState('');
  const [loadSampleData, setLoadSampleData] = useState(false);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const data = await apiRequest<{ token: string; user: UserRecord; settings: SystemSettings }>(
        '/api/auth/login',
        {
          method: 'POST',
          body: JSON.stringify({ username, password }),
        }
      );
      setAuthToken(data.token);
      onAuthenticated(data.user, data.settings);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setBusy(false);
    }
  };

  const handleBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (adminPassword.length < 6) {
      setError('Admin password must be at least 6 characters.');
      return;
    }
    if (adminPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      const data = await apiRequest<{ token: string; user: UserRecord; settings: SystemSettings }>(
        '/api/auth/bootstrap',
        {
          method: 'POST',
          body: JSON.stringify({
            adminUsername: 'admin',
            adminFullName,
            adminEmail,
            adminPassword,
            provisionTeamRoles,
            teamPassword: teamPassword.trim() || adminPassword,
            loadSampleData,
          }),
        }
      );
      setAuthToken(data.token);
      onAuthenticated(data.user, data.settings);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Setup failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-10 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <div className="mx-auto max-w-4xl">
        <div className="mb-8 flex items-center justify-between border-b border-slate-200 pb-5 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-blue-900 text-white">
              <Droplets className="h-5 w-5" />
            </div>
            <div>
              <h1 className="font-display text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
                AquaLedger WBCS
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {status.providerName}
              </p>
            </div>
          </div>
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Water Billing, Collection &amp; Operations
          </span>
        </div>

        {sessionExpiredNotice && (
          <div className="mb-6 rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
            {sessionExpiredNotice}
          </div>
        )}

        {!status.bootstrapped ? (
          <div className="grid gap-8 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <div className="rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
                <div className="mb-5">
                  <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                    Initial System Setup &amp; Admin Claim
                  </h2>
                  <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                    Create the protected primary Admin credentials on the server before opening the operational workspace.
                  </p>
                </div>

                {error && (
                  <div className="mb-4 rounded-md border border-red-300 bg-red-50 px-3.5 py-2.5 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
                    {error}
                  </div>
                )}

                <form onSubmit={handleBootstrap} className="space-y-4">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                        Admin Full Name
                      </label>
                      <input
                        type="text"
                        required
                        value={adminFullName}
                        onChange={(e) => setAdminFullName(e.target.value)}
                        className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-800 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                        Admin Email
                      </label>
                      <input
                        type="email"
                        required
                        value={adminEmail}
                        onChange={(e) => setAdminEmail(e.target.value)}
                        className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-800 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      />
                    </div>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                        Admin Password (username: admin)
                      </label>
                      <input
                        type="password"
                        required
                        minLength={6}
                        value={adminPassword}
                        onChange={(e) => setAdminPassword(e.target.value)}
                        placeholder="Minimum 6 characters"
                        className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-800 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                        Confirm Admin Password
                      </label>
                      <input
                        type="password"
                        required
                        minLength={6}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Re-enter password"
                        className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-800 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      />
                    </div>
                  </div>

                  <div className="border-t border-slate-200 pt-4 dark:border-slate-800">
                    <label className="flex items-start gap-2.5 text-sm text-slate-800 dark:text-slate-200">
                      <input
                        type="checkbox"
                        checked={provisionTeamRoles}
                        onChange={(e) => setProvisionTeamRoles(e.target.checked)}
                        className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-800"
                      />
                      <span>
                        <span className="font-medium">Provision 6-Role Collaboration Team</span>
                        <span className="block text-xs text-slate-500 dark:text-slate-400">
                          Creates accounts for manager, teller, bookkeeper, reader, and clerk so multiple roles can sign in and collaborate in real time.
                        </span>
                      </span>
                    </label>

                    {provisionTeamRoles && (
                      <div className="mt-3 pl-6">
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                          Team Staff Passphrase (leave blank to match Admin password)
                        </label>
                        <input
                          type="password"
                          value={teamPassword}
                          onChange={(e) => setTeamPassword(e.target.value)}
                          placeholder="Optional separate password for staff roles"
                          className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-800 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="flex items-start gap-2.5 text-sm text-slate-800 dark:text-slate-200">
                      <input
                        type="checkbox"
                        checked={loadSampleData}
                        onChange={(e) => setLoadSampleData(e.target.checked)}
                        className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-800"
                      />
                      <span>
                        <span className="font-medium">Load Representative Sample Barangay Dataset</span>
                        <span className="block text-xs text-slate-500 dark:text-slate-400">
                          Seeds water rates, 6 sample consumers, normal &amp; abnormal readings, staggered payments, and automated tasks (clearly marked as sample data).
                        </span>
                      </span>
                    </label>
                  </div>

                  <button
                    type="submit"
                    disabled={busy}
                    className="flex w-full items-center justify-center gap-2 rounded-md bg-blue-900 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-blue-950 disabled:opacity-50"
                  >
                    <ShieldCheck className="h-4 w-4" />
                    {busy ? 'Initializing Workspace...' : 'Initialize System & Enter Dashboard'}
                  </button>
                </form>
              </div>
            </div>

            <div className="space-y-4 lg:col-span-5">
              <div className="rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Role-Based System Architecture
                </h3>
                <ul className="mt-3 space-y-2.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  <li>
                    <strong className="text-slate-900 dark:text-slate-200">Admin:</strong> Full access, user &amp; permission control, settings, audit logs, and JSON/MySQL backups.
                  </li>
                  <li>
                    <strong className="text-slate-900 dark:text-slate-200">Manager:</strong> Supervises operations, approves abnormal reading adjustments &amp; payment voids.
                  </li>
                  <li>
                    <strong className="text-slate-900 dark:text-slate-200">Teller:</strong> Processes full/staggered payments, verifies GCash references, issues receipts.
                  </li>
                  <li>
                    <strong className="text-slate-900 dark:text-slate-200">Bookkeeper:</strong> Monitors receivables, penalties, income reports, and accounting entries.
                  </li>
                  <li>
                    <strong className="text-slate-900 dark:text-slate-200">Reader:</strong> Records meter readings, generates bills, flags abnormal leaks for review.
                  </li>
                  <li>
                    <strong className="text-slate-900 dark:text-slate-200">Office Clerk:</strong> Maintains consumer accounts, installations, and consumer ledgers.
                  </li>
                </ul>
              </div>
            </div>
          </div>
        ) : (
          <div className="grid gap-8 lg:grid-cols-12">
            <div className="lg:col-span-6">
              <div className="rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
                <div className="mb-5 flex items-center gap-2.5">
                  <Lock className="h-5 w-5 text-blue-800 dark:text-blue-400" />
                  <div>
                    <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                      Staff Sign In
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Navigation and API mutations are enforced per role on the server.
                    </p>
                  </div>
                </div>

                {error && (
                  <div className="mb-4 rounded-md border border-red-300 bg-red-50 px-3.5 py-2.5 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
                    {error}
                  </div>
                )}

                <form onSubmit={handleLogin} className="space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Username
                    </label>
                    <input
                      type="text"
                      required
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      autoComplete="username"
                      className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-800 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Password
                    </label>
                    <input
                      type="password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      autoComplete="current-password"
                      className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-800 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={busy}
                    className="flex w-full items-center justify-center gap-2 rounded-md bg-blue-900 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-blue-950 disabled:opacity-50"
                  >
                    <KeyRound className="h-4 w-4" />
                    {busy ? 'Signing In...' : 'Sign In'}
                  </button>
                </form>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
                <div className="mb-3 flex items-center gap-2">
                  <Users className="h-4 w-4 text-slate-500" />
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Active Staff Accounts
                  </h3>
                </div>
                <p className="mb-4 text-xs text-slate-500 dark:text-slate-400">
                  Select a staff member to pre-fill username. Open another browser tab with a different role to test real-time WebSocket task collaboration.
                </p>
                <div className="divide-y divide-slate-100 border-t border-slate-100 dark:divide-slate-800 dark:border-slate-800">
                  {status.availableUsernames.map((acct) => (
                    <button
                      key={acct.username}
                      type="button"
                      onClick={() => setUsername(acct.username)}
                      className={`flex w-full items-center justify-between px-2 py-2.5 text-left text-sm transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/60 ${
                        username === acct.username ? 'bg-blue-50/70 dark:bg-blue-950/30' : ''
                      }`}
                    >
                      <div>
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {acct.fullName}
                        </div>
                        <div className="font-mono text-xs text-slate-500 dark:text-slate-400">
                          @{acct.username}
                        </div>
                      </div>
                      <span className="text-xs font-medium text-blue-800 dark:text-blue-400">
                        {acct.role}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
