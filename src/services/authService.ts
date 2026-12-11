import type { DemoUser, UserRole } from '../types/roadpulse';
import {
  apiFetch,
  clearAccessToken,
  isBackendConfigured,
  setAccessToken,
} from './apiClient';

const AUTH_STORAGE_KEY = 'roadpulse-demo-auth-user-v1';

export const ROLE_METADATA: Record<
  UserRole,
  { label: string; description: string; permissions: string[] }
> = {
  administrator: {
    label: 'Administrator',
    description: 'Full access to imports, incident verification, devices, surveys, maintenance, and settings.',
    permissions: ['Import & delete datasets', 'Verify/merge incidents', 'Manage IoT devices', 'Approve maintenance & reports'],
  },
  'field-operator': {
    label: 'Field operator',
    description: 'Manage inspection surveys, operate telemetry simulators, and upload field survey logs.',
    permissions: ['Create & run surveys', 'Upload CSV/JSON survey logs', 'Run device telemetry simulator', 'Log manual incidents'],
  },
  'maintenance-engineer': {
    label: 'Maintenance engineer',
    description: 'Review predictive risk priorities, schedule repairs, upload before/after evidence, and verify work.',
    permissions: ['Create & schedule work orders', 'Update repair progress & costs', 'Verify completed maintenance', 'Generate maintenance reports'],
  },
  viewer: {
    label: 'Viewer',
    description: 'Read-only access across the 3D digital twin, analytics dashboards, road inventory, and reports.',
    permissions: ['Explore 3D Digital Twin', 'Inspect road health & analytics', 'Review predictive projections', 'Export read-only reports'],
  },
};

export const DEMO_USERS_BY_ROLE: Record<UserRole, DemoUser> = {
  administrator: {
    id: 'usr-admin-01',
    name: 'Ananya Sharma',
    email: 'ananya.sharma@roadpulse.demo',
    role: 'administrator',
    organization: 'Bengaluru Urban Mobility Cell (Demo)',
    department: 'Smart Road Infrastructure',
    avatarInitials: 'AS',
    lastLoginAt: new Date().toISOString(),
  },
  'field-operator': {
    id: 'usr-field-02',
    name: 'Rohan Kulkarni',
    email: 'rohan.kulkarni@roadpulse.demo',
    role: 'field-operator',
    organization: 'RR Nagar Field Inspection Unit (Demo)',
    department: 'Mobile Survey Operations',
    avatarInitials: 'RK',
    lastLoginAt: new Date().toISOString(),
  },
  'maintenance-engineer': {
    id: 'usr-maint-03',
    name: 'Priya Menon',
    email: 'priya.menon@roadpulse.demo',
    role: 'maintenance-engineer',
    organization: 'South-West Zone Civil Works (Demo)',
    department: 'Pavement Rehabilitation',
    avatarInitials: 'PM',
    lastLoginAt: new Date().toISOString(),
  },
  viewer: {
    id: 'usr-view-04',
    name: 'Karthik Rao',
    email: 'karthik.rao@roadpulse.demo',
    role: 'viewer',
    organization: 'Civic Planning Advisory (Demo)',
    department: 'Urban Analytics',
    avatarInitials: 'KR',
    lastLoginAt: new Date().toISOString(),
  },
};

export interface RegisterOutcome {
  user: DemoUser | null;
  requiresEmailVerification: boolean;
  message?: string;
}

/**
 * Pluggable authentication adapter interface supporting both local Demo Mode
 * and production Supabase Auth + FastAPI server-verified RBAC.
 */
export interface AuthServiceAdapter {
  readonly isDemoMode: boolean;
  readonly canSwitchRole: boolean;
  getCurrentUser(): DemoUser | null;
  login(email: string, password: string, role?: UserRole): Promise<DemoUser>;
  register(input: {
    name: string;
    email: string;
    password?: string;
    organization: string;
    role: UserRole;
  }): Promise<RegisterOutcome>;
  requestPasswordReset(email: string): Promise<{ ok: boolean; message: string }>;
  switchRole(role: UserRole): DemoUser;
  updateProfile(patch: Partial<Pick<DemoUser, 'name' | 'email' | 'organization' | 'department'>>): Promise<DemoUser | null>;
  listUsers?(): Promise<DemoUser[]>;
  adminUpdateUserRole?(userId: string, role: UserRole): Promise<{ ok: boolean; userId: string; role: UserRole }>;
  logout(): void;
}

export class DemoAuthService implements AuthServiceAdapter {
  readonly isDemoMode = true;
  readonly canSwitchRole = true;

  getCurrentUser(): DemoUser | null {
    if (typeof window === 'undefined') return DEMO_USERS_BY_ROLE.administrator;
    try {
      const raw = window.localStorage.getItem(AUTH_STORAGE_KEY);
      if (!raw) return DEMO_USERS_BY_ROLE.administrator;
      return JSON.parse(raw) as DemoUser;
    } catch {
      return DEMO_USERS_BY_ROLE.administrator;
    }
  }

