"""Server-owned Auto Ingest consumer.

The browser only records a task. This process owns every call to the Manual
RAG service and never receives a browser credential or service API key.
"""

import argparse
import io
import logging
import os
import socket
import time
from dataclasses import dataclass

import requests

from api.db.db_models import close_connection
from api.db.services.auto_ingest_task_service import AutoIngestTaskService
from api.db.services.knowledgebase_service import KnowledgebaseService
from common import settings
from common.log_utils import init_root_logger
from rag.utils.redis_conn import REDIS_CONN

QUEUE_NAME = "auto_ingest"
CONSUMER_GROUP = "auto_ingest_workers"
POLL_INTERVAL_SECONDS = float(os.getenv("AUTO_INGEST_POLL_INTERVAL_SECONDS", "2"))
LEASE_SECONDS = int(os.getenv("AUTO_INGEST_LEASE_SECONDS", "900"))
MAX_HTTP_ATTEMPTS = int(os.getenv("AUTO_INGEST_HTTP_ATTEMPTS", "3"))
PIPELINE_TIMEOUT_SECONDS = int(os.getenv("AUTO_INGEST_PIPELINE_TIMEOUT_SECONDS", "3600"))


class AutoIngestFailure(RuntimeError):
    """An external response that cannot become healthy by retrying."""


@dataclass
class ManualIngestClient:
    base_url: str

    def __post_init__(self):
        self.base_url = self.base_url.rstrip("/")
        self.session = requests.Session()

    def request(self, method: str, path: str, **kwargs) -> dict:
        last_error = None
        for attempt in range(MAX_HTTP_ATTEMPTS):
            try:
                response = self.session.request(method, f"{self.base_url}{path}", timeout=(10, 120), **kwargs)
            except requests.RequestException as exc:
                last_error = exc
            else:
                if response.status_code in (401, 403) or 400 <= response.status_code < 500:
                    raise AutoIngestFailure(f"Manual Ingestion API {method} {path} returned {response.status_code}: {response.text[:500]}")
                if response.status_code < 500:
                    try:
                        return response.json()
                    except ValueError as exc:
                        raise AutoIngestFailure(f"Manual Ingestion API {method} {path} returned invalid JSON") from exc
                last_error = RuntimeError(f"Manual Ingestion API {method} {path} returned {response.status_code}")
            if attempt + 1 < MAX_HTTP_ATTEMPTS:
                time.sleep(2**attempt)
        raise AutoIngestFailure(str(last_error) if last_error else f"Manual Ingestion API {method} {path} failed")


