import { DatasetExampleApiResponse } from '@/interfaces/database/dataset';
import { ICallDatasetExampleApiRequestBody } from '@/interfaces/request/knowledge';
import { registerNextServer } from '@/utils/register-server';

const DatasetExampleApiPath = '/example-dataset-api';

const datasetExampleService = registerNextServer({
  execute: {
    url: DatasetExampleApiPath,
    method: 'post',
  },
});

export async function callDatasetExampleApi({
  body,
}: ICallDatasetExampleApiRequestBody): Promise<DatasetExampleApiResponse> {
  const response = await datasetExampleService.execute(
    {
      data: body,
      headers: { 'Content-Type': 'text/plain' },
      skipToken: true,
      skipRagflowResponseHandling: true,
    },
    true,
  );

  return response.data;
}
