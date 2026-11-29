"""0002_invitations

Revision ID: 0002_invitations
Revises: 0001_initial_schema
Create Date: 2026-11-29 19:30:00.000000

"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa

revision: str = '0002_invitations'
down_revision: Union[str, None] = '0001_initial_schema'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        'tenant_invitations',
        sa.Column('id', sa.String(length=36), primary_key=True, nullable=False),
        sa.Column('tenant_id', sa.String(length=36), sa.ForeignKey('tenants.id', ondelete='CASCADE'), nullable=False),
        sa.Column('email', sa.String(length=255), nullable=False),
        sa.Column('role', sa.String(length=20), server_default='MEMBER', nullable=False),
        sa.Column('token_hash', sa.String(length=64), nullable=False),
        sa.Column('expires_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('accepted_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('invited_by_user_id', sa.String(length=36), sa.ForeignKey('users.id', ondelete='SET NULL'), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index('ix_tenant_invitations_tenant_id', 'tenant_invitations', ['tenant_id'])
    op.create_index('ix_tenant_invitations_email', 'tenant_invitations', ['email'])
    op.create_index('ix_tenant_invitations_token_hash', 'tenant_invitations', ['token_hash'])

    # PostgreSQL Row Level Security (RLS) policies and app role permissions
    bind = op.get_bind()
    if bind and bind.dialect.name == 'postgresql':
        op.execute("ALTER TABLE tenant_invitations ENABLE ROW LEVEL SECURITY;")
        op.execute(
            """
            CREATE POLICY tenant_invitations_tenant_isolation ON tenant_invitations
            FOR ALL
            USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), ''))
            WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), ''));
            """
        )
        op.execute("DO $$ BEGIN GRANT SELECT, INSERT, UPDATE, DELETE ON tenant_invitations TO shopsync_app; EXCEPTION WHEN undefined_object THEN NULL; END $$;")


def downgrade() -> None:
    op.drop_table('tenant_invitations')
