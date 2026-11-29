from datetime import datetime
from typing import Optional, Dict, Any
from pydantic import BaseModel


class ProductResponse(BaseModel):
    id: str
    tenant_id: str
    store_id: str
    shopify_product_id: str
    title: str
    handle: Optional[str] = None
    vendor: Optional[str] = None
    product_type: Optional[str] = None
    status: str
    variants_count: int
    raw_data: Optional[Dict[str, Any]] = None
    created_at: datetime
    updated_at: datetime
