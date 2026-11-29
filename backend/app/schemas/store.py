from datetime import datetime
from typing import Optional
from pydantic import BaseModel, Field


class ShopifyConnectRequest(BaseModel):
    shop: str = Field(..., description="Shopify store domain (e.g. my-shop.myshopify.com)")


class ShopifyOAuthInitResponse(BaseModel):
    authorization_url: str
    state: str
    shop: str


class StoreResponse(BaseModel):
    id: str
    tenant_id: str
    shop_domain: str
    scope: str
    is_active: bool
    is_demo: bool
    installed_at: Optional[datetime] = None
    created_at: datetime
    products_count: int = 0
    orders_count: int = 0
    customers_count: int = 0
    last_synced_at: Optional[datetime] = None
    api_version: str
    # CRITICAL: access_token_encrypted is never exposed
