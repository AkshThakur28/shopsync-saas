import { sampleState } from '../data/sampleData';
import type {
  AcceptInvitationPayload,
  BusinessWorkspace,
  CreateMemberPayload,
  DataMode,
  InvitationDetails,
  SendInvitationPayload,
  TeamMember,
  UpdateMemberPayload,
  UpdateProfilePayload,
  User,
  UserRole,
} from '../types';
import { ApiError, apiClient } from './api';
import type { BackendTokenResponse } from './auth.service';

interface BackendTenantMemberResponse {
  membership_id: string;
  user_id: string;
  email: string;
  full_name: string;
  role: UserRole;
  is_active: boolean;
  joined_at: string;
}

interface BackendUserProfileResponse {
  id: string;
  email: string;
  full_name: string;
  is_active: boolean;
  created_at: string;
  active_role?: UserRole;
  active_tenant?: {
    id: string;
    name: string;
    slug: string;
    status: string;
  };
}

interface BackendInvitationDetails {
  id: string;
  email: string;
  role: UserRole;
  tenant_id: string;
  tenant_name: string;
  expires_at: string;
  is_expired: boolean;
  account_exists: boolean;
}

function mapBackendMember(m: BackendTenantMemberResponse): TeamMember {
  return {
    id: m.user_id,
    fullName: m.full_name,
    email: m.email,
    role: m.role,
    status: m.is_active ? 'ACTIVE' : 'SUSPENDED',
    joinedAt: m.joined_at,
    lastActiveAt: null,
  };
}

function mapBackendUserProfile(p: BackendUserProfileResponse): User {
  return {
    id: p.id,
    fullName: p.full_name,
    email: p.email,
    role: p.active_role || 'MEMBER',
    lastLoginAt: new Date().toISOString(),
  };
}

