import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canChangeMemberRole,
  canEditMember,
  canRemoveTargetMember,
  getAssignableRoles,
  getGrantableRoles,
  getRoleCapabilities,
} from './permissions';

test('OWNER has full workspace capabilities and MEMBER is read-only for administration', () => {
  const owner = getRoleCapabilities('OWNER');
  assert.equal(owner.canInviteMembers, true);
  assert.equal(owner.canManageRoles, true);
  assert.equal(owner.canDisconnectStores, true);
  assert.equal(owner.canTriggerSync, true);

  const admin = getRoleCapabilities('ADMIN');
  assert.equal(admin.canInviteMembers, true);
  assert.equal(admin.canManageRoles, false);
  assert.equal(admin.canDisconnectStores, true);
  assert.equal(admin.canTriggerSync, true);

  const member = getRoleCapabilities('MEMBER');
  assert.equal(member.canInviteMembers, false);
  assert.equal(member.canManageRoles, false);
  assert.equal(member.canDisconnectStores, false);
  assert.equal(member.canTriggerSync, false);
});

test('canChangeMemberRole allows only OWNER to change roles and prevents self-edit', () => {
  assert.equal(canChangeMemberRole('OWNER', 'u1', 'OWNER', 'u1'), false);
  assert.equal(canChangeMemberRole('OWNER', 'u1', 'ADMIN', 'u2'), true);
  assert.equal(canChangeMemberRole('OWNER', 'u1', 'MEMBER', 'u3'), true);
  assert.equal(canChangeMemberRole('ADMIN', 'u2', 'OWNER', 'u1'), false);
  assert.equal(canChangeMemberRole('ADMIN', 'u2', 'MEMBER', 'u3'), false);
  assert.equal(canChangeMemberRole('MEMBER', 'u3', 'MEMBER', 'u4'), false);
});

test('getAssignableRoles allows only OWNER to assign roles', () => {
  assert.deepEqual(getAssignableRoles('OWNER'), ['OWNER', 'ADMIN', 'MEMBER']);
  assert.deepEqual(getAssignableRoles('ADMIN'), []);
  assert.deepEqual(getAssignableRoles('MEMBER'), []);
});

test('canRemoveTargetMember enforces deletion hierarchy and safeguards', () => {
  // Nobody can remove themselves or an OWNER
  assert.equal(canRemoveTargetMember('OWNER', 'u1', 'OWNER', 'u1'), false);
  assert.equal(canRemoveTargetMember('ADMIN', 'u2', 'OWNER', 'u1'), false);

  // OWNER can remove ADMIN and MEMBER
  assert.equal(canRemoveTargetMember('OWNER', 'u1', 'ADMIN', 'u2'), true);
  assert.equal(canRemoveTargetMember('OWNER', 'u1', 'MEMBER', 'u3'), true);

  // ADMIN can remove MEMBER only
  assert.equal(canRemoveTargetMember('ADMIN', 'u2', 'MEMBER', 'u3'), true);
  assert.equal(canRemoveTargetMember('ADMIN', 'u2', 'ADMIN', 'u4'), false);

  // MEMBER cannot remove anyone
  assert.equal(canRemoveTargetMember('MEMBER', 'u3', 'MEMBER', 'u4'), false);
});

test('another OWNER cannot be modified, matching the backend', () => {
  assert.equal(canChangeMemberRole('OWNER', 'u1', 'OWNER', 'u2'), false);
  assert.equal(canEditMember('OWNER', 'u1', 'OWNER', 'u2'), false);
});

test('ADMIN can edit MEMBER accounts only', () => {
  assert.equal(canEditMember('ADMIN', 'u2', 'MEMBER', 'u3'), true);
  assert.equal(canEditMember('ADMIN', 'u2', 'ADMIN', 'u4'), false);
  assert.equal(canEditMember('MEMBER', 'u3', 'MEMBER', 'u4'), false);
});

test('getGrantableRoles never offers a role the backend would reject', () => {
  assert.deepEqual(getGrantableRoles('OWNER', 'create'), ['ADMIN', 'MEMBER']);
  assert.deepEqual(getGrantableRoles('OWNER', 'invite'), ['OWNER', 'ADMIN', 'MEMBER']);
  assert.deepEqual(getGrantableRoles('ADMIN', 'create'), ['MEMBER']);
  assert.deepEqual(getGrantableRoles('ADMIN', 'invite'), ['MEMBER']);
  assert.deepEqual(getGrantableRoles('MEMBER', 'invite'), []);
});
