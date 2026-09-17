export const AUTO_INGEST_MAX_FILE_SIZE = 200 * 1024 * 1024;

const directExtensions = ['pdf'];
const convertedExtensions = [
  'doc',
  'docx',
  'hwp',
  'xls',
  'xlsx',
  'ppt',
  'pptx',
  'png',
  'jpg',
  'jpeg',
];

export const AUTO_INGEST_EXTENSIONS = [
  ...directExtensions,
  ...convertedExtensions,
] as const;

export type AutoIngestDisplayStatus =
  | 'PROCESSING'
  | 'COMPLETED'
  | 'FAILED';
export type PipelineStatus = 'queued' | 'running' | 'succeeded' | 'failed';

export interface AutoIngestFileTask {
  clientFileId: string;
  fileName: string;
  datasetId: string;
  datasetName: string;
  pipelineId?: string;
  convertJobId?: string;
  ingestJobId?: string;
  docId?: string;
  ragflowDocumentId?: string;
  displayStatus: AutoIngestDisplayStatus;
  error?: string;
  convertSubmitted?: boolean;
  ingestSubmitted?: boolean;
  syncSubmitted?: boolean;
}

export interface PipelineStage {
  status?: PipelineStatus;
  job_id?: string;
  doc_id?: string;
  error?: string;
  ragflow?: { ragflow_document_id?: string };
}

export interface Pipeline {
  pipeline_id: string;
  status: PipelineStatus;
  doc_id?: string;
  error?: string;
  convert?: PipelineStage;
  ingest?: PipelineStage;
  sync?: PipelineStage;
}

export function getAutoIngestExtension(fileName: string) {
  const index = fileName.lastIndexOf('.');
  return index === -1 ? '' : fileName.slice(index + 1).toLowerCase();
}

export function isAutoIngestFileSupported(file: Pick<File, 'name' | 'size'>) {
  return (
    AUTO_INGEST_EXTENSIONS.includes(
      getAutoIngestExtension(file.name) as (typeof AUTO_INGEST_EXTENSIONS)[number],
    ) && file.size <= AUTO_INGEST_MAX_FILE_SIZE
  );
}

export function isPdf(fileName: string) {
  return directExtensions.includes(getAutoIngestExtension(fileName));
}

export function deriveAutoIngestDisplayStatus(
  pipeline: Pick<Pipeline, 'status'>,
): AutoIngestDisplayStatus {
  if (pipeline.status === 'failed') return 'FAILED';
  if (pipeline.status === 'succeeded') return 'COMPLETED';
  return 'PROCESSING';
}

export const isAutoIngestTerminal = (task: AutoIngestFileTask) =>
  task.displayStatus !== 'PROCESSING';

export function getNextAutoIngestAction(
  task: AutoIngestFileTask,
  pipeline: Pipeline,
) {
  if (pipeline.status === 'failed' || pipeline.status === 'succeeded') return;
  if (
    !isPdf(task.fileName) &&
    pipeline.convert?.status === 'succeeded' &&
    !task.ingestJobId &&
    !task.ingestSubmitted
  ) {
    return 'ingest' as const;
  }
  if (pipeline.ingest?.status === 'succeeded' && !task.syncSubmitted) {
    return 'sync' as const;
  }
}

export function taskFromPipeline(
  task: AutoIngestFileTask,
  pipeline: Pipeline,
): AutoIngestFileTask {
  const failedStage = [pipeline.convert, pipeline.ingest, pipeline.sync].find(
    (stage) => stage?.status === 'failed',
  );
  const displayStatus = deriveAutoIngestDisplayStatus(pipeline);
  return {
    ...task,
    convertJobId: pipeline.convert?.job_id || task.convertJobId,
    ingestJobId: pipeline.ingest?.job_id || task.ingestJobId,
    docId:
      pipeline.doc_id || pipeline.sync?.doc_id || pipeline.ingest?.doc_id || task.docId,
    ragflowDocumentId:
      pipeline.sync?.ragflow?.ragflow_document_id || task.ragflowDocumentId,
    displayStatus,
    error:
      displayStatus === 'FAILED'
        ? pipeline.error || failedStage?.error || 'The pipeline failed.'
        : task.error,
  };
}
