import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  CheckCircle2,
  Cloud,
  Database,
  RefreshCw,
  RotateCcw,
  Server,
  ShieldAlert,
  ShieldCheck,
  UserCog,
  Users,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useRoadPulse } from '../context/RoadPulseContext';
import { PROPOSED_API_CONTRACTS } from '../services/hardwareApiContract';
import {
  checkBackendHealth,
  type BackendHealthSnapshot,
} from '../services/apiClient';
import type { DemoUser, UserRole } from '../types/roadpulse';
import { RP_EASE } from '../utils/motionPresets';

const ROLE_LABELS: Record<UserRole, string> = {
  administrator: 'Administrator',
  'field-operator': 'Field Operator',
  'maintenance-engineer': 'Maintenance Engineer',
  viewer: 'Viewer',
};

const ROLE_PERMISSIONS: Record<UserRole, string> = {
  administrator:
    'Full platform control: dataset imports, device registration, survey management, incident triage, maintenance verification, and role governance.',
  'field-operator':
    'Field operations: create & execute road surveys, run telemetry capture, upload CSV/JSON datasets, and log manual incidents.',
  'maintenance-engineer':
    'Repair workflows: dispatch maintenance work orders, update crew schedules, upload before/after photos, and verify completed repairs.',
  viewer:
    'Read-only municipal oversight: inspect 3D Digital Twin, executive dashboard, analytics, predictive risk rankings, and export reports.',
};

