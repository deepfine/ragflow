import { Button, ButtonLoading } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Textarea } from '@/components/ui/textarea';
import { DatasetExampleApiResponse } from '@/interfaces/database/dataset';
import { ICallDatasetExampleApiRequestBody } from '@/interfaces/request/knowledge';
import { zodResolver } from '@hookform/resolvers/zod';
import axios from 'axios';
import { useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';

const FormId = 'custom-dataset-api-form';

interface CustomDatasetApiDialogProps {
  hideModal: () => void;
  onExecute: (
    request: ICallDatasetExampleApiRequestBody,
  ) => Promise<DatasetExampleApiResponse>;
}

function getErrorMessage(error: unknown, fallback: string) {
  if (axios.isAxiosError(error)) {
    if (!error.response) return fallback;

    const responseData = error.response?.data;
    if (typeof responseData === 'string' && responseData.trim()) {
      const trimmedResponse = responseData.trim();
      if (!/<(?:!doctype|html|head|body)\b/i.test(trimmedResponse)) {
        return trimmedResponse;
      }
      return fallback;
    }
    if (responseData && typeof responseData === 'object') {
      const message = responseData.message ?? responseData.detail;
      if (typeof message === 'string' && message.trim()) {
        return message;
      }
    }
  }

  if (error instanceof Error && error.message) {
    return error.message;
  }

  return fallback;
}

export function CustomDatasetApiDialog({
  hideModal,
  onExecute,
}: CustomDatasetApiDialogProps) {
  const { t } = useTranslation();
  const submittingRef = useRef(false);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<string>();
  const [error, setError] = useState<string>();

  const FormSchema = z.object({
    body: z
      .string()
      .trim()
      .min(1, t('knowledgeDetails.customDatasetApiBodyRequired')),
  });

  const form = useForm<z.infer<typeof FormSchema>>({
    resolver: zodResolver(FormSchema),
    defaultValues: { body: '' },
  });

  const onSubmit = async (data: z.infer<typeof FormSchema>) => {
    if (submittingRef.current) return;

    submittingRef.current = true;
    setLoading(true);
    setResult(undefined);
    setError(undefined);

    try {
      setResult(await onExecute(data));
    } catch (nextError) {
      setError(
        getErrorMessage(
          nextError,
          t('knowledgeDetails.customDatasetApiRequestFailed'),
        ),
      );
    } finally {
      submittingRef.current = false;
      setLoading(false);
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !submittingRef.current) hideModal();
      }}
    >
      <DialogContent
        className="sm:max-w-[520px]"
        data-testid="custom-dataset-api-dialog"
      >
        <DialogHeader>
          <DialogTitle>{t('knowledgeDetails.customDatasetApiTitle')}</DialogTitle>
          <DialogDescription>
            {t('knowledgeDetails.customDatasetApiDescription')}
          </DialogDescription>
        </DialogHeader>

        <Form {...form}>
          <form
            id={FormId}
            className="space-y-4"
            onSubmit={form.handleSubmit(onSubmit)}
          >
            <FormField
              control={form.control}
              name="body"
              render={({ field }) => (
                <FormItem>
                  <FormLabel required>
                    {t('knowledgeDetails.customDatasetApiBody')}
                  </FormLabel>
                  <FormControl>
                    <Textarea
                      {...field}
                      autoSize={{ minRows: 5, maxRows: 10 }}
                      disabled={loading}
                      placeholder={t(
                        'knowledgeDetails.customDatasetApiBodyPlaceholder',
                      )}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </form>
        </Form>

        {result !== undefined && (
          <section aria-live="polite">
            <p className="mb-2 text-sm font-medium text-state-success">
              {t('knowledgeDetails.customDatasetApiSuccess')}
            </p>
            <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-md bg-bg-input p-3 text-sm">
              {result}
            </pre>
          </section>
        )}

        {error && (
          <section role="alert">
            <p className="mb-2 text-sm font-medium text-state-error">
              {t('knowledgeDetails.customDatasetApiError')}
            </p>
            <p className="rounded-md bg-state-error-5 p-3 text-sm">{error}</p>
          </section>
        )}

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={loading}
            onClick={hideModal}
          >
            {t('common.cancel')}
          </Button>
          <ButtonLoading type="submit" form={FormId} loading={loading}>
            {t('knowledgeDetails.customDatasetApiRun')}
          </ButtonLoading>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
