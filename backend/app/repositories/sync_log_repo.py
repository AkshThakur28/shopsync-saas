from datetime import datetime
from typing import Dict, List, Optional
from sqlalchemy import select, delete, func, update
from sqlalchemy.orm import selectinload
from sqlalchemy.ext.asyncio import AsyncSession
from app.models.sync_log import SyncLog, SyncStatus
from app.repositories.base import TenantScopedRepository


class SyncLogRepository(TenantScopedRepository[SyncLog]):
    def __init__(self, session: AsyncSession, tenant_id: str):
        super().__init__(SyncLog, session, tenant_id)

    async def get_latest_for_store(self, store_id: str) -> Optional[SyncLog]:
        stmt = (
            select(SyncLog)
            .where(
                SyncLog.tenant_id == self.tenant_id,
                SyncLog.store_id == store_id,
            )
            # The per-resource entries of an ALL run share its started_at and are
            # created after it, so the parent run sorts first.
            .order_by(SyncLog.started_at.desc(), SyncLog.created_at.asc())
            .limit(1)
        )
        res = await self.session.execute(stmt)
        return res.scalars().first()

    async def get_latest_by_store(self) -> Dict[str, SyncLog]:
        """Latest run of every store in one query (avoids one query per store)."""
        latest = (
            select(SyncLog.store_id, func.max(SyncLog.started_at).label("started_at"))
            .where(SyncLog.tenant_id == self.tenant_id)
            .group_by(SyncLog.store_id)
            .subquery()
        )
        stmt = (
            select(SyncLog)
            .join(
                latest,
                (SyncLog.store_id == latest.c.store_id)
                & (SyncLog.started_at == latest.c.started_at),
            )
            .where(SyncLog.tenant_id == self.tenant_id)
            .order_by(SyncLog.created_at.desc())
        )
        res = await self.session.execute(stmt)
        # Ordered newest first, so the parent (oldest) entry of a run wins.
        return {log.store_id: log for log in res.scalars().all()}

    async def get_last_completed_by_store(self) -> Dict[str, datetime]:
        """Most recent successful (or partially successful) completion per store."""
        stmt = (
            select(SyncLog.store_id, func.max(SyncLog.completed_at))
            .where(
                SyncLog.tenant_id == self.tenant_id,
                SyncLog.status.in_([SyncStatus.SUCCESS, SyncStatus.PARTIAL]),
            )
            .group_by(SyncLog.store_id)
        )
        res = await self.session.execute(stmt)
        return dict(res.all())

    async def get_running_for_store(self, store_id: str) -> Optional[SyncLog]:
        stmt = select(SyncLog).where(
            SyncLog.tenant_id == self.tenant_id,
            SyncLog.store_id == store_id,
            SyncLog.status == SyncStatus.IN_PROGRESS,
        )
        res = await self.session.execute(stmt)
        return res.scalars().first()

    async def fail_stale_runs(
        self, store_id: str, started_before: datetime, now: datetime
    ) -> None:
        """Close runs orphaned by a restart (BackgroundTasks are in-process)."""
        await self.session.execute(
            update(SyncLog)
            .where(
                SyncLog.tenant_id == self.tenant_id,
                SyncLog.store_id == store_id,
                SyncLog.status == SyncStatus.IN_PROGRESS,
                SyncLog.started_at < started_before,
            )
            .values(
                status=SyncStatus.FAILED,
                completed_at=now,
                error_message="Synchronization was interrupted before it finished.",
            )
            .execution_options(synchronize_session=False)
        )

    async def list_recent_activity(self, limit: int = 10) -> List[SyncLog]:
        stmt = (
            select(SyncLog)
            .options(selectinload(SyncLog.store))
            .where(SyncLog.tenant_id == self.tenant_id)
            .order_by(SyncLog.started_at.desc())
            .limit(limit)
        )
        res = await self.session.execute(stmt)
        return list(res.scalars().all())

    async def clear_history(self) -> int:
        """
        Delete all synchronization logs strictly scoped to the active tenant_id.
        Guarantees zero impact on products, orders, customers, stores, or users.
        """
        stmt = delete(SyncLog).where(SyncLog.tenant_id == self.tenant_id)
        result = await self.session.execute(stmt)
        await self.session.flush()
        return result.rowcount or 0
