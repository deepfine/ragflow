import { KnowledgeSearchParams } from '@/constants/knowledge';
import { IChunk } from '@/interfaces/database/dataset';
import { prependSelectedChunk, withSelectedChunkId } from './deep-link';

const chunk = (chunkId: string) => ({ chunk_id: chunkId }) as IChunk;

describe('chunk deep links', () => {
  it('sets the selected chunk without dropping existing search parameters', () => {
    const current = new URLSearchParams(
      'id=dataset-1&doc_id=document-1&page=3',
    );

    const next = withSelectedChunkId(current, 'chunk-1');

    expect(next.get(KnowledgeSearchParams.KnowledgeId)).toBe('dataset-1');
    expect(next.get(KnowledgeSearchParams.DocumentId)).toBe('document-1');
    expect(next.get('page')).toBe('3');
    expect(next.get(KnowledgeSearchParams.ChunkId)).toBe('chunk-1');
    expect(current.has(KnowledgeSearchParams.ChunkId)).toBe(false);
  });

  it('removes only the selected chunk when the selection is cleared', () => {
    const current = new URLSearchParams(
      'id=dataset-1&doc_id=document-1&chunk_id=chunk-1',
    );

    const next = withSelectedChunkId(current, '');

    expect(next.get(KnowledgeSearchParams.KnowledgeId)).toBe('dataset-1');
    expect(next.get(KnowledgeSearchParams.DocumentId)).toBe('document-1');
    expect(next.has(KnowledgeSearchParams.ChunkId)).toBe(false);
  });

  it('pins an off-page selected chunk without duplicating a visible chunk', () => {
    const visibleChunks = [chunk('chunk-1'), chunk('chunk-2')];
    const selectedChunk = chunk('chunk-3');

    expect(prependSelectedChunk(visibleChunks, selectedChunk)).toEqual([
      selectedChunk,
      ...visibleChunks,
    ]);
    expect(prependSelectedChunk(visibleChunks, visibleChunks[1])).toBe(
      visibleChunks,
    );
  });
});
