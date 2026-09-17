import {
  AUTO_INGEST_MAX_FILE_SIZE,
  deriveAutoIngestDisplayStatus,
  getNextAutoIngestAction,
  isAutoIngestFileSupported,
  taskFromPipeline,
  type AutoIngestFileTask,
  type Pipeline,
} from './auto-ingest';

const task = (overrides: Partial<AutoIngestFileTask> = {}): AutoIngestFileTask => ({
  clientFileId: 'client-1',
  fileName: 'report.docx',
  datasetId: 'dataset-1',
  datasetName: 'Dataset',
  pipelineId: 'pipeline-1',
  displayStatus: 'PROCESSING',
  ...overrides,
});

const pipeline = (overrides: Partial<Pipeline> = {}): Pipeline => ({
  pipeline_id: 'pipeline-1',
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

  it('only regards a succeeded pipeline as completed', () => {
    expect(deriveAutoIngestDisplayStatus(pipeline({ status: 'running' }))).toBe('PROCESSING');
    expect(deriveAutoIngestDisplayStatus(pipeline({ status: 'succeeded' }))).toBe('COMPLETED');
    expect(deriveAutoIngestDisplayStatus(pipeline({ status: 'failed' }))).toBe('FAILED');
  });

  it('skips convert for PDF and waits for ingest before sync', () => {
    expect(getNextAutoIngestAction(task({ fileName: 'report.pdf' }), pipeline({ convert: { status: 'succeeded' } }))).toBeUndefined();
    expect(getNextAutoIngestAction(task(), pipeline({ convert: { status: 'succeeded' } }))).toBe('ingest');
    expect(getNextAutoIngestAction(task(), pipeline({ ingest: { status: 'succeeded', doc_id: 'doc-1' } }))).toBe('sync');
  });

  it('does not duplicate downstream requests or continue a failed pipeline', () => {
    expect(getNextAutoIngestAction(task({ ingestSubmitted: true }), pipeline({ convert: { status: 'succeeded' } }))).toBeUndefined();
    expect(getNextAutoIngestAction(task(), pipeline({ status: 'failed', convert: { status: 'succeeded' } }))).toBeUndefined();
  });

  it('uses the live pipeline-level doc_id during refresh recovery', () => {
    expect(taskFromPipeline(task(), pipeline({ doc_id: 'doc-from-pipeline' })).docId).toBe(
      'doc-from-pipeline',
    );
  });
});
