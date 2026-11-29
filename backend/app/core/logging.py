import logging
import sys
from contextvars import ContextVar
from typing import Optional

request_id_ctx: ContextVar[Optional[str]] = ContextVar("request_id_ctx", default=None)
tenant_id_ctx: ContextVar[Optional[str]] = ContextVar("tenant_id_ctx", default=None)


class TenantContextFilter(logging.Filter):
    """Injects tenant_id and request_id from contextvars into all log records."""

    def filter(self, record: logging.LogRecord) -> bool:
        record.request_id = request_id_ctx.get() or "-"
        record.tenant_id = tenant_id_ctx.get() or "-"
        return True


def setup_logging(level: int = logging.INFO) -> logging.Logger:
    """Configure structured console logging."""
    logger = logging.getLogger("shopsync")
    logger.setLevel(level)

    if not logger.handlers:
        handler = logging.StreamHandler(sys.stdout)
        handler.setLevel(level)
        formatter = logging.Formatter(
            fmt="%(asctime)s [%(levelname)s] [req:%(request_id)s] [tenant:%(tenant_id)s] %(name)s: %(message)s",
            datefmt="%Y-%m-%d %H:%M:%S",
        )
        handler.setFormatter(formatter)
        handler.addFilter(TenantContextFilter())
        logger.addHandler(handler)

    return logger


logger = setup_logging()
