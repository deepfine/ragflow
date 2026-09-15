import request from '@/utils/next-request';
import { callDatasetExampleApi } from './dataset-example-service';

jest.mock('@/utils/next-request', () => ({
  __esModule: true,
  default: jest.fn(),
}));

const requestMock = request as unknown as jest.Mock;

describe('dataset example service', () => {
  beforeEach(() => {
    requestMock.mockReset();
  });

  it('posts the raw body without a RAGFlow token', async () => {
    requestMock.mockResolvedValue({ data: 'echoed' });

    await expect(callDatasetExampleApi({ body: 'hello' })).resolves.toBe(
      'echoed',
    );
    expect(requestMock).toHaveBeenCalledWith({
      url: '/example-dataset-api',
      method: 'post',
      data: 'hello',
      headers: { 'Content-Type': 'text/plain' },
      skipToken: true,
      skipRagflowResponseHandling: true,
    });
  });
});
