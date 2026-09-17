import {
  AutoIngestRequestError,
  convert,
  ingestConverted,
  ingestFile,
  sync,
} from './auto-ingest-service';

const accepted = { status: 'queued', job_id: 'job-1', pipeline_id: 'pipeline-1', doc_id: 'doc-1' };
const response = (body: unknown, status = 202) =>
  ({
    ok: status >= 200 && status < 300,
    status,
    statusText: '',
    clone: () => ({ json: async () => body }),
  }) as Response;

describe('Auto Ingest service', () => {
  beforeEach(() => {
    global.fetch = jest.fn().mockResolvedValue(
      response(accepted),
    );
  });

  it('sends PDF straight to ingest with the dataset name', async () => {
    await ingestFile(new File(['pdf'], 'report.PDF'), 'My dataset');
    const [url, request] = (global.fetch as jest.Mock).mock.calls[0];
    expect(url).toBe('/auto-ingest-api/ingest');
    expect((request.body as FormData).get('file')).toBeInstanceOf(File);
    expect((request.body as FormData).get('dataset_name')).toBe('My dataset');
  });

  it('uses convert then source_id/pipeline_id for converted files', async () => {
    await convert(new File(['docx'], 'report.docx'));
    expect((global.fetch as jest.Mock).mock.calls[0][0]).toBe('/auto-ingest-api/convert');
    await ingestConverted('convert-job', 'pipeline-1', 'My dataset');
    const form = (global.fetch as jest.Mock).mock.calls[1][1].body as FormData;
    expect(form.get('source_id')).toBe('convert-job');
    expect(form.get('pipeline_id')).toBe('pipeline-1');
  });

  it('sends sync as JSON and preserves FastAPI detail errors', async () => {
    await sync('doc-1', 'My dataset', 'pipeline-1');
    const [, request] = (global.fetch as jest.Mock).mock.calls[0];
    expect(request.headers['Content-Type']).toBe('application/json');
    expect(JSON.parse(request.body)).toEqual({ doc_id: 'doc-1', dataset_name: 'My dataset', pipeline_id: 'pipeline-1' });

    (global.fetch as jest.Mock).mockResolvedValueOnce(
      response({ detail: [{ msg: 'invalid source' }] }, 422),
    );
    await expect(convert(new File(['bad'], 'bad.docx'))).rejects.toEqual(
      expect.objectContaining<Partial<AutoIngestRequestError>>({ status: 422, message: 'invalid source' }),
    );
  });
});
