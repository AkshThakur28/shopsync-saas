import type { UserRole } from '../types';

export interface RoleCapabilities {
  canInviteMembers: boolean;
  canManageRoles: boolean;
  canRemoveMembers: boolean;
  canConnectStores: boolean;
  canDisconnectStores: boolean;
  canTriggerSync: boolean;
  canEditBusinessSettings: boolean;
}

export function getRoleCapabilities(role: UserRole): RoleCapabilities {
  switch (role) {
    case 'OWNER':
      return {
        canInviteMembers: true,
        canManageRoles: true,
        canRemoveMembers: true,
        canConnectStores: true,
        canDisconnectStores: true,
        canTriggerSync: true,
        canEditBusinessSettings: true,
      };
    case 'ADMIN':
      return {
        canInviteMembers: true,
        canManageRoles: false,
        canRemoveMembers: true,
        canConnectStores: true,
        canDisconnectStores: true,
        canTriggerSync: true,
        canEditBusinessSettings: true,
      };
    case 'MEMBER':
    default:
      return {
        canInviteMembers: false,
        canManageRoles: false,
        canRemoveMembers: false,
        canConnectStores: false,
        canDisconnectStores: false,
        canTriggerSync: false,
        canEditBusinessSettings: false,
      };
  }
}

/**
 * Determines whether the actor can change a target member's role.
 * Only the workspace OWNER can update member roles.
 * Users cannot change their own role, and nobody can change another OWNER's role.
 */
export function canChangeMemberRole(
  actorRole: UserRole,
  actorId: string,
  targetRole: UserRole,
  targetId: string
): boolean {
  if (actorId === targetId || targetRole === 'OWNER') return false;
  return actorRole === 'OWNER';
}

/**
 * Determines whether the actor can edit a target member's account:
 * OWNER edits ADMIN and MEMBER, ADMIN edits MEMBER. Mirrors the backend rules.
 */
export function canEditMember(
  actorRole: UserRole,
  actorId: string,
  targetRole: UserRole,
  targetId: string
): boolean {
  return canRemoveTargetMember(actorRole, actorId, targetRole, targetId);
}

/** Roles the actor may give to a new member, per creation method. */
export function getGrantableRoles(actorRole: UserRole, method: 'create' | 'invite'): UserRole[] {
  if (actorRole === 'OWNER') {
    return method === 'invite' ? ['OWNER', 'ADMIN', 'MEMBER'] : ['ADMIN', 'MEMBER'];
  }
  return actorRole === 'ADMIN' ? ['MEMBER'] : [];
}

export function getAssignableRoles(actorRole: UserRole): UserRole[] {
  if (actorRole === 'OWNER') return ['OWNER', 'ADMIN', 'MEMBER'];
  return [];
}

/**
 * Determines whether an actor can remove a target member:
 * - OWNER can remove ADMIN and MEMBER.
 * - ADMIN can remove MEMBER only.
 * - MEMBER cannot remove anyone.
 * - Nobody can remove an OWNER or themselves.
 */
export function canRemoveTargetMember(
  actorRole: UserRole,
  actorId: string,
  targetRole: UserRole,
  targetId: string
): boolean {
  if (actorId === targetId) return false;
  if (targetRole === 'OWNER') return false;
  if (actorRole === 'OWNER') return true;
  if (actorRole === 'ADMIN') return targetRole === 'MEMBER';
  return false;
}
