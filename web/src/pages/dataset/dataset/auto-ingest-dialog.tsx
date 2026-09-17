import { FileUploader } from '@/components/file-uploader';
import { Button, ButtonLoading } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AUTO_INGEST_MAX_FILE_SIZE,
  getAutoIngestExtension,
  isAutoIngestFileSupported,
} from './auto-ingest';

interface AutoIngestDialogProps {
  hideModal: () => void;
  onSave: (files: File[]) => Promise<unknown>;
}

export function AutoIngestDialog({ hideModal, onSave }: AutoIngestDialogProps) {
  const { t } = useTranslation();
  const [files, setFiles] = useState<File[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();
  const submitting = useRef(false);

  const selectFiles = (nextFiles: File[]) => {
    const invalid = nextFiles.find((file) => !isAutoIngestFileSupported(file));
    if (invalid) {
      const extension = getAutoIngestExtension(invalid.name);
      setError(
        invalid.size > AUTO_INGEST_MAX_FILE_SIZE
          ? t('knowledgeDetails.autoIngestFileTooLarge', { name: invalid.name })
          : t('knowledgeDetails.autoIngestUnsupportedFile', {
              name: invalid.name,
              extension: extension || t('common.unknown'),
            }),
      );
      setFiles(nextFiles.filter(isAutoIngestFileSupported));
      return;
    }
    setError(undefined);
    setFiles(nextFiles);
  };

  const submit = async () => {
    if (submitting.current || files.length === 0) return;
    submitting.current = true;
    setLoading(true);
    try {
      await onSave(files);
      hideModal();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('knowledgeDetails.autoIngestStartFailed'));
    } finally {
      submitting.current = false;
      setLoading(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !loading && hideModal()}>
      <DialogContent data-testid="auto-ingest-dialog">
        <DialogHeader>
          <DialogTitle>{t('knowledgeDetails.autoIngest')}</DialogTitle>
          <DialogDescription>
            {t('knowledgeDetails.autoIngestDescription')}
          </DialogDescription>
        </DialogHeader>
        <FileUploader
          value={files}
          onValueChange={selectFiles}
          accept={{
            'application/pdf': ['.pdf'],
            'application/msword': ['.doc'],
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'],
            'application/x-hwp': ['.hwp'],
            'application/vnd.ms-excel': ['.xls'],
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
            'application/vnd.ms-powerpoint': ['.ppt'],
            'application/vnd.openxmlformats-officedocument.presentationml.presentation': ['.pptx'],
            'image/png': ['.png'],
            'image/jpeg': ['.jpg', '.jpeg'],
          }}
          maxSize={AUTO_INGEST_MAX_FILE_SIZE}
          multiple
          title={t('knowledgeDetails.autoIngestSelectFiles')}
          data-testid="auto-ingest-dropzone"
        />
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" disabled={loading} onClick={hideModal}>
            {t('common.cancel')}
          </Button>
          <ButtonLoading
            type="button"
            loading={loading}
            disabled={files.length === 0}
            onClick={submit}
          >
            {t('common.save')}
          </ButtonLoading>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
