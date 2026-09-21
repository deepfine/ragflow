import { AutoIngestRejected, type AutoIngestTaskResponse } from '@/pages/dataset/dataset/auto-ingest';
import request from '@/utils/next-request';
import type { AxiosResponse } from 'axios';

const path = (datasetId: string) => `/api/v1/datasets/${encodeURIComponent(datasetId)}/auto-ingest`;

type RAGFlowResponse<T> = { code: number; message?: string; data: T };

function responseData<T>(response: AxiosResponse<RAGFlowResponse<T>>): T {
  const body = response.data;
  if (body.code !== 0) throw new AutoIngestRejected(body.code, body.message || 'Auto Ingest request failed.');
  return body.data;
}

export async function registerAutoIngestTask(datasetId: string, file: File, clientFileId: string) {
  const form = new FormData();
  form.append('file', file);
  form.append('client_file_id', clientFileId);
  const response = await request.post<RAGFlowResponse<AutoIngestTaskResponse>>(path(datasetId), form);
  return responseData(response);
}

export async function listAutoIngestTasks(datasetId: string, signal?: AbortSignal) {
  const response = await request.get<RAGFlowResponse<AutoIngestTaskResponse[]>>(path(datasetId), {
    signal,
    skipRagflowResponseHandling: true,
  });
  return responseData(response);
}
