import { renderHook } from '@testing-library/react';
import { useLocation, useSearchParams } from 'react-router';
import { useGetKnowledgeSearchParams } from '../route-hook';

jest.mock('@/routes', () => ({
  Routes: { DataflowResult: '/dataflow-result' },
}));
jest.mock('react-router', () => ({
  useLocation: jest.fn(),
  useNavigate: jest.fn(),
  useSearchParams: jest.fn(),
}));

const mockUseLocation = jest.mocked(useLocation);
const mockUseSearchParams = jest.mocked(useSearchParams);

const setLocation = (search: string) => {
  mockUseLocation.mockReturnValue({
    pathname: '/chunk/parsed/chunks',
  } as never);
  mockUseSearchParams.mockReturnValue([
    new URLSearchParams(search),
    jest.fn(),
  ] as never);
};

describe('useGetKnowledgeSearchParams', () => {
  it('reads a RAGFlow chunk deep link', () => {
    setLocation('id=dataset-1&doc_id=document-1&chunk_id=chunk-1');

    const { result } = renderHook(() => useGetKnowledgeSearchParams());

    expect(result.current).toMatchObject({
      knowledgeId: 'dataset-1',
      documentId: 'document-1',
      chunkId: 'chunk-1',
    });
  });

  it('keeps existing document links backward compatible', () => {
    setLocation('id=dataset-1&doc_id=document-1');

    const { result } = renderHook(() => useGetKnowledgeSearchParams());

    expect(result.current.chunkId).toBe('');
  });
});
