import math
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, or_
from sqlalchemy.ext.asyncio import AsyncSession
from app.db.session import get_db
from app.dependencies.auth import get_current_tenant_id
from app.models.product import Product
from app.repositories.product_repo import ProductRepository
from app.schemas.common import PaginatedResponse
from app.schemas.product import ProductResponse

router = APIRouter(prefix="/products", tags=["Products"])


@router.get(
    "",
    response_model=PaginatedResponse[ProductResponse],
    summary="List Synced Products",
    description="Returns paginated list of synchronized Shopify products for the tenant.",
)
async def list_products(
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    search: Optional[str] = Query(None, description="Search by title or vendor"),
    vendor: Optional[str] = Query(None),
    status: Optional[str] = Query(None),
    store_id: Optional[str] = Query(None, description="One store, also a disconnected one. Default: connected stores only"),
    tenant_id: str = Depends(get_current_tenant_id),
    session: AsyncSession = Depends(get_db),
) -> PaginatedResponse[ProductResponse]:
    repo = ProductRepository(session, tenant_id)
    filters = []
    if search:
        search_term = search.strip()
        search_filter = or_(
            Product.title.icontains(search_term, autoescape=True),
            Product.vendor.icontains(search_term, autoescape=True),
        )
        filters.append(search_filter)
    if vendor:
        filters.append(Product.vendor.icontains(vendor.strip(), autoescape=True))
    if status:
        filters.append(func.upper(Product.status) == status.strip().upper())
    filters.append(repo.store_filter(store_id))

    skip = (page - 1) * page_size
    items = await repo.list(skip=skip, limit=page_size, filters=filters)
    total = await repo.count(filters=filters)
    total_pages = math.ceil(total / page_size) if total > 0 else 1

    return PaginatedResponse(
        items=[
            ProductResponse(
                id=p.id,
                tenant_id=p.tenant_id,
                store_id=p.store_id,
                shopify_product_id=p.shopify_product_id,
                title=p.title,
                handle=p.handle,
                vendor=p.vendor,
                product_type=p.product_type,
                status=p.status,
                variants_count=p.variants_count,
                raw_data=p.raw_data,
                created_at=p.created_at,
                updated_at=p.updated_at,
            )
            for p in items
        ],
        total=total,
        page=page,
        page_size=page_size,
        total_pages=total_pages,
    )


@router.get(
    "/{product_id}",
    response_model=ProductResponse,
    summary="Get Product Details",
    description="Fetch single product by ID.",
)
async def get_product(
    product_id: str,
    tenant_id: str = Depends(get_current_tenant_id),
    session: AsyncSession = Depends(get_db),
) -> ProductResponse:
    repo = ProductRepository(session, tenant_id)
    product = await repo.get_by_id(product_id)
    if not product:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Product not found")
    return ProductResponse(
        id=product.id,
        tenant_id=product.tenant_id,
        store_id=product.store_id,
        shopify_product_id=product.shopify_product_id,
        title=product.title,
        handle=product.handle,
        vendor=product.vendor,
        product_type=product.product_type,
        status=product.status,
        variants_count=product.variants_count,
        raw_data=product.raw_data,
        created_at=product.created_at,
        updated_at=product.updated_at,
    )
