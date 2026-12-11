import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { DemoUser, UserRole } from '../types/roadpulse';
import { authService, type RegisterOutcome } from '../services/authService';

interface AuthContextValue {
  user: DemoUser | null;
  isDemoMode: boolean;
  canSwitchRole: boolean;
  login: (email: string, password: string, role?: UserRole) => Promise<DemoUser>;
  register: (input: {
    name: string;
    email: string;
    password?: string;
    organization: string;
    role: UserRole;
  }) => Promise<RegisterOutcome>;
  requestPasswordReset: (email: string) => Promise<{ ok: boolean; message: string }>;
  switchRole: (role: UserRole) => void;
  updateProfile: (
    patch: Partial<Pick<DemoUser, 'name' | 'email' | 'organization' | 'department'>>
  ) => Promise<void>;
  listUsers: () => Promise<DemoUser[]>;
  adminUpdateUserRole: (userId: string, role: UserRole) => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<DemoUser | null>(() =>
    authService.getCurrentUser()
  );

  const login = useCallback(
    async (email: string, password: string, role?: UserRole) => {
      const next = await authService.login(email, password, role);
      setUser(next);
      return next;
    },
    []
  );

  const register = useCallback(
    async (input: {
      name: string;
      email: string;
      password?: string;
      organization: string;
      role: UserRole;
    }) => {
      const outcome = await authService.register(input);
      if (outcome.user) {
        setUser(outcome.user);
      }
      return outcome;
    },
    []
  );

  const requestPasswordReset = useCallback((email: string) => {
    return authService.requestPasswordReset(email);
  }, []);

  const switchRole = useCallback((role: UserRole) => {
    if (!authService.canSwitchRole) return;
    const next = authService.switchRole(role);
    setUser(next);
  }, []);

  const updateProfile = useCallback(
    async (
      patch: Partial<
        Pick<DemoUser, 'name' | 'email' | 'organization' | 'department'>
      >
    ) => {
      const next = await authService.updateProfile(patch);
      if (next) setUser(next);
    },
    []
  );

  const listUsers = useCallback(async () => {
    if (!authService.listUsers) return [];
    return authService.listUsers();
  }, []);

  const adminUpdateUserRole = useCallback(async (userId: string, role: UserRole) => {
    if (!authService.adminUpdateUserRole) {
      throw new Error('Admin user role management requires backend mode.');
    }
    await authService.adminUpdateUserRole(userId, role);
  }, []);

  const logout = useCallback(() => {
    authService.logout();
    setUser(null);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isDemoMode: authService.isDemoMode,
      canSwitchRole: authService.canSwitchRole,
      login,
      register,
      requestPasswordReset,
      switchRole,
      updateProfile,
      listUsers,
      adminUpdateUserRole,
      logout,
    }),
    [
      user,
      login,
      register,
      requestPasswordReset,
      switchRole,
      updateProfile,
      listUsers,
      adminUpdateUserRole,
      logout,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}
