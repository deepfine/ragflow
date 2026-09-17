import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { CustomDatasetApiDialog } from './custom-dataset-api-dialog';

(globalThis as any).React = jest.requireActual('react');

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

jest.mock('@/components/ui/button', () => ({
  Button: ({ children, loading: _loading, ...props }: any) => (
    <button {...props}>{children}</button>
  ),
  ButtonLoading: ({ children, loading, ...props }: any) => (
    <button {...props} disabled={loading || props.disabled}>
      {children}
    </button>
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

describe('CustomDatasetApiDialog', () => {
  it('does not submit an empty request body', async () => {
    const onExecute = jest.fn();

    render(
      <CustomDatasetApiDialog hideModal={jest.fn()} onExecute={onExecute} />,
    );
    fireEvent.click(
      screen.getByRole('button', {
        name: 'knowledgeDetails.customDatasetApiRun',
      }),
    );

    expect(
      await screen.findByText('knowledgeDetails.customDatasetApiBodyRequired'),
    ).toBeInTheDocument();
    expect(onExecute).not.toHaveBeenCalled();
  });

  it('submits once while pending and displays the response', async () => {
    let resolveRequest: (value: string) => void = () => undefined;
    const onExecute = jest.fn(
      () =>
        new Promise<string>((resolve) => {
          resolveRequest = resolve;
        }),
    );
    const { container } = render(
      <CustomDatasetApiDialog hideModal={jest.fn()} onExecute={onExecute} />,
    );

    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'hello example API' },
    });
    const form = container.querySelector('form')!;
    fireEvent.submit(form);
    fireEvent.submit(form);

    await waitFor(() => expect(onExecute).toHaveBeenCalledTimes(1));
    expect(onExecute).toHaveBeenCalledWith({ body: 'hello example API' });

    resolveRequest('hello example API');
    expect(await screen.findByText('hello example API')).toBeInTheDocument();
    expect(
      screen.getByText('knowledgeDetails.customDatasetApiSuccess'),
    ).toBeInTheDocument();
  });

  it('shows an error and allows retry', async () => {
    const onExecute = jest
      .fn()
      .mockRejectedValueOnce({ isAxiosError: true, message: 'Network Error' })
      .mockResolvedValueOnce('retried response');
    const { container } = render(
      <CustomDatasetApiDialog hideModal={jest.fn()} onExecute={onExecute} />,
    );

    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'retry me' },
    });
    const form = container.querySelector('form')!;
    fireEvent.submit(form);

    expect(
      await screen.findByText(
        'knowledgeDetails.customDatasetApiRequestFailed',
      ),
    ).toBeInTheDocument();
    fireEvent.submit(form);

    expect(await screen.findByText('retried response')).toBeInTheDocument();
    expect(onExecute).toHaveBeenCalledTimes(2);
  });

  it('shows the server error response', async () => {
    const onExecute = jest.fn().mockRejectedValue({
      isAxiosError: true,
      response: { data: { detail: 'server rejected request' } },
    });
    const { container } = render(
      <CustomDatasetApiDialog hideModal={jest.fn()} onExecute={onExecute} />,
    );

    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'invalid request' },
    });
    fireEvent.submit(container.querySelector('form')!);

    expect(
      await screen.findByText('server rejected request'),
    ).toBeInTheDocument();
  });

  it('does not expose an HTML proxy error page', async () => {
    const onExecute = jest.fn().mockRejectedValue({
      isAxiosError: true,
      response: {
        data: '<html><head><title>502 Bad Gateway</title></head></html>',
      },
    });
    const { container } = render(
      <CustomDatasetApiDialog hideModal={jest.fn()} onExecute={onExecute} />,
    );

    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'retry me' },
    });
    fireEvent.submit(container.querySelector('form')!);

    expect(
      await screen.findByText(
        'knowledgeDetails.customDatasetApiRequestFailed',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/502 Bad Gateway/)).not.toBeInTheDocument();
  });

  it('cancels before submit without making a request', () => {
    const hideModal = jest.fn();
    const onExecute = jest.fn();
    render(
      <CustomDatasetApiDialog hideModal={hideModal} onExecute={onExecute} />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'common.cancel' }));

    expect(hideModal).toHaveBeenCalledTimes(1);
    expect(onExecute).not.toHaveBeenCalled();
  });
});
