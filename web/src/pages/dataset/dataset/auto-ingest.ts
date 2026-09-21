/** The server answered, and it rejected the request. Retrying cannot fix it. */
export class AutoIngestRejected extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message);
    this.name = 'AutoIngestRejected';
  }
}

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
  taskId?: string;
  clientFileId: string;
  fileName: string;
  datasetId: string;
  pipelineId?: string;
  ragflowDocumentId?: string;
  displayStatus: AutoIngestDisplayStatus;
  error?: string;
}

export interface AutoIngestTaskResponse {
  task_id: string;
  client_file_id: string;
  file_name: string;
  dataset_id: string;
  pipeline_id?: string;
  stage: 'queued' | 'converting' | 'ingesting' | 'syncing' | 'completed' | 'failed';
  status: PipelineStatus;
  error?: string;
  ragflow_document_id?: string;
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

export function deriveAutoIngestDisplayStatus(task: Pick<AutoIngestTaskResponse, 'status' | 'ragflow_document_id'>): AutoIngestDisplayStatus {
  if (task.status === 'failed') return 'FAILED';
  if (task.status === 'succeeded' && task.ragflow_document_id) return 'COMPLETED';
  return 'PROCESSING';
}

export const isAutoIngestTerminal = (task: AutoIngestFileTask) =>
  task.displayStatus !== 'PROCESSING';

export function taskFromServer(task: AutoIngestTaskResponse): AutoIngestFileTask {
  const displayStatus = deriveAutoIngestDisplayStatus(task);
  return {
    taskId: task.task_id,
    clientFileId: task.client_file_id,
    fileName: task.file_name,
    datasetId: task.dataset_id,
    pipelineId: task.pipeline_id,
    ragflowDocumentId: task.ragflow_document_id,
    displayStatus,
    error: task.error,
  };
}
