import { useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, CheckCircle2, Info, ShieldAlert, ShieldCheck } from 'lucide-react';
import { motion } from 'motion/react';
import { useAuth } from '../context/AuthContext';
import { DEMO_USERS_BY_ROLE, ROLE_METADATA } from '../services/authService';
import type { UserRole } from '../types/roadpulse';
import { RP_EASE } from '../utils/motionPresets';

function AuthLayout({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: ReactNode;
}) {
  const { isDemoMode } = useAuth();

  return (
    <div className="min-h-screen w-full bg-[#040911] text-[#e6f1f5] flex flex-col justify-between px-4 py-8">
      <div className="max-w-6xl w-full mx-auto flex items-center justify-between">
        <Link
          to="/"
          className="flex items-center gap-2.5 text-white title-3 tracking-tight"
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            aria-hidden="true"
            className="text-teal-300"
          >
            <path
              d="M2.5 13h4.2l2.6-6.8 4.4 11.6 2.7-4.8h5.1"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <span>RoadPulse</span>
        </Link>
        <Link
          to="/twin?autostart=1"
          className="caption-4 text-slate-300 hover:text-teal-200 transition-colors"
        >
          Open Digital Twin
        </Link>
      </div>

      <motion.div
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.38, ease: RP_EASE }}
        className="w-full max-w-md mx-auto my-8 rounded-2xl rp-glass-elevated p-6 md:p-8 space-y-6"
      >
        <div className="space-y-1.5">
          <h1 className="heading-5 text-white">{title}</h1>
          <p className="caption-4 text-slate-400">{subtitle}</p>
        </div>

        {isDemoMode ? (
          <div className="rounded-xl bg-amber-400/8 border border-amber-300/25 p-3 flex items-start gap-2.5 caption-5 text-amber-100/90">
            <ShieldAlert className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              <strong>Demo authentication mode:</strong> Frontend role simulation
              stored locally because <code className="rp-mono">VITE_API_BASE_URL</code> is not configured.
              Connect the FastAPI + Supabase backend to enable server-verified JWT authentication.
            </span>
          </div>
        ) : (
          <div className="rounded-xl bg-teal-400/10 border border-teal-300/25 p-3 flex items-start gap-2.5 caption-5 text-teal-100/90">
            <ShieldCheck className="w-4 h-4 text-teal-300 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              <strong>Production Cloud Authentication:</strong> Verified via Supabase Auth JWT and server-enforced PostgreSQL RBAC.
            </span>
          </div>
        )}

        {children}
      </motion.div>

      <p className="text-center caption-5 text-slate-500">
        RoadPulse · RNSIT & Rajarajeshwari Nagar Road Infrastructure Platform
      </p>
    </div>
  );
}

const ROLES: UserRole[] = [
  'administrator',
  'field-operator',
  'maintenance-engineer',
  'viewer',
];

