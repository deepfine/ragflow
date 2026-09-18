import { useAutoIngestOrchestrator } from '@/providers/auto-ingest-provider';
import { useCallback, useEffect, useMemo } from 'react';
import { useParams } from 'react-router';

export function useAutoIngest() {
  const { id: datasetId } = useParams();
  const { tasks, start, watchDataset } = useAutoIngestOrchestrator();
  useEffect(() => {
    if (datasetId) watchDataset(datasetId);
  }, [datasetId, watchDataset]);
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
