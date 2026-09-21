import { listAutoIngestTasks, registerAutoIngestTask } from '@/services/auto-ingest-service';
import { useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PropsWithChildren,
} from 'react';
import { AutoIngestRejected, isAutoIngestTerminal, taskFromServer, type AutoIngestFileTask } from '@/pages/dataset/dataset/auto-ingest';

const pollingIntervalMs = 1500;
const shutdownEvent = 'auto-ingest:shutdown';
const documentListQueryKey = 'fetchDocumentList';

type AutoIngestContextValue = {
  tasks: AutoIngestFileTask[];
  start: (datasetId: string, files: File[]) => Promise<void>;
  watchDataset: (datasetId: string) => void;
  unwatchDataset: (datasetId: string) => void;
};

const AutoIngestContext = createContext<AutoIngestContextValue | undefined>(undefined);

const newClientFileId = () => globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`;

export function stopAutoIngestOrchestrator() {
  window.dispatchEvent(new Event(shutdownEvent));
}

export function AutoIngestProvider({ children }: PropsWithChildren) {
  const queryClient = useQueryClient();
  const [tasks, setTasks] = useState<AutoIngestFileTask[]>([]);
  const [datasets, setDatasets] = useState<string[]>([]);
  const tasksRef = useRef(tasks);
  const datasetsRef = useRef(datasets);
  const requests = useRef(new Set<AbortController>());
  const polling = useRef(new Set<string>());
  const starting = useRef(new Set<string>());
  const stopped = useRef(false);

  const commit = useCallback((next: AutoIngestFileTask[]) => {
    tasksRef.current = next;
    setTasks(next);
  }, []);

  const watchDataset = useCallback((datasetId: string) => {
    if (!datasetId) return;
    stopped.current = false;
    if (datasetsRef.current.includes(datasetId)) return;
    const next = [...datasetsRef.current, datasetId];
    datasetsRef.current = next;
    setDatasets(next);
  }, []);

  const unwatchDataset = useCallback((datasetId: string) => {
    if (!datasetsRef.current.includes(datasetId)) return;
    const next = datasetsRef.current.filter((id) => id !== datasetId);
    datasetsRef.current = next;
    setDatasets(next);
    commit(tasksRef.current.filter((task) => task.datasetId !== datasetId));
  }, [commit]);

  const pollDataset = useCallback(async (datasetId: string) => {
    if (stopped.current || polling.current.has(datasetId)) return;
    polling.current.add(datasetId);
    const controller = new AbortController();
    requests.current.add(controller);
    try {
      const remote = await listAutoIngestTasks(datasetId, controller.signal);
      if (stopped.current) return;
      const nextForDataset = remote.map(taskFromServer);
      const prior = tasksRef.current;
      const next = [
        ...prior.filter((task) => task.datasetId !== datasetId),
        ...nextForDataset,
      ];
      commit(next);
      if (nextForDataset.some((task) => task.displayStatus === 'COMPLETED' && !prior.some((old) => old.taskId === task.taskId && old.displayStatus === 'COMPLETED'))) {
        await queryClient.invalidateQueries({ queryKey: [documentListQueryKey, datasetId] });
      }
    } catch (error) {
      // The server is authoritative. A rejected read means the dataset is gone or
      // unreadable for this user, so stop watching it. Transport failures retry.
      if (!stopped.current && error instanceof AutoIngestRejected) unwatchDataset(datasetId);
    } finally {
      requests.current.delete(controller);
      polling.current.delete(datasetId);
    }
  }, [commit, queryClient, unwatchDataset]);

  const poll = useCallback(() => {
    if (stopped.current) return;
    for (const datasetId of datasetsRef.current) void pollDataset(datasetId);
  }, [pollDataset]);

  useEffect(() => {
    poll();
    const timer = setInterval(() => {
      if (tasksRef.current.some((task) => !isAutoIngestTerminal(task))) poll();
    }, pollingIntervalMs);
    return () => clearInterval(timer);
  }, [datasets, poll]);

  useEffect(() => {
    const stop = () => {
      stopped.current = true;
      for (const controller of requests.current) controller.abort();
      requests.current.clear();
      polling.current.clear();
      starting.current.clear();
      datasetsRef.current = [];
      setDatasets([]);
      commit([]);
    };
    window.addEventListener(shutdownEvent, stop);
    return () => {
      window.removeEventListener(shutdownEvent, stop);
      for (const controller of requests.current) controller.abort();
      requests.current.clear();
    };
  }, [commit]);

  const start = useCallback(async (datasetId: string, files: File[]) => {
    if (!datasetId) throw new Error('Dataset ID is required.');
    watchDataset(datasetId);
    const results = await Promise.allSettled(files.map(async (file) => {
      const clientFileId = newClientFileId();
      const key = `${datasetId}:${clientFileId}`;
      if (starting.current.has(key)) return;
      starting.current.add(key);
      try {
        return await registerAutoIngestTask(datasetId, file, clientFileId);
      } finally {
        starting.current.delete(key);
      }
    }));
    const failed = results.find((result): result is PromiseRejectedResult => result.status === 'rejected');
    await pollDataset(datasetId);
    if (failed) throw failed.reason;
  }, [pollDataset, watchDataset]);

  const value = useMemo(
    () => ({ tasks, start, watchDataset, unwatchDataset }),
    [start, tasks, unwatchDataset, watchDataset],
  );
  return <AutoIngestContext.Provider value={value}>{children}</AutoIngestContext.Provider>;
}

export function useAutoIngestOrchestrator() {
  const value = useContext(AutoIngestContext);
  if (!value) throw new Error('useAutoIngestOrchestrator must be used within AutoIngestProvider.');
  return value;
}
