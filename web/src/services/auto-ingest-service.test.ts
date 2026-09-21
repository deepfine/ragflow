import { listAutoIngestTasks, registerAutoIngestTask } from './auto-ingest-service';
import { AutoIngestRejected } from '@/pages/dataset/dataset/auto-ingest';
import request from '@/utils/next-request';

jest.mock('@/utils/next-request', () => ({
  __esModule: true,
  default: { get: jest.fn(), post: jest.fn() },
}));

const axiosResponse = (data: unknown, status = 200) => ({
  data,
  status,
  statusText: '',
  headers: {},
  config: {},
});

describe('Auto Ingest service', () => {
  beforeEach(() => jest.clearAllMocks());

  it('registers a file with the authenticated RAGFlow Dataset API only', async () => {
    (request.post as unknown as jest.Mock).mockResolvedValue(axiosResponse({ code: 0, data: { task_id: 'task-1' } }, 202));
    await registerAutoIngestTask('dataset-1', new File(['pdf'], 'report.pdf'), 'client-1');
    const [url, form] = (request.post as unknown as jest.Mock).mock.calls[0];
    expect(url).toBe('/api/v1/datasets/dataset-1/auto-ingest');
    expect((form as FormData).get('file')).toBeInstanceOf(File);
    expect((form as FormData).get('client_file_id')).toBe('client-1');
  });

  it('lists server-owned tasks and forwards polling abort signals', async () => {
    const controller = new AbortController();
    (request.get as unknown as jest.Mock).mockResolvedValue(axiosResponse({ code: 0, data: [] }));
    await expect(listAutoIngestTasks('dataset-1', controller.signal)).resolves.toEqual([]);
    expect(request.get).toHaveBeenCalledWith('/api/v1/datasets/dataset-1/auto-ingest', {
      signal: controller.signal,
      skipRagflowResponseHandling: true,
    });
  });

  it('reports a server rejection as AutoIngestRejected instead of notifying globally', async () => {
    (request.get as unknown as jest.Mock).mockResolvedValue(
      axiosResponse({ code: 102, message: "User 'u1' lacks permission for dataset 'gone'", data: null }),
    );
    await expect(listAutoIngestTasks('gone')).rejects.toBeInstanceOf(AutoIngestRejected);
  });
});
