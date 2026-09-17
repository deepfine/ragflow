import type { Pipeline } from '@/pages/dataset/dataset/auto-ingest';

const basePath = '/auto-ingest-api';

export interface AcceptedPipelineResponse {
  status: 'queued';
  job_id: string;
  pipeline_id: string;
  doc_id?: string;
}

export class AutoIngestRequestError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
  ) {
    super(message);
  }
}

const formatDetail = (detail: unknown): string => {
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail)) {
    return detail
      .map((item) =>
        typeof item === 'string'
          ? item
          : typeof item === 'object' && item
            ? String((item as { msg?: string }).msg || JSON.stringify(item))
            : String(item),
      )
      .join('; ');
  }
  return detail ? JSON.stringify(detail) : '';
};

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${basePath}${path}`, init);
  } catch {
    throw new AutoIngestRequestError('Unable to reach the ingest service.');
  }

  const body = await response
    .clone()
    .json()
    .catch(() => ({}));
  if (!response.ok) {
    throw new AutoIngestRequestError(
      formatDetail(body?.detail) || body?.message || response.statusText,
      response.status,
    );
  }
  return body as T;
}

function formPost(path: string, data: FormData) {
  return request<AcceptedPipelineResponse>(path, { method: 'POST', body: data });
}

export function convert(file: File) {
  const form = new FormData();
  form.append('file', file);
  return formPost('/convert', form);
}

export function ingestFile(file: File, datasetName: string) {
  const form = new FormData();
  form.append('file', file);
  form.append('dataset_name', datasetName);
  return formPost('/ingest', form);
}

export function ingestConverted(
  convertJobId: string,
  pipelineId: string,
  datasetName: string,
) {
  const form = new FormData();
  form.append('source_id', convertJobId);
  form.append('pipeline_id', pipelineId);
  form.append('dataset_name', datasetName);
  return formPost('/ingest', form);
}

export function sync(
  docId: string,
  datasetName: string,
  pipelineId: string,
) {
  return request<AcceptedPipelineResponse>('/sync', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ doc_id: docId, dataset_name: datasetName, pipeline_id: pipelineId }),
  });
}

export function fetchPipeline(pipelineId: string) {
  return request<Pipeline>(`/pipelines/${encodeURIComponent(pipelineId)}`);
}
