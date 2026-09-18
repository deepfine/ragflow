import {
  AUTO_INGEST_MAX_FILE_SIZE,
  deriveAutoIngestDisplayStatus,
  isAutoIngestFileSupported,
  taskFromServer,
  type AutoIngestTaskResponse,
} from './auto-ingest';

const serverTask = (overrides: Partial<AutoIngestTaskResponse> = {}): AutoIngestTaskResponse => ({
  task_id: 'task-1',
  client_file_id: 'client-1',
  file_name: 'report.docx',
  dataset_id: 'dataset-1',
  stage: 'queued',
  status: 'running',
  ...overrides,
});

describe('Auto Ingest contract helpers', () => {
  it.each([
    'pdf', 'doc', 'DOCX', 'hwp', 'xls', 'XLSX', 'ppt', 'PPTX', 'png', 'JpG', 'jpeg',
  ])('accepts supported extension %s regardless of MIME type', (extension) => {
    expect(isAutoIngestFileSupported({ name: `document.${extension}`, size: 1 } as File)).toBe(true);
  });

  it.each(['hwpx', 'txt', 'zip', ''])('rejects unsupported extension %s', (extension) => {
    expect(isAutoIngestFileSupported({ name: `document${extension ? `.${extension}` : ''}`, size: 1 } as File)).toBe(false);
  });

  it('rejects files larger than 200MB before requesting the service', () => {
    expect(isAutoIngestFileSupported({ name: 'large.pdf', size: AUTO_INGEST_MAX_FILE_SIZE + 1 } as File)).toBe(false);
  });

  it('only regards a synced server task with a RAGFlow document as completed', () => {
    expect(deriveAutoIngestDisplayStatus(serverTask({ status: 'running' }))).toBe('PROCESSING');
    expect(deriveAutoIngestDisplayStatus(serverTask({ status: 'succeeded' }))).toBe('PROCESSING');
    expect(deriveAutoIngestDisplayStatus(serverTask({ status: 'succeeded', ragflow_document_id: 'doc-1' }))).toBe('COMPLETED');
    expect(deriveAutoIngestDisplayStatus(serverTask({ status: 'failed' }))).toBe('FAILED');
  });

  it('maps server tasks without retaining client-side execution fields', () => {
    expect(taskFromServer(serverTask({ pipeline_id: 'pipeline-1', ragflow_document_id: 'doc-1' }))).toEqual(expect.objectContaining({
      taskId: 'task-1', pipelineId: 'pipeline-1', ragflowDocumentId: 'doc-1', displayStatus: 'PROCESSING',
    }));
  });
});
