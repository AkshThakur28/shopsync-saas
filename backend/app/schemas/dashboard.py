from datetime import datetime
from typing import List, Optional
from decimal import Decimal
from pydantic import BaseModel
from app.models.sync_log import SyncResourceType, SyncStatus


class StoreSummary(BaseModel):
    id: str
    shop_domain: str
    is_active: bool
    is_demo: bool
    last_sync: Optional[datetime] = None
    sync_status: Optional[SyncStatus] = None


class RecentOrderSummary(BaseModel):
    id: str
    shopify_order_id: str
    order_number: str
    customer_email: Optional[str] = None
    total_price: Decimal
    currency: str
    financial_status: str
    fulfillment_status: Optional[str] = None
    store_id: str
    placed_at: datetime
    created_at: datetime


class SyncActivitySummary(BaseModel):
    id: str
    store_id: str
    shop_domain: str
    resource_type: SyncResourceType
    status: SyncStatus
    items_synced: int
    error_message: Optional[str] = None
    started_at: datetime
    completed_at: Optional[datetime] = None


class ProductTypeCount(BaseModel):
    product_type: Optional[str] = None
    count: int


class CurrencyRevenue(BaseModel):
    currency: str
    orders: int
    revenue: Decimal


class SalesTrendPoint(BaseModel):
    date: str
    orders: int
    sales: Decimal


class SalesTrendResponse(BaseModel):
    currency: str
    points: List[SalesTrendPoint]


class DashboardSummaryResponse(BaseModel):
    total_stores: int
    total_products: int
    total_orders: int
    total_customers: int
    # Gross value of orders in `currency` (the currency with the most orders).
    # Amounts in other currencies are never added together; see the breakdown.
    total_revenue: Decimal
    currency: str = "USD"
    revenue_by_currency: List[CurrencyRevenue] = []
    products_by_type: List[ProductTypeCount] = []
    stores: List[StoreSummary]
    last_sync_time: Optional[datetime] = None
