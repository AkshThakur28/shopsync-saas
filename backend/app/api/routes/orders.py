import math
from typing import Optional
from decimal import Decimal
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, or_
from sqlalchemy.ext.asyncio import AsyncSession
from app.db.session import get_db
from app.dependencies.auth import get_current_tenant_id
from app.models.order import Order
from app.repositories.order_repo import PLACED_AT_TEXT, OrderRepository
from app.schemas.common import PaginatedResponse
from app.schemas.order import OrderResponse

router = APIRouter(prefix="/orders", tags=["Orders"])


@router.get(
    "",
    response_model=PaginatedResponse[OrderResponse],
    summary="List Synced Orders",
    description="Returns paginated list of synchronized Shopify orders for the tenant.",
)
async def list_orders(
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    search: Optional[str] = Query(None, description="Search by order number or customer email"),
    status: Optional[str] = Query(None, description="Financial status (e.g. PAID, PENDING)"),
    fulfillment_status: Optional[str] = Query(None, description="Fulfillment status (e.g. FULFILLED, UNFULFILLED)"),
    store_id: Optional[str] = Query(None, description="One store, also a disconnected one. Default: connected stores only"),
    tenant_id: str = Depends(get_current_tenant_id),
    session: AsyncSession = Depends(get_db),
) -> PaginatedResponse[OrderResponse]:
    repo = OrderRepository(session, tenant_id)
    filters = []
    if search:
        search_term = search.strip()
        filters.append(
            or_(
                Order.order_number.icontains(search_term, autoescape=True),
                Order.email.icontains(search_term, autoescape=True),
            )
        )
    if status:
        filters.append(func.upper(Order.financial_status) == status.strip().upper())
    if fulfillment_status:
        # Exact, case-insensitive match so 'FULFILLED' never matches 'UNFULFILLED'
        filters.append(
            func.upper(Order.fulfillment_status) == fulfillment_status.strip().upper()
        )
    filters.append(repo.store_filter(store_id))

    skip = (page - 1) * page_size
    items = await repo.list(
        skip=skip, limit=page_size, filters=filters, order_by=PLACED_AT_TEXT.desc()
    )
    total = await repo.count(filters=filters)
    total_pages = math.ceil(total / page_size) if total > 0 else 1

    return PaginatedResponse(
        items=[
            OrderResponse(
                id=o.id,
                tenant_id=o.tenant_id,
                store_id=o.store_id,
                shopify_order_id=o.shopify_order_id,
                order_number=o.order_number,
                email=o.email,
                total_price=Decimal(str(o.total_price)),
                currency=o.currency,
                financial_status=o.financial_status,
                fulfillment_status=o.fulfillment_status,
                placed_at=o.placed_at,
                created_at=o.created_at,
                updated_at=o.updated_at,
            )
            for o in items
        ],
        total=total,
        page=page,
        page_size=page_size,
        total_pages=total_pages,
    )


@router.get(
    "/{order_id}",
    response_model=OrderResponse,
    summary="Get Order Details",
    description="Fetch single order by ID.",
)
async def get_order(
    order_id: str,
    tenant_id: str = Depends(get_current_tenant_id),
    session: AsyncSession = Depends(get_db),
) -> OrderResponse:
    repo = OrderRepository(session, tenant_id)
    order = await repo.get_by_id(order_id)
    if not order:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Order not found")
    return OrderResponse(
        id=order.id,
        tenant_id=order.tenant_id,
        store_id=order.store_id,
        shopify_order_id=order.shopify_order_id,
        order_number=order.order_number,
        email=order.email,
        total_price=Decimal(str(order.total_price)),
        currency=order.currency,
        financial_status=order.financial_status,
        fulfillment_status=order.fulfillment_status,
        placed_at=order.placed_at,
        created_at=order.created_at,
        updated_at=order.updated_at,
    )
