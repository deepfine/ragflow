import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AutoIngestDialog } from './auto-ingest-dialog';

(globalThis as any).React = jest.requireActual('react');

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

jest.mock('@/components/file-uploader', () => ({
  FileUploader: ({ onValueChange }: any) => (
    <button onClick={() => onValueChange([new File(['pdf'], 'one.pdf')])}>
      choose PDF
    </button>
  ),
}));

jest.mock('@/components/ui/button', () => ({
  Button: ({ children, ...props }: any) => <button {...props}>{children}</button>,
  ButtonLoading: ({ children, loading: _loading, ...props }: any) => (
    <button {...props}>{children}</button>
  ),
}));

jest.mock('@/components/ui/dialog', () => ({
  Dialog: ({ children }: any) => <>{children}</>,
  DialogContent: ({ children }: any) => <div>{children}</div>,
  DialogDescription: ({ children }: any) => <p>{children}</p>,
  DialogFooter: ({ children }: any) => <div>{children}</div>,
  DialogHeader: ({ children }: any) => <div>{children}</div>,
  DialogTitle: ({ children }: any) => <h2>{children}</h2>,
}));

describe('AutoIngestDialog', () => {
  it('starts once and closes immediately after the start response', async () => {
    let resolveStart: () => void = () => undefined;
    const onSave = jest.fn(
      () => new Promise<void>((resolve) => (resolveStart = resolve)),
    );
    const hideModal = jest.fn();
    render(<AutoIngestDialog hideModal={hideModal} onSave={onSave} />);

    fireEvent.click(screen.getByRole('button', { name: 'choose PDF' }));
    const save = screen.getByRole('button', { name: 'common.save' });
    fireEvent.click(save);
    fireEvent.click(save);

    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    resolveStart();
    await waitFor(() => expect(hideModal).toHaveBeenCalledTimes(1));
  });
});