export function SettingsPage() {
  const {
    user,
    isDemoMode,
    canSwitchRole,
    switchRole,
    updateProfile,
    listUsers,
    adminUpdateUserRole,
  } = useAuth();
  const { persistedToDb, resetDemoData } = useRoadPulse();

  const [name, setName] = useState(user?.name ?? 'Ananya Sharma');
  const [email, setEmail] = useState(user?.email ?? 'admin@roadpulse.demo');
  const [organization, setOrganization] = useState(
    user?.organization ?? 'RNSIT Smart Infrastructure Lab'
  );
  const [department, setDepartment] = useState(
    user?.department ?? 'RR Nagar Infrastructure Ops'
  );
  const [profileSaved, setProfileSaved] = useState(false);

  const [confirmReset, setConfirmReset] = useState(false);
  const [resetDone, setResetDone] = useState(false);

  // Cloud backend health & admin user list (when backend configured)
  const [health, setHealth] = useState<BackendHealthSnapshot | null>(null);
  const [checkingHealth, setCheckingHealth] = useState(false);
  const [managedUsers, setManagedUsers] = useState<DemoUser[]>([]);
  const [roleUpdateNotice, setRoleUpdateNotice] = useState('');

  const refreshHealth = async () => {
    setCheckingHealth(true);
    try {
      const snap = await checkBackendHealth();
      setHealth(snap);
    } finally {
      setCheckingHealth(false);
    }
  };

  useEffect(() => {
    void refreshHealth();
    if (!isDemoMode && user?.role === 'administrator') {
      listUsers()
        .then(setManagedUsers)
        .catch(() => setManagedUsers([]));
    }
  }, [isDemoMode, user?.role, listUsers]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    await updateProfile({ name, email, organization, department });
    setProfileSaved(true);
    window.setTimeout(() => setProfileSaved(false), 2500);
  };

  const handleReset = async () => {
    await resetDemoData();
    setConfirmReset(false);
    setResetDone(true);
    window.setTimeout(() => setResetDone(false), 3000);
  };

  const handleAdminRoleChange = async (userId: string, nextRole: UserRole) => {
    try {
      await adminUpdateUserRole(userId, nextRole);
      setManagedUsers((prev) =>
        prev.map((u) => (u.id === userId ? { ...u, role: nextRole } : u))
      );
      setRoleUpdateNotice(`Updated user role to ${ROLE_LABELS[nextRole]} (logged in PostgreSQL audit_logs).`);
      window.setTimeout(() => setRoleUpdateNotice(''), 3500);
    } catch (err) {
      setRoleUpdateNotice(err instanceof Error ? err.message : 'Role update failed.');
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, ease: RP_EASE }}
      className="space-y-6"
    >
      <div>
        <p className="caption-5 uppercase tracking-[0.14em] text-teal-300/85">
          Account & Platform Configuration
        </p>
        <h1 className="title-1 text-white mt-1">Settings & Cloud Integration</h1>
        <p className="body-6 text-slate-400 mt-1">
          Manage your operator profile, review RBAC permissions, verify FastAPI + PostGIS cloud health, and manage offline IndexedDB caching.
        </p>
      </div>

      {/* Mode Disclosure Banner */}
      {isDemoMode ? (
        <div className="rounded-2xl p-4 bg-amber-500/10 border border-amber-400/35 flex items-start gap-3">
          <ShieldAlert className="w-5 h-5 text-amber-300 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="caption-4 text-amber-100/90">
            <strong className="text-white">Demonstration Mode Active:</strong>{' '}
            Set <code className="rp-mono text-amber-200">VITE_API_BASE_URL</code> to your deployed FastAPI backend URL to switch automatically to production Supabase Auth, server-side RBAC, and PostgreSQL/PostGIS persistence.
          </div>
        </div>
      ) : (
        <div className="rounded-2xl p-4 bg-teal-500/10 border border-teal-400/35 flex items-start gap-3">
          <ShieldCheck className="w-5 h-5 text-teal-300 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="caption-4 text-teal-100/90">
            <strong className="text-white">Production Cloud Mode Active:</strong>{' '}
            Authenticated via Supabase JWT with server-enforced PostgreSQL RBAC. Client-side role switching is disabled; Bearer tokens remain strictly in memory.
          </div>
        </div>
      )}

      {/* Cloud Backend & PostGIS Status */}
      <section className="rp-glass rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-cyan-400/15 border border-cyan-300/30 flex items-center justify-center shrink-0">
            <Cloud className="w-5 h-5 text-cyan-300" aria-hidden="true" />
          </div>
          <div>
            <h2 className="title-3 text-white">FastAPI Backend & PostGIS Connection</h2>
            <p className="caption-4 text-slate-400 mt-0.5">
              {health?.configured ? (
                <>
                  Endpoint: <code className="rp-mono text-teal-200">{health.baseUrl}</code> ·{' '}
                  API:{' '}
                  <strong className={health.reachable ? 'text-emerald-300' : 'text-red-300'}>
                    {health.reachable ? 'Connected' : 'Unreachable'}
                  </strong>{' '}
                  · PostgreSQL/PostGIS:{' '}
                  <strong className={health.databaseConnected ? 'text-emerald-300' : 'text-amber-300'}>
                    {health.databaseConnected
                      ? `Online (${health.postgisVersion ?? 'PostGIS'})`
                      : 'Not Configured'}
                  </strong>{' '}
                  · YOLOv8:{' '}
                  <strong className={health.yoloReady ? 'text-emerald-300' : 'text-amber-300'}>
                    {health.yoloReady ? 'Weights Loaded' : health.yoloStatus}
                  </strong>
                </>
              ) : (
                <>
                  No <code className="rp-mono text-slate-200">VITE_API_BASE_URL</code> configured — running in offline-capable Demonstration Mode. See <code className="rp-mono text-teal-200">DEPLOYMENT.md</code> for Supabase + Render + Vercel setup.
                </>
              )}
            </p>
          </div>
        </div>
        <button
          type="button"
          disabled={checkingHealth}
          onClick={() => void refreshHealth()}
          className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 bg-white/[0.05] border border-white/15 text-slate-200 hover:border-teal-300/40 button-xsm shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${checkingHealth ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span>Check Backend Health</span>
        </button>
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Profile Editor */}
        <form
          onSubmit={handleSaveProfile}
          className="xl:col-span-6 rp-glass rounded-2xl p-5 space-y-4"
        >
          <div className="flex items-center gap-2">
            <UserCog className="w-4 h-4 text-teal-300" aria-hidden="true" />
            <h2 className="title-3 text-white">Operator Profile</h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="caption-5 text-slate-400 block mb-1">Full Name</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-xl bg-[#071120] border border-white/15 px-3 py-2 caption-4 text-white"
              />
            </div>
            <div>
              <label className="caption-5 text-slate-400 block mb-1">Email</label>
              <input
                type="email"
                value={email}
                disabled={!isDemoMode}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-xl bg-[#071120] border border-white/15 px-3 py-2 caption-4 text-white disabled:opacity-60"
              />
            </div>
            <div>
              <label className="caption-5 text-slate-400 block mb-1">Organization</label>
              <input
                type="text"
                value={organization}
                disabled={!isDemoMode}
                onChange={(e) => setOrganization(e.target.value)}
                className="w-full rounded-xl bg-[#071120] border border-white/15 px-3 py-2 caption-4 text-white disabled:opacity-60"
              />
            </div>
            <div>
              <label className="caption-5 text-slate-400 block mb-1">Department</label>
              <input
                type="text"
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                className="w-full rounded-xl bg-[#071120] border border-white/15 px-3 py-2 caption-4 text-white"
              />
            </div>
          </div>

          <div className="flex items-center justify-between pt-2">
            {profileSaved ? (
              <span className="inline-flex items-center gap-1.5 caption-4 text-emerald-300">
                <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                Profile updated
              </span>
            ) : (
              <span className="caption-5 text-slate-500">
                {isDemoMode ? 'Stored in browser demo session' : 'Synced via PATCH /api/auth/me'}
              </span>
            )}
            <button
              type="submit"
              className="rounded-xl px-4 py-2 bg-teal-400/22 border border-teal-300/45 text-teal-50 hover:bg-teal-400/32 button-xsm"
            >
              Save Profile
            </button>
          </div>
        </form>

        {/* Role Switcher (Demo) OR Admin User Role Management (Production) */}
        <div className="xl:col-span-6 rp-glass rounded-2xl p-5 space-y-4">
          {canSwitchRole ? (
            <>
              <div>
                <h2 className="title-3 text-white">Demonstration Role Switcher</h2>
                <p className="caption-4 text-slate-400">
                  Preview the platform under any of the 4 municipal operations personas (disabled automatically in Production Mode).
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {(Object.keys(ROLE_LABELS) as UserRole[]).map((roleKey) => {
                  const active = user?.role === roleKey;
                  return (
                    <button
                      key={roleKey}
                      type="button"
                      onClick={() => switchRole(roleKey)}
                      className={`text-left rounded-xl p-3 border transition-colors ${
                        active
                          ? 'bg-teal-400/18 border-teal-300/45'
                          : 'bg-white/[0.03] border-white/10 hover:border-white/25'
                      }`}
                    >
                      <p className="caption-4 font-semibold text-white">
                        {ROLE_LABELS[roleKey]}
                      </p>
                      <p className="caption-5 text-slate-400 mt-1">
                        {ROLE_PERMISSIONS[roleKey]}
                      </p>
                    </button>
                  );
                })}
              </div>
            </>
          ) : (
            <>
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-teal-300" aria-hidden="true" />
                <h2 className="title-3 text-white">Server-Enforced Role Governance</h2>
              </div>
              {user?.role === 'administrator' ? (
                <div className="space-y-3">
                  <p className="caption-4 text-slate-400">
                    Assign operational roles via <code className="rp-mono text-teal-200">PATCH /api/admin/users/{'{id}'}/role</code>. All changes are recorded in <code className="rp-mono text-slate-300">audit_logs</code>.
                  </p>
                  {roleUpdateNotice && (
                    <p className="caption-4 text-teal-200">{roleUpdateNotice}</p>
                  )}
                  {managedUsers.length === 0 ? (
                    <p className="caption-5 text-slate-500">
                      No additional users fetched yet. Sign in against the deployed backend to manage organization accounts.
                    </p>
                  ) : (
                    <div className="space-y-2 max-h-56 overflow-y-auto rp-scroll pr-1">
                      {managedUsers.map((u) => (
                        <div
                          key={u.id}
                          className="flex items-center justify-between gap-2 rounded-xl bg-white/[0.03] border border-white/10 px-3 py-2"
                        >
                          <div className="min-w-0">
                            <p className="caption-4 text-white truncate">{u.name}</p>
                            <p className="caption-5 text-slate-400 truncate">{u.email}</p>
                          </div>
                          <select
                            aria-label={`Role for ${u.email}`}
                            value={u.role}
                            onChange={(e) =>
                              void handleAdminRoleChange(u.id, e.target.value as UserRole)
                            }
                            className="rounded-lg bg-[#071120] border border-white/15 px-2 py-1 caption-5 text-slate-100"
                          >
                            {(Object.keys(ROLE_LABELS) as UserRole[]).map((rk) => (
                              <option key={rk} value={rk}>
                                {ROLE_LABELS[rk]}
                              </option>
                            ))}
                          </select>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="rounded-xl bg-white/[0.03] border border-white/10 p-4 space-y-1.5">
                  <p className="caption-4 text-white">
                    Assigned Role: <strong>{user ? ROLE_LABELS[user.role] : 'Viewer'}</strong>
                  </p>
                  <p className="caption-5 text-slate-400">
                    {user ? ROLE_PERMISSIONS[user.role] : ROLE_PERMISSIONS.viewer}
                  </p>
                  <p className="caption-5 text-slate-500 pt-1">
                    Contact a platform Administrator to request elevated operational permissions.
                  </p>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Local IndexedDB Persistence & Reset */}
      <section className="rp-glass rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-teal-400/15 border border-teal-300/30 flex items-center justify-center shrink-0">
            <Database className="w-5 h-5 text-teal-300" aria-hidden="true" />
          </div>
          <div>
            <h2 className="title-3 text-white">Local IndexedDB Offline Cache</h2>
            <p className="caption-4 text-slate-400 mt-0.5">
              Status:{' '}
              <strong className="text-emerald-300">
                {persistedToDb ? 'Active & Synchronized' : 'Initializing'}
              </strong>{' '}
              · Retains offline survey caches, media previews, and demonstration workspace state across browser reloads.
            </p>
            {resetDone && (
              <p className="caption-4 text-teal-200 mt-1">
                Local cache restored to baseline RNSIT & RR Nagar state.
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {confirmReset ? (
            <>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="rounded-xl px-3.5 py-2 bg-white/[0.05] text-slate-300 button-xsm"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleReset}
                className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 bg-red-500/25 border border-red-400/50 text-red-100 hover:bg-red-500/35 button-xsm"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Confirm Reset</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 bg-white/[0.05] border border-white/15 text-slate-200 hover:border-red-400/40 hover:text-red-200 button-xsm"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Reset Local Cache</span>
            </button>
          )}
        </div>
      </section>

      {/* Hardware & Backend API Architecture */}
      <section className="rp-glass rounded-2xl p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Server className="w-4 h-4 text-cyan-300" aria-hidden="true" />
          <h2 className="title-3 text-white">
            Hardware-Independent Ingestion & FastAPI Endpoints
          </h2>
        </div>
        <p className="caption-4 text-slate-400">
          Implemented in <code className="rp-mono text-teal-200">/backend/app/</code> (FastAPI + PostGIS) and wired to the frontend through{' '}
          <code className="rp-mono text-teal-200">
            {isDemoMode ? 'MockHardwareApiAdapter' : 'RemoteHardwareApiAdapter'}
          </code>{' '}
          with Zod + Pydantic validation.
        </p>

        <div className="overflow-x-auto rounded-xl border border-white/10">
          <table className="w-full text-left border-collapse caption-5">
            <thead>
              <tr className="bg-white/[0.03] border-b border-white/10 text-slate-400">
                <th className="py-2.5 px-3">Method</th>
                <th className="py-2.5 px-3">Endpoint</th>
                <th className="py-2.5 px-3">Purpose</th>
                <th className="py-2.5 px-3">Payload Contract</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/6">
              {PROPOSED_API_CONTRACTS.map((c) => (
                <tr key={c.endpoint}>
                  <td className="py-2.5 px-3 rp-mono text-teal-300 font-semibold">
                    {c.method}
                  </td>
                  <td className="py-2.5 px-3 rp-mono text-white">{c.endpoint}</td>
                  <td className="py-2.5 px-3 text-slate-300">{c.purpose}</td>
                  <td className="py-2.5 px-3 rp-mono text-slate-400">
                    {c.payloadShape}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </motion.div>
  );
}
