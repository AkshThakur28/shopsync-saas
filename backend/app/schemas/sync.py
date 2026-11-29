from datetime import datetime
from typing import Optional
from pydantic import BaseModel
from app.models.sync_log import SyncResourceType, SyncStatus


class SyncTriggerRequest(BaseModel):
    resource_type: SyncResourceType = SyncResourceType.ALL


class SyncStatusResponse(BaseModel):
    sync_id: str
    store_id: str
    resource_type: SyncResourceType
    status: SyncStatus
    items_synced: int
    error_message: Optional[str] = None
    started_at: datetime
    completed_at: Optional[datetime] = None


class ClearHistoryResponse(BaseModel):
    message: str
    deleted_count: int
