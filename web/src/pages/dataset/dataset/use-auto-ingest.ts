import { useAutoIngestOrchestrator } from '@/providers/auto-ingest-provider';
import { useCallback, useEffect, useMemo } from 'react';
import { useParams } from 'react-router';

export function useAutoIngest() {
  const { id: datasetId } = useParams();
  const { tasks, start, watchDataset, unwatchDataset } = useAutoIngestOrchestrator();
  useEffect(() => {
    if (!datasetId) return;
    watchDataset(datasetId);
    // Tasks live on the server, so leaving the page only needs to stop the reads.
    return () => unwatchDataset(datasetId);
  }, [datasetId, unwatchDataset, watchDataset]);
  const autoIngestFiles = useMemo(
    () => tasks.filter((task) => task.datasetId === datasetId),
    [datasetId, tasks],
  );
  const startAutoIngest = useCallback(
    (files: File[]) => start(datasetId || '', files),
    [datasetId, start],
  );
  return { autoIngestFiles, startAutoIngest };
}
