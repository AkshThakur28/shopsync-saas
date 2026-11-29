from datetime import datetime
from typing import Optional
from decimal import Decimal
from pydantic import BaseModel


class OrderResponse(BaseModel):
    id: str
    tenant_id: str
    store_id: str
    shopify_order_id: str
    order_number: str
    email: Optional[str] = None
    total_price: Decimal
    currency: str
    financial_status: str
    fulfillment_status: Optional[str] = None
    placed_at: datetime
    created_at: datetime
    updated_at: datetime
