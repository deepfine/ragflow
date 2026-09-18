from types import SimpleNamespace
from unittest.mock import Mock

from rag.svr.auto_ingest_worker import AutoIngestWorker


def _worker():
    worker = AutoIngestWorker.__new__(AutoIngestWorker)
    worker.worker_id = "worker-1"
    worker.manual = SimpleNamespace(request=Mock())
    worker._update = Mock()
    worker._poll_stage = Mock()
    return worker


def test_non_pdf_stages_call_manual_api_in_order():
    worker = _worker()
    task = SimpleNamespace(id="task-1", file_name="report.docx")
    worker.manual.request.side_effect = [
        {"pipeline_id": "pipeline-1", "job_id": "convert-1"},
        {"pipeline_id": "pipeline-1", "job_id": "ingest-1"},
        {"job_id": "sync-1"},
    ]
    worker._poll_stage.side_effect = [
        {"convert": {"status": "succeeded"}},
        {"doc_id": "manual-doc", "ingest": {"status": "succeeded"}},
        {"sync": {"status": "succeeded", "ragflow": {"ragflow_document_id": "ragflow-doc"}}},
    ]

    pipeline_id, convert_job_id = worker._post_convert(task, b"office")
    pipeline = worker._post_ingest(task, b"office", "Dataset", pipeline_id, convert_job_id)
    document_id = worker._post_sync(task, "Dataset", pipeline_id, worker._doc_id(pipeline))

    assert document_id == "ragflow-doc"
    assert [call.args[:2] for call in worker.manual.request.call_args_list] == [
        ("POST", "/convert"),
        ("POST", "/ingest"),
        ("POST", "/sync"),
    ]


def test_pdf_skips_convert_and_sync_only_completes_with_ragflow_document_id():
    worker = _worker()
    task = SimpleNamespace(id="task-1", file_name="report.pdf")
    worker.manual.request.side_effect = [
        {"pipeline_id": "pipeline-1", "job_id": "ingest-1"},
        {"job_id": "sync-1"},
    ]
    worker._poll_stage.side_effect = [
        {"doc_id": "manual-doc", "ingest": {"status": "succeeded"}},
        {"sync": {"status": "succeeded", "ragflow": {"ragflow_document_id": "ragflow-doc"}}},
    ]

    pipeline = worker._post_ingest(task, b"pdf", "Dataset", "pipeline-1", None)
    document_id = worker._post_sync(task, "Dataset", "pipeline-1", worker._doc_id(pipeline))

    assert document_id == "ragflow-doc"
    assert [call.args[:2] for call in worker.manual.request.call_args_list] == [
        ("POST", "/ingest"),
        ("POST", "/sync"),
    ]