export function LoginPage() {
  const { login, isDemoMode } = useAuth();
  const navigate = useNavigate();
  const [selectedRole, setSelectedRole] = useState<UserRole>('administrator');
  const [email, setEmail] = useState(
    isDemoMode ? DEMO_USERS_BY_ROLE.administrator.email : ''
  );
  const [password, setPassword] = useState(isDemoMode ? 'demo-access-2026' : '');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSelectPreset = (role: UserRole) => {
    setSelectedRole(role);
    setEmail(DEMO_USERS_BY_ROLE[role].email);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !email.includes('@')) {
      setError('Enter a valid email address.');
      return;
    }
    if (!isDemoMode && password.length < 6) {
      setError('Enter your account password.');
      return;
    }
    setError('');
    setSubmitting(true);
    try {
      await login(email, password, isDemoMode ? selectedRole : undefined);
      navigate('/dashboard');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in. Check your credentials.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout
      title="Sign in to RoadPulse"
      subtitle={
        isDemoMode
          ? 'Select a demonstration role or sign in with demo credentials.'
          : 'Sign in with your verified RoadPulse account credentials.'
      }
    >
      {isDemoMode && (
        <div className="space-y-2">
          <p className="caption-4 text-slate-300">Quick demo role presets</p>
          <div className="grid grid-cols-2 gap-2">
            {ROLES.map((role) => (
              <button
                key={role}
                type="button"
                onClick={() => handleSelectPreset(role)}
                className={`text-left rounded-xl px-3 py-2 border transition-colors ${
                  selectedRole === role
                    ? 'bg-teal-400/16 border-teal-300/40 text-teal-100'
                    : 'bg-white/[0.03] border-white/10 text-slate-300 hover:bg-white/[0.06]'
                }`}
              >
                <p className="caption-3">{ROLE_METADATA[role].label}</p>
                <p className="caption-5 text-slate-400 truncate">
                  {DEMO_USERS_BY_ROLE[role].name}
                </p>
              </button>
            ))}
          </div>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <label htmlFor="login-email" className="caption-4 text-slate-300 block">
            Work email
          </label>
          <input
            id="login-email"
            type="email"
            required
            placeholder="engineer@organization.org"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full rounded-xl bg-white/[0.04] border border-white/12 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-teal-300/50"
          />
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label htmlFor="login-password" className="caption-4 text-slate-300">
              {isDemoMode ? 'Password (demo placeholder)' : 'Password'}
            </label>
            <Link
              to="/forgot-password"
              className="caption-5 text-teal-300 hover:text-teal-200"
            >
              Forgot password?
            </Link>
          </div>
          <input
            id="login-password"
            type="password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full rounded-xl bg-white/[0.04] border border-white/12 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-teal-300/50"
          />
        </div>

        {error && <p className="caption-4 text-red-400">{error}</p>}

        <button
          type="submit"
          disabled={submitting}
          className="w-full inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 bg-teal-400/20 border border-teal-300/40 text-teal-50 hover:bg-teal-400/30 disabled:opacity-60 button-sm transition-colors"
        >
          <span>
            {submitting
              ? 'Authenticating...'
              : isDemoMode
                ? `Enter Platform as ${ROLE_METADATA[selectedRole].label}`
                : 'Sign In to RoadPulse'}
          </span>
          <ArrowRight className="w-4 h-4" aria-hidden="true" />
        </button>
      </form>

      <div className="pt-2 border-t border-white/10 flex items-center justify-between caption-5 text-slate-400">
        <span>{isDemoMode ? 'Need a demo profile?' : 'Need an account?'}</span>
        <Link to="/register" className="text-teal-300 hover:text-teal-200">
          {isDemoMode ? 'Create demo account' : 'Register account'}
        </Link>
      </div>
    </AuthLayout>
  );
}

export function RegisterPage() {
  const { register, isDemoMode } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [organization, setOrganization] = useState('RNSIT Smart Infrastructure Lab');
  const [role, setRole] = useState<UserRole>('field-operator');
  const [submitting, setSubmitting] = useState(false);
  const [verificationMessage, setVerificationMessage] = useState('');
  const [error, setError] = useState('');

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !email.trim() || !email.includes('@')) {
      setError('Provide a full name and valid email address.');
      return;
    }
    if (!isDemoMode && password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    setError('');
    setSubmitting(true);
    try {
      const outcome = await register({ name, email, password, organization, role });
      if (outcome.requiresEmailVerification) {
        setVerificationMessage(
          outcome.message ??
            'Account created with Viewer access. Please verify your email before signing in.'
        );
      } else {
        navigate('/dashboard');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout
      title={isDemoMode ? 'Create demo account' : 'Create RoadPulse account'}
      subtitle={
        isDemoMode
          ? 'Configure a local operator or engineer profile for this workspace.'
          : 'New cloud accounts start with Viewer access; Administrators assign operational roles.'
      }
    >
      {verificationMessage ? (
        <div className="rounded-xl bg-teal-400/10 border border-teal-300/30 p-4 space-y-3">
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="w-5 h-5 text-teal-300 shrink-0 mt-0.5" />
            <p className="body-6 text-slate-200">{verificationMessage}</p>
          </div>
          <Link
            to="/login"
            className="inline-flex items-center gap-1.5 caption-3 text-teal-200 hover:text-white"
          >
            <span>Proceed to sign in</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="reg-name" className="caption-4 text-slate-300 block">
              Full name
            </label>
            <input
              id="reg-name"
              type="text"
              required
              placeholder="e.g. Siddharth Verma"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-xl bg-white/[0.04] border border-white/12 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-teal-300/50"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="reg-email" className="caption-4 text-slate-300 block">
              Email address
            </label>
            <input
              id="reg-email"
              type="email"
              required
              placeholder="name@organization.org"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-xl bg-white/[0.04] border border-white/12 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-teal-300/50"
            />
          </div>

          {!isDemoMode && (
            <div className="space-y-1.5">
              <label htmlFor="reg-password" className="caption-4 text-slate-300 block">
                Password (minimum 8 characters)
              </label>
              <input
                id="reg-password"
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-xl bg-white/[0.04] border border-white/12 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-teal-300/50"
              />
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="reg-org" className="caption-4 text-slate-300 block">
              Organization
            </label>
            <input
              id="reg-org"
              type="text"
              value={organization}
              onChange={(e) => setOrganization(e.target.value)}
              className="w-full rounded-xl bg-white/[0.04] border border-white/12 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-teal-300/50"
            />
          </div>

          {isDemoMode && (
            <div className="space-y-1.5">
              <label htmlFor="reg-role" className="caption-4 text-slate-300 block">
                Assigned role (Demo)
              </label>
              <select
                id="reg-role"
                value={role}
                onChange={(e) => setRole(e.target.value as UserRole)}
                className="w-full rounded-xl bg-[#07111e] border border-white/12 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-teal-300/50"
              >
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_METADATA[r].label}
                  </option>
                ))}
              </select>
              <p className="caption-5 text-slate-400">
                {ROLE_METADATA[role].description}
              </p>
            </div>
          )}

          {error && <p className="caption-4 text-red-400">{error}</p>}

          <button
            type="submit"
            disabled={submitting}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 bg-teal-400/20 border border-teal-300/40 text-teal-50 hover:bg-teal-400/30 disabled:opacity-60 button-sm transition-colors"
          >
            <span>
              {submitting
                ? 'Creating Account...'
                : isDemoMode
                  ? 'Create Demo Profile & Continue'
                  : 'Create Verified Account'}
            </span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </form>
      )}

      <div className="pt-2 border-t border-white/10 flex items-center justify-between caption-5 text-slate-400">
        <span>Already have an account?</span>
        <Link to="/login" className="text-teal-300 hover:text-teal-200">
          Back to login
        </Link>
      </div>
    </AuthLayout>
  );
}

export function ForgotPasswordPage() {
  const { requestPasswordReset, isDemoMode } = useAuth();
  const [email, setEmail] = useState(
    isDemoMode ? DEMO_USERS_BY_ROLE.administrator.email : ''
  );
  const [resultMessage, setResultMessage] = useState('');
  const [error, setError] = useState('');

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    setError('');
    try {
      const res = await requestPasswordReset(email);
      setResultMessage(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send reset request.');
    }
  };

  return (
    <AuthLayout
      title="Reset password"
      subtitle={
        isDemoMode
          ? 'Simulated credential recovery workflow for the demo authentication adapter.'
          : 'Request a Supabase password recovery link for your registered email.'
      }
    >
      {resultMessage ? (
        <div className="rounded-xl bg-teal-400/10 border border-teal-300/30 p-4 space-y-3">
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="w-5 h-5 text-teal-300 shrink-0 mt-0.5" />
            <p className="body-6 text-slate-200">{resultMessage}</p>
          </div>
          <Link
            to="/login"
            className="inline-flex items-center gap-1.5 caption-3 text-teal-200 hover:text-white"
          >
            <span>Return to sign in</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="reset-email" className="caption-4 text-slate-300 block">
              Registered email address
            </label>
            <input
              id="reset-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-xl bg-white/[0.04] border border-white/12 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-teal-300/50"
            />
          </div>

          <div className="flex items-start gap-2 caption-5 text-slate-400">
            <Info className="w-4 h-4 shrink-0 mt-0.5 text-slate-500" />
            <span>
              {isDemoMode
                ? 'In production mode, this triggers real recovery emails via FastAPI & Supabase Auth.'
                : 'Recovery emails are delivered securely by your Supabase Auth project.'}
            </span>
          </div>

          {error && <p className="caption-4 text-red-400">{error}</p>}

          <button
            type="submit"
            className="w-full rounded-xl px-4 py-2.5 bg-teal-400/20 border border-teal-300/40 text-teal-50 hover:bg-teal-400/30 button-sm transition-colors"
          >
            {isDemoMode ? 'Simulate Recovery Email' : 'Send Recovery Email'}
          </button>
        </form>
      )}

      <div className="pt-2 border-t border-white/10 text-right">
        <Link to="/login" className="caption-5 text-teal-300 hover:text-teal-200">
          Back to sign in
        </Link>
      </div>
    </AuthLayout>
  );
}
