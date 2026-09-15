import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import Datasets from './index';

(globalThis as any).React = jest.requireActual('react');

let mockDatasetState: Record<string, unknown>;
let mockSearchParams = '';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

jest.mock('react-router', () => ({
  useSearchParams: () => [
    new URLSearchParams(mockSearchParams),
    jest.fn(),
  ],
}));

jest.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries: jest.fn() }),
}));

jest.mock('@/hooks/common-hooks', () => ({
  useSetModalState: () => {
    const React = jest.requireActual('react');
    const [visible, setVisible] = React.useState(false);
    return {
      visible,
      showModal: () => setVisible(true),
      hideModal: () => setVisible(false),
    };
  },
}));

jest.mock('@/hooks/use-knowledge-request', () => ({
  useCallDatasetExampleApi: () => ({ callDatasetExampleApi: jest.fn() }),
  useFetchNextKnowledgeListByPage: () => mockDatasetState,
}));

jest.mock('@/components/list-filter-bar', () => ({
  __esModule: true,
  default: ({ children }: any) => <div>{children}</div>,
}));

jest.mock('@/components/empty/empty', () => ({
  EmptyAppCard: ({ onClick }: any) => (
    <button data-testid="empty-create" onClick={onClick}>
      empty create
    </button>
  ),
}));

jest.mock('@/components/empty/constant', () => ({
  EmptyCardType: { Dataset: 'dataset' },
}));

jest.mock('@/components/card-container', () => ({
  CardContainer: ({ children }: any) => <div>{children}</div>,
}));

jest.mock('@/components/ui/button', () => ({
  Button: ({ children, ...props }: any) => (
    <button {...props}>{children}</button>
  ),
}));

jest.mock('@/components/ui/ragflow-pagination', () => ({
  RAGFlowPagination: () => null,
}));

jest.mock('@/components/rename-dialog', () => ({ RenameDialog: () => null }));
jest.mock('./dataset-card', () => ({ DatasetCard: () => <div>dataset</div> }));
jest.mock('./use-rename-dataset', () => ({
  useRenameDataset: () => ({
    datasetRenameVisible: false,
    showDatasetRenameModal: jest.fn(),
  }),
}));
jest.mock('./use-select-owners', () => ({ useSelectOwners: () => [] }));
jest.mock('./custom-dataset-api-dialog', () => ({
  CustomDatasetApiDialog: () => <div data-testid="custom-dialog" />,
}));

const baseState = {
  total_datasets: 0,
  pagination: { current: 1, pageSize: 10 },
  setPagination: jest.fn(),
  handleInputChange: jest.fn(),
  filterValue: {},
  handleFilterSubmit: jest.fn(),
};

describe('Dataset create entry points', () => {
  beforeEach(() => {
    mockSearchParams = '';
    mockDatasetState = { ...baseState, kbs: [], searchString: '' };
  });

  it('opens the custom dialog from the top create button', () => {
    mockDatasetState = {
      ...baseState,
      kbs: [{ id: 'dataset-1' }],
      searchString: '',
    };
    render(<Datasets />);

    fireEvent.click(
      screen.getByRole('button', {
        name: 'knowledgeList.createKnowledgeBase',
      }),
    );

    expect(screen.getByTestId('custom-dialog')).toBeInTheDocument();
  });

  it.each([
    ['empty list', ''],
    ['empty search result', 'missing'],
  ])('opens the custom dialog from the %s button', (_name, searchString) => {
    mockDatasetState = { ...baseState, kbs: [], searchString };
    render(<Datasets />);

    fireEvent.click(screen.getByTestId('empty-create'));

    expect(screen.getByTestId('custom-dialog')).toBeInTheDocument();
  });

  it('opens the custom dialog for the home isCreate route', async () => {
    mockSearchParams = 'isCreate=true';
    render(<Datasets />);

    await waitFor(() =>
      expect(screen.getByTestId('custom-dialog')).toBeInTheDocument(),
    );
  });
});
