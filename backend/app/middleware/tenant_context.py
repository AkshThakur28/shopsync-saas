import uuid
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import Response
from app.core.security import decode_access_token
from app.core.logging import request_id_ctx, tenant_id_ctx


class TenantContextMiddleware(BaseHTTPMiddleware):
    """
    Extracts tenant_id and request_id from incoming requests and binds
    them to ContextVars for structured logging and request.state.
    """

    async def dispatch(self, request: Request, call_next) -> Response:
        req_id = request.headers.get("X-Request-ID") or str(uuid.uuid4())
        request.state.request_id = req_id
        request_id_ctx.set(req_id)

        tenant_id = None
        auth_header = request.headers.get("Authorization")
        if auth_header and auth_header.startswith("Bearer "):
            token = auth_header[7:]
            payload = decode_access_token(token)
            if payload:
                tenant_id = payload.get("tenant_id")

        request.state.tenant_id = tenant_id
        tenant_id_ctx.set(tenant_id)

        response = await call_next(request)
        response.headers["X-Request-ID"] = req_id
        return response
