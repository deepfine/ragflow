import { Badge } from '@/components/ui/badge';
import { Loader2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  AutoIngestFileTask,
} from './auto-ingest';

export function AutoIngestStatusCell({ file }: { file: AutoIngestFileTask }) {
  const { t } = useTranslation();
  const status = file.displayStatus;
  if (status === 'PROCESSING') {
    return (
      <Badge variant="secondary" data-testid="auto-ingest-status" data-state={status}>
        <Loader2 className="mr-1 size-3 animate-spin" />
        {t('knowledgeDetails.autoIngestProcessing')}
      </Badge>
    );
  }
  return (
    <Badge
      variant={status === 'COMPLETED' ? 'success' : 'destructive'}
      data-testid="auto-ingest-status"
      data-state={status}
      title={file.error}
    >
      {status === 'COMPLETED'
        ? t('knowledgeDetails.autoIngestCompleted')
        : t('knowledgeDetails.autoIngestFailed')}
    </Badge>
  );
}
