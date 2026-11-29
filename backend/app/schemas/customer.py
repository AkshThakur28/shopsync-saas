from datetime import datetime
from typing import Optional
from decimal import Decimal
from pydantic import BaseModel


class CustomerResponse(BaseModel):
    id: str
    tenant_id: str
    store_id: str
    shopify_customer_id: str
    first_name: Optional[str] = None
    last_name: Optional[str] = None
    email: Optional[str] = None
    phone: Optional[str] = None
    orders_count: int
    total_spent: Decimal
    currency: Optional[str] = None
    created_at: datetime
    updated_at: datetime