  private persist(user: DemoUser | null) {
    if (typeof window === 'undefined') return;
    try {
      if (user) {
        window.localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(user));
      } else {
        window.localStorage.removeItem(AUTH_STORAGE_KEY);
      }
    } catch {
      // ignore storage quota failures
    }
  }

  async login(email: string, _password: string, role?: UserRole): Promise<DemoUser> {
    const cleanEmail = email.trim().toLowerCase();
    const presetMatch = Object.values(DEMO_USERS_BY_ROLE).find(
      (u) => u.email.toLowerCase() === cleanEmail
    );
    const chosenRole = role ?? presetMatch?.role ?? 'administrator';
    const base = DEMO_USERS_BY_ROLE[chosenRole];
    const user: DemoUser = {
      ...base,
      email: cleanEmail || base.email,
      lastLoginAt: new Date().toISOString(),
    };
    this.persist(user);
    return user;
  }

  async register(input: {
    name: string;
    email: string;
    password?: string;
    organization: string;
    role: UserRole;
  }): Promise<RegisterOutcome> {
    const initials = input.name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() ?? '')
      .join('') || 'RP';
    const user: DemoUser = {
      id: `usr-demo-${Date.now().toString(36)}`,
      name: input.name.trim(),
      email: input.email.trim().toLowerCase(),
      role: input.role,
      organization: input.organization.trim() || 'RoadPulse Demo Workspace',
      department: ROLE_METADATA[input.role].label,
      avatarInitials: initials,
      lastLoginAt: new Date().toISOString(),
    };
    this.persist(user);
    return { user, requiresEmailVerification: false };
  }

  async requestPasswordReset(email: string) {
    return {
      ok: true,
      message: `Demo mode: simulated password recovery instructions prepared for ${email.trim()}. No email is sent in local prototype mode.`,
    };
  }

  switchRole(role: UserRole): DemoUser {
    const next = {
      ...DEMO_USERS_BY_ROLE[role],
      lastLoginAt: new Date().toISOString(),
    };
    this.persist(next);
    return next;
  }

  async updateProfile(
    patch: Partial<Pick<DemoUser, 'name' | 'email' | 'organization' | 'department'>>
  ): Promise<DemoUser | null> {
    const current = this.getCurrentUser();
    if (!current) return null;
    const nextName = patch.name?.trim() || current.name;
    const initials =
      nextName
        .split(/\s+/)
        .slice(0, 2)
        .map((p) => p[0]?.toUpperCase() ?? '')
        .join('') || current.avatarInitials;
    const updated: DemoUser = {
      ...current,
      ...patch,
      name: nextName,
      avatarInitials: initials,
    };
    this.persist(updated);
    return updated;
  }

  logout() {
    this.persist(null);
  }
}

/**
 * Production AuthServiceAdapter backed by Python FastAPI + Supabase Auth + PostgreSQL RBAC.
 * Keeps JWT strictly in memory (never localStorage) and disables client-side role switching.
 */
export class BackendAuthService implements AuthServiceAdapter {
  readonly isDemoMode = false;
  readonly canSwitchRole = false;
  private currentUser: DemoUser | null = null;
  private customBaseUrl?: string;

  constructor(baseUrl?: string) {
    this.customBaseUrl = baseUrl;
  }

  getCurrentUser(): DemoUser | null {
    return this.currentUser;
  }

  async login(email: string, password: string): Promise<DemoUser> {
    const data = await apiFetch<{
      accessToken?: string;
      user: DemoUser;
    }>('/api/auth/login', {
      baseUrl: this.customBaseUrl,
      method: 'POST',
      body: JSON.stringify({ email: email.trim().toLowerCase(), password }),
    });
    if (data.accessToken) {
      setAccessToken(data.accessToken);
    }
    this.currentUser = data.user;
    return data.user;
  }

  async register(input: {
    name: string;
    email: string;
    password?: string;
    organization: string;
    role: UserRole;
  }): Promise<RegisterOutcome> {
    const pwd = input.password?.trim() ?? '';
    if (pwd.length < 8) {
      throw new Error('Password must be at least 8 characters long.');
    }
    const data = await apiFetch<{
      ok: boolean;
      requiresEmailVerification: boolean;
      message: string;
    }>('/api/auth/register', {
      baseUrl: this.customBaseUrl,
      method: 'POST',
      body: JSON.stringify({
        name: input.name.trim(),
        email: input.email.trim().toLowerCase(),
        password: pwd,
        organization: input.organization.trim(),
      }),
    });
    return {
      user: null,
      requiresEmailVerification: data.requiresEmailVerification ?? true,
      message: data.message,
    };
  }

  async requestPasswordReset(email: string): Promise<{ ok: boolean; message: string }> {
    return apiFetch<{ ok: boolean; message: string }>('/api/auth/reset-password', {
      baseUrl: this.customBaseUrl,
      method: 'POST',
      body: JSON.stringify({ email: email.trim().toLowerCase() }),
    });
  }

  switchRole(_role: UserRole): DemoUser {
    throw new Error(
      'Client-side role switching is disabled in production mode. Only an Administrator can update user roles via /api/admin/users.'
    );
  }

  async updateProfile(
    patch: Partial<Pick<DemoUser, 'name' | 'email' | 'organization' | 'department'>>
  ): Promise<DemoUser | null> {
    const updated = await apiFetch<DemoUser>('/api/auth/me', {
      baseUrl: this.customBaseUrl,
      method: 'PATCH',
      body: JSON.stringify({
        name: patch.name,
        department: patch.department,
      }),
    });
    this.currentUser = updated;
    return updated;
  }

  async listUsers(): Promise<DemoUser[]> {
    const res = await apiFetch<{ users: DemoUser[] }>('/api/admin/users', {
      baseUrl: this.customBaseUrl,
      method: 'GET',
    });
    return res.users ?? [];
  }

  async adminUpdateUserRole(
    userId: string,
    role: UserRole
  ): Promise<{ ok: boolean; userId: string; role: UserRole }> {
    return apiFetch<{ ok: boolean; userId: string; role: UserRole }>(
      `/api/admin/users/${encodeURIComponent(userId)}/role`,
      {
        baseUrl: this.customBaseUrl,
        method: 'PATCH',
        body: JSON.stringify({ role }),
      }
    );
  }

  logout(): void {
    clearAccessToken();
    this.currentUser = null;
  }
}

export const authService: AuthServiceAdapter = isBackendConfigured()
  ? new BackendAuthService()
  : new DemoAuthService();
