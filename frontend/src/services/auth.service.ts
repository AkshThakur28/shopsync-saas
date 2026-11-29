import { sampleState } from '../data/sampleData';
import type {
  AuthSession,
  BusinessWorkspace,
  DataMode,
  LoginPayload,
  RegisterPayload,
  User,
  UserRole,
} from '../types';
import { apiClient } from './api';
import { isSessionPersistent, setAccessToken } from './config';

interface BackendTenantBrief {
  id: string;
  name: string;
  slug: string;
  status: string;
}

interface BackendUserBrief {
  id: string;
  email: string;
  full_name: string;
}

export interface BackendTokenResponse {
  access_token: string;
  token_type: string;
  expires_in: number;
  user: BackendUserBrief;
  tenant: BackendTenantBrief;
  role: UserRole;
}

interface BackendUserProfileResponse {
  id: string;
  email: string;
  full_name: string;
  is_active: boolean;
  created_at: string;
  active_tenant?: BackendTenantBrief | null;
  active_role?: UserRole | null;
  memberships?: Array<{
    tenant: BackendTenantBrief;
    role: UserRole;
    joined_at: string;
  }>;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function mapUserProfileToSession(res: BackendUserProfileResponse): AuthSession {
  const activeRole: UserRole = res.active_role || (res.memberships?.[0]?.role ?? 'MEMBER');

  const user: User = {
    id: res.id,
    fullName: res.full_name,
    email: res.email,
    role: activeRole,
    jobTitle:
      activeRole === 'OWNER'
        ? 'Founder & Workspace Owner'
        : activeRole === 'ADMIN'
          ? 'Administrator'
          : 'Team Member',
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    twoFactorEnabled: false,
    lastLoginAt: new Date().toISOString(),
  };

  const activeTenant = res.active_tenant || res.memberships?.[0]?.tenant;
  const primaryBusiness: BusinessWorkspace = activeTenant
    ? {
        id: activeTenant.id,
        name: activeTenant.name,
        slug: activeTenant.slug,
        plan: 'Growth Multi-Store',
        currency: 'USD',
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
        contactEmail: res.email,
        createdAt: res.created_at || new Date().toISOString(),
        isSample: false,
      }
    : {
        id: 'tenant-default',
        name: 'My Workspace',
        slug: 'my-workspace',
        plan: 'Growth Multi-Store',
        currency: 'USD',
        timezone: 'UTC',
        contactEmail: res.email,
        createdAt: new Date().toISOString(),
        isSample: false,
      };

  const allWorkspaces: BusinessWorkspace[] =
    res.memberships && res.memberships.length > 0
      ? res.memberships.map((m) => ({
          id: m.tenant.id,
          name: m.tenant.name,
          slug: m.tenant.slug,
          plan: 'Growth Multi-Store',
          currency: 'USD',
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
          contactEmail: res.email,
          createdAt: m.joined_at,
          isSample: false,
        }))
      : [primaryBusiness];

  return {
    user,
    business: primaryBusiness,
    workspaces: allWorkspaces,
    mode: 'api',
  };
}

export const authService = {
  async login(payload: LoginPayload, mode: DataMode): Promise<AuthSession> {
    if (mode === 'sample') {
      await delay(220);
      const workspace =
        sampleState.workspaces.find((w) => w.id === sampleState.activeWorkspaceId) ||
        sampleState.workspaces[0];
      const user: User = {
        ...sampleState.user,
        email: payload.email.trim().toLowerCase(),
        lastLoginAt: new Date().toISOString(),
      };
      sampleState.user = user;
      return {
        user,
        business: workspace,
        workspaces: sampleState.workspaces,
        mode: 'sample',
      };
    }

    const res = await apiClient.post<BackendTokenResponse>(
      '/auth/login',
      {
        email: payload.email.trim().toLowerCase(),
        password: payload.password,
      },
      { skipAuth: true }
    );

    // /auth/me returns every workspace the user belongs to; the login body has one.
    return this.adoptToken(res, payload.rememberMe);
  },

  async register(payload: RegisterPayload, mode: DataMode): Promise<AuthSession> {
    if (mode === 'sample') {
      await delay(260);
      const newWorkspace: BusinessWorkspace = {
        id: `ws_sample_${Date.now()}`,
        name: `${payload.businessName.trim()} (Sample)`,
        slug: payload.businessName
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, ''),
        plan: 'Growth Multi-Store',
        currency: 'USD',
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
        contactEmail: payload.email.trim().toLowerCase(),
        createdAt: new Date().toISOString(),
        isSample: true,
      };
      const newUser: User = {
        id: `usr_sample_${Date.now()}`,
        fullName: payload.fullName.trim(),
        email: payload.email.trim().toLowerCase(),
        role: 'OWNER',
        jobTitle: 'Founder & Workspace Owner',
        timezone: newWorkspace.timezone,
        twoFactorEnabled: false,
        lastLoginAt: new Date().toISOString(),
      };
      sampleState.user = newUser;
      sampleState.workspaces = [newWorkspace, ...sampleState.workspaces];
      sampleState.activeWorkspaceId = newWorkspace.id;
      return {
        user: newUser,
        business: newWorkspace,
        workspaces: sampleState.workspaces,
        mode: 'sample',
      };
    }

    const res = await apiClient.post<BackendTokenResponse>(
      '/auth/register',
      {
        business_name: payload.businessName.trim(),
        full_name: payload.fullName.trim(),
        email: payload.email.trim().toLowerCase(),
        password: payload.password,
      },
      { skipAuth: true }
    );

    return this.adoptToken(res, true);
  },

  /** Starts a session from a token the backend has already issued. */
  async adoptToken(res: BackendTokenResponse, rememberMe: boolean): Promise<AuthSession> {
    setAccessToken(res.access_token, rememberMe);
    return this.getCurrentSession('api');
  },

  /** Exchanges the current token for one scoped to another of the user's tenants. */
  async switchTenant(tenantId: string): Promise<AuthSession> {
    const res = await apiClient.post<BackendTokenResponse>('/auth/switch-tenant', {
      tenant_id: tenantId,
    });
    return this.adoptToken(res, isSessionPersistent());
  },

  async getCurrentSession(mode: DataMode): Promise<AuthSession> {
    if (mode === 'sample') {
      const workspace =
        sampleState.workspaces.find((w) => w.id === sampleState.activeWorkspaceId) ||
        sampleState.workspaces[0];
      return {
        user: sampleState.user,
        business: workspace,
        workspaces: sampleState.workspaces,
        mode: 'sample',
      };
    }

    const res = await apiClient.get<BackendUserProfileResponse>('/auth/me');
    return mapUserProfileToSession(res);
  },

  async logout(mode: DataMode): Promise<void> {
    if (mode === 'api') {
      try {
        await apiClient.post('/auth/logout');
      } catch {
        // Always clear client credentials even if server session was already expired
      }
    }
    setAccessToken(null);
  },
};
