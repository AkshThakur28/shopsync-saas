import math
from typing import Optional
from decimal import Decimal
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import or_
from sqlalchemy.ext.asyncio import AsyncSession
from app.db.session import get_db
from app.dependencies.auth import get_current_tenant_id
from app.models.customer import Customer
from app.repositories.customer_repo import CustomerRepository
from app.schemas.common import PaginatedResponse
from app.schemas.customer import CustomerResponse

router = APIRouter(prefix="/customers", tags=["Customers"])


@router.get(
    "",
    response_model=PaginatedResponse[CustomerResponse],
    summary="List Synced Customers",
    description="Returns paginated list of synchronized Shopify customers for the tenant.",
)
async def list_customers(
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    search: Optional[str] = Query(None, description="Search by name or email"),
    min_orders: Optional[int] = Query(None, ge=0, description="Minimum order count (e.g. 3)"),
    min_spent: Optional[Decimal] = Query(None, ge=0, description="Minimum nominal total spent, compared without currency conversion"),
    store_id: Optional[str] = Query(None, description="One store, also a disconnected one. Default: connected stores only"),
    tenant_id: str = Depends(get_current_tenant_id),
    session: AsyncSession = Depends(get_db),
) -> PaginatedResponse[CustomerResponse]:
    repo = CustomerRepository(session, tenant_id)
    filters = []
    if search:
        search_term = search.strip()
        search_filter = or_(
            Customer.first_name.icontains(search_term, autoescape=True),
            Customer.last_name.icontains(search_term, autoescape=True),
            Customer.email.icontains(search_term, autoescape=True),
        )
        filters.append(search_filter)
    if min_orders is not None:
        filters.append(Customer.orders_count >= min_orders)
    if min_spent is not None:
        filters.append(Customer.total_spent >= min_spent)
    filters.append(repo.store_filter(store_id))

    skip = (page - 1) * page_size
    items = await repo.list(skip=skip, limit=page_size, filters=filters)
    total = await repo.count(filters=filters)
    total_pages = math.ceil(total / page_size) if total > 0 else 1

    return PaginatedResponse(
        items=[
            CustomerResponse(
                id=c.id,
                tenant_id=c.tenant_id,
                store_id=c.store_id,
                shopify_customer_id=c.shopify_customer_id,
                first_name=c.first_name,
                last_name=c.last_name,
                email=c.email,
                phone=c.phone,
                orders_count=c.orders_count,
                total_spent=Decimal(str(c.total_spent)),
                currency=c.currency,
                created_at=c.created_at,
                updated_at=c.updated_at,
            )
            for c in items
        ],
        total=total,
        page=page,
        page_size=page_size,
        total_pages=total_pages,
    )


@router.get(
    "/{customer_id}",
    response_model=CustomerResponse,
    summary="Get Customer Details",
    description="Fetch single customer by ID.",
)
async def get_customer(
    customer_id: str,
    tenant_id: str = Depends(get_current_tenant_id),
    session: AsyncSession = Depends(get_db),
) -> CustomerResponse:
    repo = CustomerRepository(session, tenant_id)
    customer = await repo.get_by_id(customer_id)
    if not customer:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Customer not found")
    return CustomerResponse(
        id=customer.id,
        tenant_id=customer.tenant_id,
        store_id=customer.store_id,
        shopify_customer_id=customer.shopify_customer_id,
        first_name=customer.first_name,
        last_name=customer.last_name,
        email=customer.email,
        phone=customer.phone,
        orders_count=customer.orders_count,
        total_spent=Decimal(str(customer.total_spent)),
        currency=customer.currency,
        created_at=customer.created_at,
        updated_at=customer.updated_at,
    )
