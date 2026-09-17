import { DocumentApiAction } from '@/hooks/use-document-request';
import {
  AutoIngestRequestError,
  convert,
  fetchPipeline,
  ingestConverted,
  ingestFile,
  sync,
} from '@/services/auto-ingest-service';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router';
import {
  type AutoIngestFileTask,
  getNextAutoIngestAction,
  isAutoIngestTerminal,
  isPdf,
  taskFromPipeline,
  type Pipeline,
} from './auto-ingest';

const pollingIntervalMs = 1500;
const storageKey = (datasetId: string) => `auto-ingest:active:${datasetId}`;

function readTasks(datasetId?: string): AutoIngestFileTask[] {
  if (!datasetId) return [];
  try {
    const value = localStorage.getItem(storageKey(datasetId));
    const tasks = value ? JSON.parse(value) : [];
    return Array.isArray(tasks)
      ? tasks.filter((task) => task?.datasetId === datasetId && task.pipelineId)
      : [];
  } catch {
    return [];
  }
}

function persistTasks(datasetId: string, tasks: AutoIngestFileTask[]) {
  try {
    const active = tasks.filter(
      (task) => task.datasetId === datasetId && !isAutoIngestTerminal(task),
    );
    if (active.length) localStorage.setItem(storageKey(datasetId), JSON.stringify(active));
    else localStorage.removeItem(storageKey(datasetId));
  } catch {
    // Storage is a refresh convenience; a full quota must not interrupt ingestion.
  }
}

function newClientFileId() {
  return globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`;
}

export function useAutoIngest(datasetName?: string) {
  const { id: datasetId } = useParams();
  const queryClient = useQueryClient();
  const [tasks, setTasks] = useState<AutoIngestFileTask[]>(() => readTasks(datasetId));
  const submittedActions = useRef(new Set<string>());
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    setTasks(readTasks(datasetId));
    submittedActions.current.clear();
  }, [datasetId]);

  const updateTasks = useCallback(
    (updater: (current: AutoIngestFileTask[]) => AutoIngestFileTask[]) => {
      if (!datasetId || !mounted.current) return;
      setTasks((current) => {
        const next = updater(current);
        persistTasks(datasetId, next);
        return next;
      });
    },
    [datasetId],
  );

  const replaceTask = useCallback(
    (nextTask: AutoIngestFileTask) => {
      updateTasks((current) =>
        current.map((task) =>
          task.clientFileId === nextTask.clientFileId ? nextTask : task,
        ),
      );
    },
    [updateTasks],
  );

  const markFailed = useCallback(
    (task: AutoIngestFileTask, error: unknown) => {
      replaceTask({
        ...task,
        displayStatus: 'FAILED',
        error: error instanceof Error ? error.message : 'The pipeline failed.',
      });
    },
    [replaceTask],
  );

  const postNextStep = useCallback(
    async (task: AutoIngestFileTask, pipeline: Pipeline) => {
      if (pipeline.status === 'failed' || pipeline.status === 'succeeded') return;
      const action = getNextAutoIngestAction(task, pipeline);
      if (!action || !task.pipelineId) return;
      const pipelineId = task.pipelineId;

      const key = `${task.clientFileId}:${action}`;
      if (submittedActions.current.has(key)) return;
      submittedActions.current.add(key);
      const prepared = {
        ...task,
        ...(action === 'ingest' ? { ingestSubmitted: true } : { syncSubmitted: true }),
      };
      replaceTask(prepared);

      try {
        if (action === 'ingest') {
          const accepted = await ingestConverted(
            prepared.convertJobId || pipeline.convert?.job_id || '',
            pipelineId,
            prepared.datasetName,
          );
          replaceTask({ ...prepared, ingestJobId: accepted.job_id, docId: accepted.doc_id || prepared.docId });
        } else {
          const docId = prepared.docId || pipeline.ingest?.doc_id;
          if (!docId) throw new Error('The ingest service did not provide a document ID.');
          await sync(docId, prepared.datasetName, pipelineId);
          replaceTask({ ...prepared, docId });
        }
      } catch (error) {
        markFailed(prepared, error);
      }
    },
    [markFailed, replaceTask],
  );

  const pollTasks = useCallback(async () => {
    const active = tasks.filter((task) => task.pipelineId && !isAutoIngestTerminal(task));
    if (!active.length) return tasks;

    const next = await Promise.all(
      active.map(async (task) => {
        try {
          const pipeline = await fetchPipeline(task.pipelineId!);
          const updated = taskFromPipeline(task, pipeline);
          if (!isAutoIngestTerminal(updated)) void postNextStep(updated, pipeline);
          return updated;
        } catch (error) {
          if (error instanceof AutoIngestRequestError && [401, 403].includes(error.status || 0)) {
            return { ...task, displayStatus: 'FAILED' as const, error: error.message };
          }
          // A failed status request is transient. Preserve the task and retry next interval.
          return task;
        }
      }),
    );
    const byId = new Map(next.map((task) => [task.clientFileId, task]));
    const merged = tasks.map((task) => byId.get(task.clientFileId) || task);
    if (mounted.current && datasetId) {
      setTasks(merged);
      persistTasks(datasetId, merged);
      const shouldRefreshDocuments = merged.some(
        (task, index) =>
          task.ragflowDocumentId && task.ragflowDocumentId !== tasks[index]?.ragflowDocumentId,
      );
      if (shouldRefreshDocuments) {
        queryClient.invalidateQueries({ queryKey: [DocumentApiAction.FetchDocumentList] });
      }
    }
    return merged;
  }, [datasetId, postNextStep, queryClient, tasks]);

  const query = useQuery({
    queryKey: ['auto-ingest', datasetId, tasks.map((task) => task.pipelineId).join(',')],
    enabled: Boolean(datasetId && tasks.some((task) => !isAutoIngestTerminal(task))),
    retry: false,
    queryFn: pollTasks,
    refetchInterval: (state) =>
      state.state.data?.some((task) => !isAutoIngestTerminal(task))
        ? pollingIntervalMs
        : false,
  });

  const startAutoIngest = useCallback(
    async (files: File[]) => {
      if (!datasetId) throw new Error('Dataset ID is required.');
      if (!datasetName) throw new Error('Dataset name is required before starting Auto Ingest.');
      const results = await Promise.allSettled(
        files.map(async (file) => {
          const accepted = isPdf(file.name)
            ? await ingestFile(file, datasetName)
            : await convert(file);
          return {
            clientFileId: newClientFileId(),
            fileName: file.name,
            datasetId,
            datasetName,
            pipelineId: accepted.pipeline_id,
            convertJobId: isPdf(file.name) ? undefined : accepted.job_id,
            ingestJobId: isPdf(file.name) ? accepted.job_id : undefined,
            docId: accepted.doc_id,
            displayStatus: 'PROCESSING' as const,
            convertSubmitted: !isPdf(file.name),
            ingestSubmitted: isPdf(file.name),
          } satisfies AutoIngestFileTask;
        }),
      );
      const started = results.flatMap((result) =>
        result.status === 'fulfilled' ? [result.value] : [],
      );
      updateTasks((current) => [...current, ...started]);
      const rejected = results.find(
        (result): result is PromiseRejectedResult => result.status === 'rejected',
      );
      if (rejected) throw rejected.reason;
      await queryClient.invalidateQueries({ queryKey: ['auto-ingest', datasetId] });
    },
    [datasetId, datasetName, queryClient, updateTasks],
  );

  const autoIngestFiles = useMemo(() => tasks, [tasks]);
  return {
    autoIngestFiles,
    startAutoIngest,
    pollingError: query.error,
  };
}
