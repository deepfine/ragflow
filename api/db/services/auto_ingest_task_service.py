"""Persistent, tenant-scoped Auto Ingest work items."""

import logging
from datetime import datetime

from peewee import IntegrityError

from api.db.db_models import AutoIngestTask, DB
from api.db.services.common_service import CommonService
from common import settings
from common.misc_utils import get_uuid
from common.time_utils import current_timestamp, datetime_format


class AutoIngestTaskService(CommonService):
    model = AutoIngestTask

    @classmethod
    @DB.connection_context()
    def create_or_get(
        cls,
        *,
        tenant_id: str,
        dataset_id: str,
        client_file_id: str,
        file_name: str,
        storage_bucket: str,
        storage_key: str,
        requires_conversion: bool,
    ) -> tuple[AutoIngestTask, bool]:
        existing = cls.model.get_or_none(
            (cls.model.tenant_id == tenant_id)
            & (cls.model.dataset_id == dataset_id)
            & (cls.model.client_file_id == client_file_id)
        )
        if existing is not None:
            return existing, False

        try:
            task = cls.insert(
                id=get_uuid(),
                tenant_id=tenant_id,
                dataset_id=dataset_id,
                client_file_id=client_file_id,
                file_name=file_name,
                storage_bucket=storage_bucket,
                storage_key=storage_key,
                requires_conversion=requires_conversion,
                status="queued",
                stage="queued",
            )
            return task, True
        except IntegrityError:
            task = cls.model.get(
                (cls.model.tenant_id == tenant_id)
                & (cls.model.dataset_id == dataset_id)
                & (cls.model.client_file_id == client_file_id)
            )
            return task, False

    @classmethod
    @DB.connection_context()
    def list_for_dataset(cls, tenant_id: str, dataset_id: str) -> list[AutoIngestTask]:
        return list(
            cls.model.select()
            .where((cls.model.tenant_id == tenant_id) & (cls.model.dataset_id == dataset_id))
            .order_by(cls.model.create_time.desc())
        )

    @classmethod
    @DB.connection_context()
    def delete_for_dataset(cls, dataset_id: str) -> int:
        """Drop a dataset's tasks. Deleting the row is the worker's last chance to
        remove the temporary upload, so this removes the upload first."""
        condition = cls.model.dataset_id == dataset_id
        for task in cls.model.select().where(condition):
            try:
                settings.STORAGE_IMPL.rm(task.storage_bucket, task.storage_key, task.tenant_id)
            except Exception:
                logging.exception("Auto Ingest upload cleanup failed task_id=%s", task.id)
        return cls.model.delete().where(condition).execute()

    @classmethod
    @DB.connection_context()
    def claim(cls, task_id: str, worker_id: str, lease_seconds: int) -> AutoIngestTask | None:
        now = current_timestamp()
        claimed = (
            cls.model.update(
                status="running",
                lease_owner=worker_id,
                lease_until=now + lease_seconds * 1000,
            )
            .where((cls.model.id == task_id) & (cls.model.status == "queued"))
            .execute()
        )
        if not claimed:
            return None
        return cls.model.get_by_id(task_id)

    @classmethod
    @DB.connection_context()
    def heartbeat(cls, task_id: str, worker_id: str, lease_seconds: int) -> None:
        cls.model.update(
            lease_until=current_timestamp() + lease_seconds * 1000,
        ).where((cls.model.id == task_id) & (cls.model.lease_owner == worker_id) & (cls.model.status == "running")).execute()

    @classmethod
    @DB.connection_context()
    def update_running(cls, task_id: str, worker_id: str, **fields) -> None:
        fields["update_time"] = current_timestamp()
        fields["update_date"] = datetime_format(datetime.now())
        cls.model.update(fields).where(
            (cls.model.id == task_id)
            & (cls.model.status == "running")
            & (cls.model.lease_owner == worker_id)
        ).execute()

    @classmethod
    @DB.connection_context()
    def finish(cls, task_id: str, worker_id: str, *, status: str, error: str | None = None, **fields) -> None:
        fields.update(
            status=status,
            stage="completed" if status == "succeeded" else fields.get("stage", "failed"),
            error=error,
            finished_at=datetime.now(),
            lease_owner=None,
            lease_until=None,
            update_time=current_timestamp(),
            update_date=datetime_format(datetime.now()),
        )
        cls.model.update(fields).where(
            (cls.model.id == task_id)
            & (cls.model.status == "running")
            & (cls.model.lease_owner == worker_id)
        ).execute()

    @classmethod
    @DB.connection_context()
    def requeue_expired(cls) -> list[str]:
        now = current_timestamp()
        expired = list(
            cls.model.select(cls.model.id).where(
                (cls.model.status == "running")
                & (cls.model.lease_until.is_null(False))
                & (cls.model.lease_until < now)
            )
        )
        if not expired:
            return []
        task_ids = [task.id for task in expired]
        cls.model.update(status="queued", lease_owner=None, lease_until=None).where(cls.model.id.in_(task_ids)).execute()
        return task_ids
