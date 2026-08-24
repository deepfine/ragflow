import { KnowledgeSearchParams } from '@/constants/knowledge';
import { IChunk } from '@/interfaces/database/dataset';

export const withSelectedChunkId = (
  searchParams: URLSearchParams,
  chunkId: string,
) => {
  const nextSearchParams = new URLSearchParams(searchParams);
  if (chunkId) {
    nextSearchParams.set(KnowledgeSearchParams.ChunkId, chunkId);
  } else {
    nextSearchParams.delete(KnowledgeSearchParams.ChunkId);
  }
  return nextSearchParams;
};

export const prependSelectedChunk = (
  chunks: IChunk[],
  selectedChunk?: IChunk,
) => {
  if (
    !selectedChunk?.chunk_id ||
    chunks.some((chunk) => chunk.chunk_id === selectedChunk.chunk_id)
  ) {
    return chunks;
  }
  return [selectedChunk, ...chunks];
};
