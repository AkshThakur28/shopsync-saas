"""0001_initial_schema

Revision ID: 0001_initial_schema
Revises: 
Create Date: 2026-11-28 10:00:00.000000

"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa

revision: str = '0001_initial_schema'
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # 1. Tenants
    op.create_table(
        'tenants',
        sa.Column('id', sa.String(length=36), primary_key=True, nullable=False),
        sa.Column('name', sa.String(length=255), nullable=False),
        sa.Column('slug', sa.String(length=100), nullable=False),
        sa.Column('status', sa.String(length=50), server_default='ACTIVE', nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index('ix_tenants_slug', 'tenants', ['slug'], unique=True)
    op.create_index('ix_tenants_id', 'tenants', ['id'], unique=False)

    # 2. Users
    op.create_table(
        'users',
        sa.Column('id', sa.String(length=36), primary_key=True, nullable=False),
        sa.Column('email', sa.String(length=255), nullable=False),
        sa.Column('hashed_password', sa.String(length=255), nullable=False),
        sa.Column('full_name', sa.String(length=255), nullable=False),
        sa.Column('is_active', sa.Boolean(), server_default='1', nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index('ix_users_email', 'users', ['email'], unique=True)
    op.create_index('ix_users_id', 'users', ['id'], unique=False)

    # 3. Tenant Memberships
    op.create_table(
        'tenant_memberships',
        sa.Column('id', sa.String(length=36), primary_key=True, nullable=False),
        sa.Column('tenant_id', sa.String(length=36), sa.ForeignKey('tenants.id', ondelete='CASCADE'), nullable=False),
        sa.Column('user_id', sa.String(length=36), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False),
        sa.Column('role', sa.String(length=20), server_default='MEMBER', nullable=False),
        sa.Column('is_active', sa.Boolean(), server_default='1', nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint('tenant_id', 'user_id', name='uq_tenant_user_membership'),
    )
    op.create_index('ix_tenant_memberships_tenant_id', 'tenant_memberships', ['tenant_id'])
    op.create_index('ix_tenant_memberships_user_id', 'tenant_memberships', ['user_id'])

    # 4. Shopify Stores
    op.create_table(
        'shopify_stores',
        sa.Column('id', sa.String(length=36), primary_key=True, nullable=False),
        sa.Column('tenant_id', sa.String(length=36), sa.ForeignKey('tenants.id', ondelete='CASCADE'), nullable=False),
        sa.Column('shop_domain', sa.String(length=255), nullable=False),
        sa.Column('access_token_encrypted', sa.String(length=512), nullable=False),
        sa.Column('scope', sa.String(length=512), nullable=False),
        sa.Column('is_active', sa.Boolean(), server_default='1', nullable=False),
        sa.Column('is_demo', sa.Boolean(), server_default='0', nullable=False),
        sa.Column('installed_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('uninstalled_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint('tenant_id', 'shop_domain', name='uq_tenant_shop_domain'),
    )
    op.create_index('ix_shopify_stores_tenant_id', 'shopify_stores', ['tenant_id'])
    op.create_index('ix_shopify_stores_shop_domain', 'shopify_stores', ['shop_domain'])

    # 5. Products
    op.create_table(
        'products',
        sa.Column('id', sa.String(length=36), primary_key=True, nullable=False),
        sa.Column('tenant_id', sa.String(length=36), sa.ForeignKey('tenants.id', ondelete='CASCADE'), nullable=False),
        sa.Column('store_id', sa.String(length=36), sa.ForeignKey('shopify_stores.id', ondelete='CASCADE'), nullable=False),
        sa.Column('shopify_product_id', sa.String(length=100), nullable=False),
        sa.Column('title', sa.String(length=500), nullable=False),
        sa.Column('handle', sa.String(length=500), nullable=True),
        sa.Column('vendor', sa.String(length=255), nullable=True),
        sa.Column('product_type', sa.String(length=255), nullable=True),
        sa.Column('status', sa.String(length=50), server_default='ACTIVE', nullable=False),
        sa.Column('variants_count', sa.Integer(), server_default='1', nullable=False),
        sa.Column('raw_data', sa.JSON(), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint('tenant_id', 'shopify_product_id', name='uq_tenant_shopify_product'),
    )
    op.create_index('ix_products_tenant_id', 'products', ['tenant_id'])
    op.create_index('ix_products_store_id', 'products', ['store_id'])
    op.create_index('ix_products_shopify_id', 'products', ['shopify_product_id'])

    # 6. Orders
    op.create_table(
        'orders',
        sa.Column('id', sa.String(length=36), primary_key=True, nullable=False),
        sa.Column('tenant_id', sa.String(length=36), sa.ForeignKey('tenants.id', ondelete='CASCADE'), nullable=False),
        sa.Column('store_id', sa.String(length=36), sa.ForeignKey('shopify_stores.id', ondelete='CASCADE'), nullable=False),
        sa.Column('shopify_order_id', sa.String(length=100), nullable=False),
        sa.Column('order_number', sa.String(length=100), nullable=False),
        sa.Column('email', sa.String(length=255), nullable=True),
        sa.Column('total_price', sa.Numeric(precision=12, scale=2), server_default='0.00', nullable=False),
        sa.Column('currency', sa.String(length=10), server_default='USD', nullable=False),
        sa.Column('financial_status', sa.String(length=50), server_default='PAID', nullable=False),
        sa.Column('fulfillment_status', sa.String(length=50), nullable=True),
        sa.Column('raw_data', sa.JSON(), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint('tenant_id', 'shopify_order_id', name='uq_tenant_shopify_order'),
    )
    op.create_index('ix_orders_tenant_id', 'orders', ['tenant_id'])
    op.create_index('ix_orders_store_id', 'orders', ['store_id'])
    op.create_index('ix_orders_shopify_id', 'orders', ['shopify_order_id'])

    # 7. Customers
    op.create_table(
        'customers',
        sa.Column('id', sa.String(length=36), primary_key=True, nullable=False),
        sa.Column('tenant_id', sa.String(length=36), sa.ForeignKey('tenants.id', ondelete='CASCADE'), nullable=False),
        sa.Column('store_id', sa.String(length=36), sa.ForeignKey('shopify_stores.id', ondelete='CASCADE'), nullable=False),
        sa.Column('shopify_customer_id', sa.String(length=100), nullable=False),
        sa.Column('first_name', sa.String(length=255), nullable=True),
        sa.Column('last_name', sa.String(length=255), nullable=True),
        sa.Column('email', sa.String(length=255), nullable=True),
        sa.Column('phone', sa.String(length=50), nullable=True),
        sa.Column('orders_count', sa.Integer(), server_default='0', nullable=False),
        sa.Column('total_spent', sa.Numeric(precision=12, scale=2), server_default='0.00', nullable=False),
        sa.Column('raw_data', sa.JSON(), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint('tenant_id', 'shopify_customer_id', name='uq_tenant_shopify_customer'),
    )
    op.create_index('ix_customers_tenant_id', 'customers', ['tenant_id'])
    op.create_index('ix_customers_store_id', 'customers', ['store_id'])
    op.create_index('ix_customers_shopify_id', 'customers', ['shopify_customer_id'])

    # 8. Sync Logs
    op.create_table(
        'sync_logs',
        sa.Column('id', sa.String(length=36), primary_key=True, nullable=False),
        sa.Column('tenant_id', sa.String(length=36), sa.ForeignKey('tenants.id', ondelete='CASCADE'), nullable=False),
        sa.Column('store_id', sa.String(length=36), sa.ForeignKey('shopify_stores.id', ondelete='CASCADE'), nullable=False),
        sa.Column('resource_type', sa.String(length=50), server_default='ALL', nullable=False),
        sa.Column('status', sa.String(length=50), server_default='PENDING', nullable=False),
        sa.Column('items_synced', sa.Integer(), server_default='0', nullable=False),
        sa.Column('error_message', sa.Text(), nullable=True),
        sa.Column('started_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column('completed_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index('ix_sync_logs_tenant_id', 'sync_logs', ['tenant_id'])
    op.create_index('ix_sync_logs_store_id', 'sync_logs', ['store_id'])

    # 9. Optional PostgreSQL Row Level Security (RLS) policies
    bind = op.get_bind()
    if bind and bind.dialect.name == 'postgresql':
        for table in ['shopify_stores', 'products', 'orders', 'customers', 'sync_logs']:
            op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY;")
            op.execute(
                f"""
                CREATE POLICY {table}_tenant_isolation ON {table}
                FOR ALL
                USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), ''))
                WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), ''));
                """
            )


def downgrade() -> None:
    op.drop_table('sync_logs')
    op.drop_table('customers')
    op.drop_table('orders')
    op.drop_table('products')
    op.drop_table('shopify_stores')
    op.drop_table('tenant_memberships')
    op.drop_table('users')
    op.drop_table('tenants')
