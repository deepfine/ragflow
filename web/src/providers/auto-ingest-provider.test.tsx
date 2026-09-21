import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, waitFor } from '@testing-library/react';
import { StrictMode } from 'react';
import { AutoIngestProvider, stopAutoIngestOrchestrator, useAutoIngestOrchestrator } from './auto-ingest-provider';
import { listAutoIngestTasks, registerAutoIngestTask } from '@/services/auto-ingest-service';
import { AutoIngestRejected } from '@/pages/dataset/dataset/auto-ingest';

(globalThis as any).React = jest.requireActual('react');

jest.mock('@/services/auto-ingest-service', () => ({
  listAutoIngestTasks: jest.fn(),
  registerAutoIngestTask: jest.fn(),
}));

const pollingIntervalMs = 1500;
const listed = listAutoIngestTasks as jest.Mock;
const registered = registerAutoIngestTask as jest.Mock;
let orchestrator: any;

function Probe() {
  orchestrator = useAutoIngestOrchestrator();
  return null;
}

function renderProvider(strict = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const tree = <QueryClientProvider client={client}><AutoIngestProvider><Probe /></AutoIngestProvider></QueryClientProvider>;
  return render(strict ? <StrictMode>{tree}</StrictMode> : tree);
}

const task = (overrides = {}) => ({
  task_id: 'task-1', client_file_id: 'client-1', file_name: 'report.pdf', dataset_id: 'dataset-1', status: 'running', ...overrides,
});

describe('AutoIngestProvider', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    listed.mockResolvedValue([]);
    registered.mockResolvedValue(task());
  });

  afterEach(() => {
    jest.runOnlyPendingTimers();
    jest.useRealTimers();
  });

  it('starts only the RAGFlow task registration API and then reads server state', async () => {
    renderProvider();
    await act(async () => orchestrator.start('dataset-1', [new File(['pdf'], 'report.pdf')]));
    expect(registered).toHaveBeenCalledTimes(1);
    expect(listed).toHaveBeenCalledWith('dataset-1', expect.anything());
  });

  it('recovers tasks from the Dataset endpoint without localStorage', async () => {
    listed.mockResolvedValue([task({ status: 'succeeded', ragflow_document_id: 'document-1' })]);
    renderProvider();
    act(() => orchestrator.watchDataset('dataset-1'));
    await waitFor(() => expect(orchestrator.tasks).toEqual([expect.objectContaining({ taskId: 'task-1', displayStatus: 'COMPLETED' })]));
  });

  it('stops polling and aborts only browser status requests on logout', async () => {
    let signal: AbortSignal | undefined;
    listed.mockImplementation((_datasetId: string, requestSignal?: AbortSignal) => {
      signal = requestSignal;
      return new Promise((_, reject) => requestSignal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))));
    });
    renderProvider();
    act(() => orchestrator.watchDataset('dataset-1'));
    await act(async () => Promise.resolve());
    act(() => stopAutoIngestOrchestrator());
    expect(signal?.aborted).toBe(true);
    expect(registered).not.toHaveBeenCalled();
  });

  it('does not duplicate a Save registration under StrictMode', async () => {
    renderProvider(true);
    await act(async () => orchestrator.start('dataset-1', [new File(['pdf'], 'report.pdf')]));
    expect(registered).toHaveBeenCalledTimes(1);
  });

  it('stops watching a dataset the server rejects and keeps polling the healthy one', async () => {
    listed.mockImplementation(async (datasetId: string) => {
      if (datasetId === 'gone') throw new AutoIngestRejected(102, "User 'u1' lacks permission for dataset 'gone'");
      return [task({ status: 'running' })];
    });
    renderProvider();
    act(() => {
      orchestrator.watchDataset('gone');
      orchestrator.watchDataset('dataset-1');
    });
    const callsFor = (datasetId: string) => listed.mock.calls.filter(([id]: [string]) => id === datasetId).length;
    await waitFor(() => expect(callsFor('gone')).toBe(1));
    await act(async () => {
      jest.advanceTimersByTime(pollingIntervalMs * 3);
    });
    expect(callsFor('gone')).toBe(1);
    expect(callsFor('dataset-1')).toBeGreaterThan(1);
  });
});