class AutoIngestWorker:
    def __init__(self, worker_id: str, manual_api_url: str):
        self.worker_id = worker_id
        self.manual = ManualIngestClient(manual_api_url)

    def _update(self, task_id: str, **fields) -> None:
        AutoIngestTaskService.update_running(task_id, self.worker_id, **fields)
        AutoIngestTaskService.heartbeat(task_id, self.worker_id, LEASE_SECONDS)

    def _poll_stage(self, task_id: str, pipeline_id: str, kind: str) -> dict:
        deadline = time.monotonic() + PIPELINE_TIMEOUT_SECONDS
        while time.monotonic() < deadline:
            self._update(task_id)
            pipeline = self.manual.request("GET", f"/pipelines/{pipeline_id}")
            stage = pipeline.get(kind) or {}
            if pipeline.get("status") == "failed" or stage.get("status") == "failed":
                raise AutoIngestFailure(stage.get("error") or pipeline.get("error") or f"{kind} failed")
            if stage.get("status") == "succeeded":
                return pipeline
            time.sleep(POLL_INTERVAL_SECONDS)
        raise AutoIngestFailure(f"Timed out waiting for {kind} in pipeline {pipeline_id}")

    @staticmethod
    def _doc_id(pipeline: dict) -> str:
        return str(pipeline.get("doc_id") or (pipeline.get("ingest") or {}).get("doc_id") or "")

    def _post_convert(self, task, payload: bytes) -> tuple[str, str]:
        self._update(task.id, stage="converting")
        response = self.manual.request("POST", "/convert", files={"file": (task.file_name, io.BytesIO(payload))})
        pipeline_id = str(response.get("pipeline_id") or "")
        job_id = str(response.get("job_id") or "")
        if not pipeline_id or not job_id:
            raise AutoIngestFailure("Manual Ingestion convert response omitted pipeline_id or job_id")
        self._update(task.id, pipeline_id=pipeline_id, convert_job_id=job_id)
        self._poll_stage(task.id, pipeline_id, "convert")
        return pipeline_id, job_id

    def _post_ingest(self, task, payload: bytes, dataset_name: str, pipeline_id: str, convert_job_id: str | None) -> dict:
        self._update(task.id, stage="ingesting", pipeline_id=pipeline_id)
        if convert_job_id:
            data = {"source_id": convert_job_id, "pipeline_id": pipeline_id, "dataset_name": dataset_name}
            response = self.manual.request("POST", "/ingest", data=data)
        else:
            data = {"dataset_name": dataset_name, "pipeline_id": pipeline_id}
            response = self.manual.request("POST", "/ingest", data=data, files={"file": (task.file_name, io.BytesIO(payload), "application/pdf")})
        ingest_job_id = str(response.get("job_id") or "")
        response_pipeline_id = str(response.get("pipeline_id") or pipeline_id)
        if not ingest_job_id or not response_pipeline_id:
            raise AutoIngestFailure("Manual Ingestion ingest response omitted pipeline_id or job_id")
        self._update(task.id, pipeline_id=response_pipeline_id, ingest_job_id=ingest_job_id)
        return self._poll_stage(task.id, response_pipeline_id, "ingest")

    def _post_sync(self, task, dataset_name: str, pipeline_id: str, doc_id: str) -> str:
        self._update(task.id, stage="syncing")
        self.manual.request("POST", "/sync", json={"doc_id": doc_id, "dataset_name": dataset_name, "pipeline_id": pipeline_id})
        pipeline = self._poll_stage(task.id, pipeline_id, "sync")
        document_id = str(((pipeline.get("sync") or {}).get("ragflow") or {}).get("ragflow_document_id") or "")
        if not document_id:
            raise AutoIngestFailure("Manual Ingestion sync succeeded without ragflow_document_id")
        return document_id

    def process(self, task_id: str) -> None:
        task = AutoIngestTaskService.claim(task_id, self.worker_id, LEASE_SECONDS)
        if task is None:
            return
        try:
            kb = KnowledgebaseService.get_or_none(id=task.dataset_id, tenant_id=task.tenant_id)
            if kb is None:
                raise AutoIngestFailure("Dataset is no longer available to the task tenant")
            payload = settings.STORAGE_IMPL.get(task.storage_bucket, task.storage_key, task.tenant_id)
            if not payload:
                raise AutoIngestFailure("The temporary upload is unavailable")

            pipeline_id = task.pipeline_id or ""
            convert_job_id = task.convert_job_id
            if task.requires_conversion:
                if not pipeline_id or not convert_job_id:
                    pipeline_id, convert_job_id = self._post_convert(task, payload)
                else:
                    self._poll_stage(task.id, pipeline_id, "convert")
            if not pipeline_id:
                pipeline_id = task.id
            if task.ingest_job_id and pipeline_id:
                pipeline = self._poll_stage(task.id, pipeline_id, "ingest")
            else:
                pipeline = self._post_ingest(task, payload, kb.name, pipeline_id, convert_job_id)
            doc_id = self._doc_id(pipeline)
            if not doc_id:
                raise AutoIngestFailure("Manual Ingestion ingest succeeded without doc_id")
            document_id = self._post_sync(task, kb.name, pipeline_id, doc_id)
            AutoIngestTaskService.finish(
                task.id,
                self.worker_id,
                status="succeeded",
                ragflow_document_id=document_id,
            )
        except Exception as exc:
            logging.exception("Auto Ingest task failed task_id=%s", task_id)
            AutoIngestTaskService.finish(task_id, self.worker_id, status="failed", error=str(exc)[:3000])
        finally:
            try:
                settings.STORAGE_IMPL.rm(task.storage_bucket, task.storage_key, task.tenant_id)
            except Exception:
                logging.exception("Auto Ingest temporary upload cleanup failed task_id=%s", task_id)
            close_connection()

    def consume(self, redis_msg) -> None:
        try:
            message = redis_msg.get_message() or {}
            task_id = str(message.get("task_id") or "")
            if task_id:
                self.process(task_id)
        finally:
            redis_msg.ack()

    def run(self) -> None:
        for task_id in AutoIngestTaskService.requeue_expired():
            REDIS_CONN.queue_product(QUEUE_NAME, {"task_id": task_id})
        for message in REDIS_CONN.get_unacked_iterator([QUEUE_NAME], CONSUMER_GROUP, self.worker_id):
            self.consume(message)
        while True:
            for task_id in AutoIngestTaskService.requeue_expired():
                REDIS_CONN.queue_product(QUEUE_NAME, {"task_id": task_id})
            message = REDIS_CONN.queue_consumer(QUEUE_NAME, CONSUMER_GROUP, self.worker_id)
            if message:
                self.consume(message)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--worker-id", default=f"{socket.gethostname()}-{os.getpid()}")
    args = parser.parse_args()
    manual_api_url = os.getenv("AUTO_INGEST_MANUAL_API_URL", "http://host.docker.internal:8010").strip()
    if not manual_api_url.startswith(("http://", "https://")):
        raise ValueError("AUTO_INGEST_MANUAL_API_URL must be an HTTP(S) URL")
    init_root_logger("auto_ingest_worker")
    settings.init_settings()
    AutoIngestWorker(args.worker_id, manual_api_url).run()


if __name__ == "__main__":
    main()