export const usersService = {
  async listMembers(mode: DataMode): Promise<TeamMember[]> {
    if (mode === 'sample') {
      return [...sampleState.team];
    }
    const res = await apiClient.get<BackendTenantMemberResponse[]>('/tenants/members');
    return res.map(mapBackendMember);
  },

  async createMember(payload: CreateMemberPayload, mode: DataMode): Promise<TeamMember> {
    if (mode === 'sample') {
      const created: TeamMember = {
        id: `usr_sample_${Date.now()}`,
        fullName: payload.fullName.trim(),
        email: payload.email.trim().toLowerCase(),
        role: payload.role,
        status: 'ACTIVE',
        joinedAt: new Date().toISOString(),
        lastActiveAt: null,
      };
      sampleState.team = [...sampleState.team, created];
      return created;
    }
    const res = await apiClient.post<BackendTenantMemberResponse>('/tenants/members', {
      full_name: payload.fullName.trim(),
      email: payload.email.trim().toLowerCase(),
      password: payload.password,
      role: payload.role,
    });
    return mapBackendMember(res);
  },

  async updateMember(
    memberId: string,
    payload: UpdateMemberPayload,
    mode: DataMode
  ): Promise<TeamMember> {
    if (mode === 'sample') {
      const member = sampleState.team.find((m) => m.id === memberId);
      if (!member) {
        throw new Error('Team member not found.');
      }
      if (payload.fullName) member.fullName = payload.fullName.trim();
      if (payload.email) member.email = payload.email.trim().toLowerCase();
      if (payload.role) member.role = payload.role;
      return { ...member };
    }
    const res = await apiClient.patch<BackendTenantMemberResponse>(
      `/tenants/members/${encodeURIComponent(memberId)}`,
      {
        full_name: payload.fullName ? payload.fullName.trim() : undefined,
        email: payload.email ? payload.email.trim().toLowerCase() : undefined,
        role: payload.role,
        password: payload.password ? payload.password : undefined,
      }
    );
    return mapBackendMember(res);
  },

  async sendEmailInvitation(payload: SendInvitationPayload, mode: DataMode): Promise<void> {
    if (mode === 'sample') {
      const created: TeamMember = {
        id: `usr_sample_inv_${Date.now()}`,
        fullName: payload.email.split('@')[0],
        email: payload.email.trim().toLowerCase(),
        role: payload.role,
        status: 'INVITED',
        joinedAt: new Date().toISOString(),
        lastActiveAt: null,
      };
      sampleState.team = [...sampleState.team, created];
      return;
    }
    await apiClient.post('/tenants/invitations/send', {
      email: payload.email.trim().toLowerCase(),
      role: payload.role,
    });
  },

  async getInvitationDetails(token: string): Promise<InvitationDetails> {
    const res = await apiClient.get<BackendInvitationDetails>(`/auth/invitations/${encodeURIComponent(token)}`, { skipAuth: true });
    return {
      id: res.id,
      email: res.email,
      role: res.role,
      tenantId: res.tenant_id,
      tenantName: res.tenant_name,
      expiresAt: res.expires_at,
      isExpired: res.is_expired,
      accountExists: Boolean(res.account_exists),
    };
  },

  async acceptInvitation(payload: AcceptInvitationPayload): Promise<BackendTokenResponse> {
    return apiClient.post<BackendTokenResponse>(
      '/auth/invitations/accept',
      {
        token: payload.token,
        full_name: payload.fullName.trim(),
        password: payload.password,
      },
      { skipAuth: true }
    );
  },

  async updateMemberRole(
    memberId: string,
    role: UserRole,
    mode: DataMode
  ): Promise<TeamMember> {
    if (mode === 'sample') {
      const member = sampleState.team.find((m) => m.id === memberId);
      if (!member) {
        throw new Error('Team member not found.');
      }
      member.role = role;
      return { ...member };
    }
    const res = await apiClient.patch<BackendTenantMemberResponse>(
      `/tenants/members/${encodeURIComponent(memberId)}/role`,
      { role }
    );
    return mapBackendMember(res);
  },

  async removeMember(memberId: string, mode: DataMode): Promise<void> {
    if (mode === 'sample') {
      sampleState.team = sampleState.team.filter((m) => m.id !== memberId);
      return;
    }
    await apiClient.delete(`/tenants/members/${encodeURIComponent(memberId)}`);
  },

  async updateBusinessSettings(
    updates: Partial<Pick<BusinessWorkspace, 'name' | 'currency' | 'timezone' | 'contactEmail' | 'website'>>,
    mode: DataMode
  ): Promise<BusinessWorkspace> {
    if (mode === 'sample') {
      const idx = sampleState.workspaces.findIndex(
        (w) => w.id === sampleState.activeWorkspaceId
      );
      if (idx >= 0) {
        sampleState.workspaces[idx] = {
          ...sampleState.workspaces[idx],
          ...updates,
        };
        return { ...sampleState.workspaces[idx] };
      }
      throw new Error('Workspace not found.');
    }
    throw new ApiError({
      status: 501,
      message: 'Workspace settings update is not supported in the current backend version.',
      code: 'NOT_IMPLEMENTED',
    });
  },

  async updateProfile(
    updates: UpdateProfilePayload,
    mode: DataMode
  ): Promise<User> {
    if (mode === 'sample') {
      sampleState.user = {
        ...sampleState.user,
        fullName: updates.fullName || sampleState.user.fullName,
        email: updates.email || sampleState.user.email,
        jobTitle: updates.jobTitle || sampleState.user.jobTitle,
        timezone: updates.timezone || sampleState.user.timezone,
      };
      const teamMember = sampleState.team.find((m) => m.id === sampleState.user.id);
      if (teamMember && updates.fullName) {
        teamMember.fullName = updates.fullName;
      }
      if (teamMember && updates.email) {
        teamMember.email = updates.email;
      }
      return { ...sampleState.user };
    }
    const res = await apiClient.patch<BackendUserProfileResponse>('/users/me', {
      full_name: updates.fullName ? updates.fullName.trim() : undefined,
      email: updates.email ? updates.email.trim().toLowerCase() : undefined,
      current_password: updates.currentPassword ? updates.currentPassword : undefined,
      new_password: updates.newPassword ? updates.newPassword : undefined,
    });
    return mapBackendUserProfile(res);
  },
};
