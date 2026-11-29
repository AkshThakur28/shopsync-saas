import React, { useState } from 'react';
import { Edit, Mail, Shield, Trash2, UserPlus, UsersRound } from 'lucide-react';
import { EmptyState, ErrorState, TableSkeleton } from '../components/DataStates';
import { Modal } from '../components/Modal';
import { StatusLabel } from '../components/StatusLabel';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { useAsyncData } from '../hooks/useAsyncData';
import { usersService } from '../services/users.service';
import type { TeamMember, UserRole } from '../types';
import { formatDateShort, formatRelativeTime, getInitials } from '../utils/format';
import {
  canChangeMemberRole,
  canEditMember,
  canRemoveTargetMember,
  getAssignableRoles,
  getGrantableRoles,
  getRoleCapabilities,
} from '../utils/permissions';
import { isValidEmail } from '../utils/validation';

export function TeamPage() {
  const { user, dataMode, setDataMode } = useAuth();
  const { addToast } = useToast();

  const currentRole: UserRole = user?.role || 'MEMBER';
  const currentUserId = user?.id || '';
  const capabilities = getRoleCapabilities(currentRole);
  const assignableRoles = getAssignableRoles(currentRole);

  // Manual Add Member State
  const [addOpen, setAddOpen] = useState(false);
  const [addName, setAddName] = useState('');
  const [addEmail, setAddEmail] = useState('');
  const [addPassword, setAddPassword] = useState('');
  const [addRole, setAddRole] = useState<UserRole>('MEMBER');
  const [addError, setAddError] = useState<string | null>(null);
  const [isAdding, setIsAdding] = useState(false);

  // Email Invitation State
  const [inviteEmailOpen, setInviteEmailOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<UserRole>('MEMBER');
  const [inviteEmailError, setInviteEmailError] = useState<string | null>(null);
  const [isInvitingEmail, setIsInvitingEmail] = useState(false);

  // Edit Member State
  const [editTarget, setEditTarget] = useState<TeamMember | null>(null);
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editRole, setEditRole] = useState<UserRole>('MEMBER');
  const [editPassword, setEditPassword] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [isEditing, setIsEditing] = useState(false);

  // Remove Member State
  const [removeTarget, setRemoveTarget] = useState<TeamMember | null>(null);
  const [isRemoving, setIsRemoving] = useState(false);

  const { data: members, isLoading, error, reload } = useAsyncData(
    () => usersService.listMembers(dataMode),
    [dataMode]
  );

  const handleManualAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (addName.trim().length < 2) {
      setAddError('Enter the member’s full name (at least 2 characters).');
      return;
    }
    if (!isValidEmail(addEmail)) {
      setAddError('Enter a valid work email address.');
      return;
    }
    if (addPassword.length < 8) {
      setAddError('Password must be at least 8 characters long.');
      return;
    }
    setAddError(null);
    setIsAdding(true);
    try {
      await usersService.createMember(
        {
          fullName: addName.trim(),
          email: addEmail.trim(),
          password: addPassword,
          role: addRole,
        },
        dataMode
      );
      addToast({
        variant: 'success',
        title: 'Team member added',
        description: `${addName.trim()} (${addEmail.trim()}) was created as ${addRole}.`,
      });
      setAddName('');
      setAddEmail('');
      setAddPassword('');
      setAddRole('MEMBER');
      setAddOpen(false);
      await reload();
    } catch (err) {
      setAddError(err instanceof Error ? err.message : 'Unable to create team member.');
    } finally {
      setIsAdding(false);
    }
  };

  const handleSendEmailInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValidEmail(inviteEmail)) {
      setInviteEmailError('Enter a valid work email address.');
      return;
    }
    setInviteEmailError(null);
    setIsInvitingEmail(true);
    try {
      await usersService.sendEmailInvitation(
        { email: inviteEmail.trim(), role: inviteRole },
        dataMode
      );
      addToast({
        variant: 'success',
        title: 'Invitation delivered',
        description: `An email invitation was sent to ${inviteEmail.trim()} as ${inviteRole}.`,
      });
      setInviteEmail('');
      setInviteRole('MEMBER');
      setInviteEmailOpen(false);
      await reload();
    } catch (err) {
      setInviteEmailError(err instanceof Error ? err.message : 'Unable to send email invitation.');
    } finally {
      setIsInvitingEmail(false);
    }
  };

  const handleOpenEdit = (member: TeamMember) => {
    setEditTarget(member);
    setEditName(member.fullName);
    setEditEmail(member.email);
    setEditRole(member.role);
    setEditPassword('');
    setEditError(null);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;

    if (editName.trim().length < 2) {
      setEditError('Enter the member’s full name.');
      return;
    }
    if (!isValidEmail(editEmail)) {
      setEditError('Enter a valid work email address.');
      return;
    }
    if (editPassword && editPassword.length < 8) {
      setEditError('New password must be at least 8 characters long.');
      return;
    }

    setEditError(null);
    setIsEditing(true);
    try {
      await usersService.updateMember(
        editTarget.id,
        {
          fullName: editName.trim(),
          email: editEmail.trim(),
          role: editRole,
          password: editPassword || undefined,
        },
        dataMode
      );
      addToast({
        variant: 'success',
        title: 'Member updated',
        description: `Changes saved for ${editName.trim()}.`,
      });
      setEditTarget(null);
      await reload();
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Unable to update member.');
    } finally {
      setIsEditing(false);
    }
  };

  const handleRoleChangeDirect = async (member: TeamMember, nextRole: UserRole) => {
    try {
      await usersService.updateMemberRole(member.id, nextRole, dataMode);
      addToast({
        variant: 'success',
        title: 'Role updated',
        description: `${member.fullName} is now ${nextRole}.`,
      });
      await reload();
    } catch (err) {
      addToast({
        variant: 'error',
        title: 'Role update failed',
        description: err instanceof Error ? err.message : 'Permission denied.',
      });
    }
  };

  const handleRemove = async () => {
    if (!removeTarget) return;
    setIsRemoving(true);
    try {
      await usersService.removeMember(removeTarget.id, dataMode);
      addToast({
        variant: 'info',
        title: 'Member removed',
        description: `${removeTarget.fullName} (${removeTarget.email}) has been removed from this workspace.`,
      });
      setRemoveTarget(null);
      await reload();
    } catch (err) {
      addToast({
        variant: 'error',
        title: 'Unable to remove member',
        description: err instanceof Error ? err.message : 'Request failed.',
      });
    } finally {
      setIsRemoving(false);
    }
  };

  return (
    <div className="space-y-5 sm:space-y-6">
      <div className="flex flex-col justify-between gap-3.5 sm:flex-row sm:items-end sm:gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
            Team Members
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Manage workspace access across Owner, Admin, and Member roles.
          </p>
        </div>

        {capabilities.canInviteMembers && (
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <button
              type="button"
              onClick={() => {
                setAddError(null);
                setAddOpen(true);
              }}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-3.5 py-2 text-sm font-medium text-white transition-colors hover:bg-slate-800 whitespace-nowrap sm:w-auto"
            >
              <UserPlus className="h-4 w-4" aria-hidden="true" />
              Add member
            </button>
            <button
              type="button"
              onClick={() => {
                setInviteEmailError(null);
                setInviteEmailOpen(true);
              }}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap sm:w-auto"
            >
              <Mail className="h-4 w-4 text-slate-500" aria-hidden="true" />
              Invite by email
            </button>
          </div>
        )}
      </div>

      {/* Role Permissions Reference Strip */}
      <div className="grid grid-cols-1 divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white md:grid-cols-3 md:divide-x md:divide-y-0">
        <div className="p-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
            <Shield className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
            OWNER
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Store connections, synchronization, team management, and member role authority.
          </p>
        </div>
        <div className="p-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
            <Shield className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
            ADMIN
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Connect Shopify stores, run sync jobs, invite members, and manage member accounts.
          </p>
        </div>
        <div className="p-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
            <Shield className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
            MEMBER
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Inspect stores, products, orders, customers, and view synchronization activity.
          </p>
        </div>
      </div>

      {error ? (
        <ErrorState
          message={error}
          onRetry={reload}
          onSwitchToSample={dataMode === 'api' ? () => setDataMode('sample') : undefined}
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          {isLoading ? (
            <TableSkeleton rows={4} columns={5} />
          ) : !members || members.length === 0 ? (
            <EmptyState
              icon={<UsersRound className="h-5 w-5" />}
              title="No team members yet"
              description="Invite colleagues or manually add members to collaborate on Shopify store monitoring."
              actionLabel={capabilities.canInviteMembers ? 'Add member' : undefined}
              onAction={capabilities.canInviteMembers ? () => setAddOpen(true) : undefined}
            />
          ) : (
            <>
              {/* Mobile Card View */}
              <div className="divide-y divide-slate-100 md:hidden">
                {members.map((member) => {
                  const accountEditable = canEditMember(
                    currentRole,
                    currentUserId,
                    member.role,
                    member.id
                  );
                  const removable = canRemoveTargetMember(
                    currentRole,
                    currentUserId,
                    member.role,
                    member.id
                  );
                  return (
                    <div key={member.id} className="space-y-3 p-4 text-xs">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-3">
                          {member.avatarUrl ? (
                            <img
                              src={member.avatarUrl}
                              alt={member.fullName}
                              referrerPolicy="no-referrer"
                              className="h-9 w-9 shrink-0 rounded-full border border-slate-200 object-cover"
                            />
                          ) : (
                            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[11px] font-semibold text-slate-700">
                              {getInitials(member.fullName)}
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-slate-900">
                              {member.fullName}
                              {member.id === currentUserId && (
                                <span className="ml-1.5 text-[11px] font-normal text-slate-400">
                                  (You)
                                </span>
                              )}
                            </p>
                            <p className="truncate text-[11px] text-slate-500">{member.email}</p>
                          </div>
                        </div>
                        <div className="shrink-0">
                          <StatusLabel status={member.status} />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                        <span>Joined {formatDateShort(member.joinedAt)}</span>
                        <span>
                          Active {member.lastActiveAt ? formatRelativeTime(member.lastActiveAt) : '—'}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-2.5">
                        <span className="font-mono text-xs font-medium text-slate-700">
                          {member.role}
                        </span>

                        <div className="flex items-center gap-2">
                          {accountEditable && (
                            <button
                              type="button"
                              onClick={() => handleOpenEdit(member)}
                              aria-label={`Edit ${member.fullName}`}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:border-slate-300 hover:bg-slate-50 hover:text-slate-800"
                            >
                              <Edit className="h-3.5 w-3.5" aria-hidden="true" />
                              Edit
                            </button>
                          )}
                          {removable && (
                            <button
                              type="button"
                              onClick={() => setRemoveTarget(member)}
                              aria-label={`Remove ${member.fullName}`}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              Remove
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Tablet & Desktop Table */}
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50/70 text-slate-500">
                    <tr>
                      <th className="px-4 py-3 font-medium xl:px-5">Member</th>
                      <th className="px-3 py-3 font-medium">Role</th>
                      <th className="px-3 py-3 font-medium">Status</th>
                      <th className="hidden px-3 py-3 font-medium xl:table-cell">Joined</th>
                      <th className="px-3 py-3 font-medium">Last active</th>
                      <th className="px-4 py-3 text-right font-medium xl:px-5">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {members.map((member) => {
                      const editable = canChangeMemberRole(
                        currentRole,
                        currentUserId,
                        member.role,
                        member.id
                      );
                      const accountEditable = canEditMember(
                    currentRole,
                    currentUserId,
                    member.role,
                    member.id
                  );
                  const removable = canRemoveTargetMember(
                        currentRole,
                        currentUserId,
                        member.role,
                        member.id
                      );
                      return (
                        <tr key={member.id} className="transition-colors hover:bg-slate-50/70">
                          <td className="px-4 py-3.5 xl:px-5">
                            <div className="flex items-center gap-3">
                              {member.avatarUrl ? (
                                <img
                                  src={member.avatarUrl}
                                  alt={member.fullName}
                                  referrerPolicy="no-referrer"
                                  className="h-8 w-8 shrink-0 rounded-full border border-slate-200 object-cover"
                                />
                              ) : (
                                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[11px] font-semibold text-slate-700">
                                  {getInitials(member.fullName)}
                                </div>
                              )}
                              <div className="min-w-0">
                                <p className="font-medium text-slate-900">
                                  {member.fullName}
                                  {member.id === currentUserId && (
                                    <span className="ml-1.5 text-[11px] font-normal text-slate-400">
                                      (You)
                                    </span>
                                  )}
                                </p>
                                <p className="truncate text-[11px] text-slate-500">{member.email}</p>
                              </div>
                            </div>
                          </td>
                          <td className="px-3 py-3.5">
                            {editable ? (
                              <select
                                value={member.role}
                                onChange={(e) =>
                                  handleRoleChangeDirect(member, e.target.value as UserRole)
                                }
                                aria-label={`Change role for ${member.fullName}`}
                                className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-800 focus:border-teal-600 focus:outline-none"
                              >
                                {assignableRoles.map((roleOption) => (
                                  <option key={roleOption} value={roleOption}>
                                    {roleOption}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <span className="font-mono text-xs font-medium text-slate-700">
                                {member.role}
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-3.5">
                            <StatusLabel status={member.status} />
                          </td>
                          <td className="hidden px-3 py-3.5 text-slate-600 whitespace-nowrap xl:table-cell">
                            {formatDateShort(member.joinedAt)}
                          </td>
                          <td className="px-3 py-3.5 text-slate-600 whitespace-nowrap">
                            <p>{member.lastActiveAt ? formatRelativeTime(member.lastActiveAt) : '—'}</p>
                            <p className="mt-0.5 text-[11px] text-slate-400 xl:hidden">
                              Joined {formatDateShort(member.joinedAt)}
                            </p>
                          </td>
                          <td className="px-4 py-3.5 text-right xl:px-5">
                            <div className="flex items-center justify-end gap-1.5">
                              {accountEditable && (
                                <button
                                  type="button"
                                  onClick={() => handleOpenEdit(member)}
                                  aria-label={`Edit ${member.fullName}`}
                                  className="inline-flex items-center rounded-md border border-slate-200 bg-white p-1.5 text-slate-500 transition-colors hover:border-slate-300 hover:bg-slate-50 hover:text-slate-800"
                                >
                                  <Edit className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                              )}
                              {removable && (
                                <button
                                  type="button"
                                  onClick={() => setRemoveTarget(member)}
                                  aria-label={`Remove ${member.fullName}`}
                                  className="inline-flex items-center rounded-md border border-slate-200 bg-white p-1.5 text-slate-500 transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                                >
                                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                              )}
                              {!accountEditable && !removable && (
                                <span className="text-slate-400">—</span>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {/* Manual Add Member Modal */}
      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Add team member"
        description="Directly create and add a team member with their login credentials."
      >
        <form onSubmit={handleManualAdd} noValidate className="space-y-4">
          {addError && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">
              {addError}
            </div>
          )}

          <div>
            <label htmlFor="add-name" className="block text-xs font-medium text-slate-700">
              Full name
            </label>
            <input
              id="add-name"
              type="text"
              required
              value={addName}
              onChange={(e) => setAddName(e.target.value)}
              placeholder="e.g. Sarah Jenkins"
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-100"
            />
          </div>

          <div>
            <label htmlFor="add-email" className="block text-xs font-medium text-slate-700">
              Work email
            </label>
            <input
              id="add-email"
              type="email"
              required
              value={addEmail}
              onChange={(e) => setAddEmail(e.target.value)}
              placeholder="sarah@example.com"
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-100"
            />
          </div>

          <div>
            <label htmlFor="add-pw" className="block text-xs font-medium text-slate-700">
              Password
            </label>
            <input
              id="add-pw"
              type="password"
              required
              value={addPassword}
              onChange={(e) => setAddPassword(e.target.value)}
              placeholder="Min 8 characters"
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-100"
            />
          </div>

          <div>
            <label htmlFor="add-role" className="block text-xs font-medium text-slate-700">
              Assigned role
            </label>
            <select
              id="add-role"
              value={addRole}
              onChange={(e) => setAddRole(e.target.value as UserRole)}
              className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm focus:border-teal-600 focus:outline-none"
            >
              {getGrantableRoles(currentRole, 'create').map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
            <p className="mt-1 text-[11px] text-slate-500">
              {currentRole === 'OWNER'
                ? 'Owners can create Admin and Member accounts.'
                : 'Admins can create Member accounts.'}
            </p>
          </div>

          <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={() => setAddOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isAdding}
              className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60"
            >
              {isAdding ? 'Adding member...' : 'Add member'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Email Invitation Modal */}
      <Modal
        open={inviteEmailOpen}
        onClose={() => setInviteEmailOpen(false)}
        title="Invite by email"
        description="Deliver a secure invitation link via SMTP. The recipient sets their own password."
      >
        <form onSubmit={handleSendEmailInvite} noValidate className="space-y-4">
          {inviteEmailError && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">
              {inviteEmailError}
            </div>
          )}

          <div>
            <label htmlFor="invite-em" className="block text-xs font-medium text-slate-700">
              Recipient email address
            </label>
            <input
              id="invite-em"
              type="email"
              required
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              placeholder="colleague@example.com"
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-100"
            />
          </div>

          <div>
            <label htmlFor="invite-em-role" className="block text-xs font-medium text-slate-700">
              Invited role
            </label>
            <select
              id="invite-em-role"
              value={inviteRole}
              onChange={(e) => setInviteRole(e.target.value as UserRole)}
              className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm focus:border-teal-600 focus:outline-none"
            >
              {getGrantableRoles(currentRole, 'invite').map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={() => setInviteEmailOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isInvitingEmail}
              className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60"
            >
              {isInvitingEmail ? 'Sending invite...' : 'Send invitation'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Edit Member Modal */}
      <Modal
        open={Boolean(editTarget)}
        onClose={() => setEditTarget(null)}
        title="Edit team member"
        description="Update member details, assign roles, or reset account password."
      >
        <form onSubmit={handleSaveEdit} noValidate className="space-y-4">
          {editError && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">
              {editError}
            </div>
          )}

          <div>
            <label htmlFor="edit-name" className="block text-xs font-medium text-slate-700">
              Full name
            </label>
            <input
              id="edit-name"
              type="text"
              required
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-100"
            />
          </div>

          <div>
            <label htmlFor="edit-email" className="block text-xs font-medium text-slate-700">
              Email address
            </label>
            <input
              id="edit-email"
              type="email"
              required
              value={editEmail}
              onChange={(e) => setEditEmail(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-100"
            />
          </div>

          <div>
            <label htmlFor="edit-role" className="block text-xs font-medium text-slate-700">
              Role
            </label>
            <select
              id="edit-role"
              value={editRole}
              onChange={(e) => setEditRole(e.target.value as UserRole)}
              className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm focus:border-teal-600 focus:outline-none"
            >
              {(currentRole === 'OWNER' ? assignableRoles : getGrantableRoles(currentRole, 'create')).map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="edit-pw" className="block text-xs font-medium text-slate-700">
              Reset password (optional)
            </label>
            <input
              id="edit-pw"
              type="password"
              value={editPassword}
              onChange={(e) => setEditPassword(e.target.value)}
              placeholder="Leave blank to keep existing password"
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-100"
            />
          </div>

          <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={() => setEditTarget(null)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isEditing}
              className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60"
            >
              {isEditing ? 'Saving changes...' : 'Save changes'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Remove Member Confirmation Dialog */}
      <Modal
        open={Boolean(removeTarget)}
        onClose={() => setRemoveTarget(null)}
        title="Remove team member"
        description="Are you sure you want to remove this member from the organization?"
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-600">
            Removing{' '}
            <strong className="text-slate-900">
              {removeTarget?.fullName} ({removeTarget?.email})
            </strong>{' '}
            will revoke their workspace access. This user account and historical activity records
            will not be deleted.
          </p>

          <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              disabled={isRemoving}
              onClick={() => setRemoveTarget(null)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={isRemoving}
              onClick={handleRemove}
              className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-60"
            >
              {isRemoving ? 'Removing member...' : 'Remove member'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
