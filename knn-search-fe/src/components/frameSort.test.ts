import { describe, expect, it } from 'vitest'
import type { FusedResultItem } from '../types'
import { defaultFrameSort, rankSortKey, sortFrames } from './frameSort'

function item(partial: {
  docKey: string
  finalRank: number
  finalScore: number
  image?: number
  text?: number
  bm25?: number
  rerank?: number
  frameTs?: string
}): FusedResultItem {
  return {
    docKey: partial.docKey,
    finalRank: partial.finalRank,
    finalScore: partial.finalScore,
    fusedScore: partial.finalScore,
    rerankScore: partial.rerank ?? null,
    document: { docKey: partial.docKey, frameTs: partial.frameTs },
    channelScores: {
      ...(partial.image != null
        ? { IMAGE_VEC: { channel: 'IMAGE_VEC', rank: partial.finalRank, rawScore: partial.image, normalizedScore: 0, contribution: 0 } }
        : {}),
      ...(partial.text != null
        ? { TEXT_VEC: { channel: 'TEXT_VEC', rank: partial.finalRank, rawScore: partial.text, normalizedScore: 0, contribution: 0 } }
        : {}),
      ...(partial.bm25 != null
        ? { FULLTEXT_BM25: { channel: 'FULLTEXT_BM25', rank: partial.finalRank, rawScore: partial.bm25, normalizedScore: 0, contribution: 0 } }
        : {}),
    },
  }
}

const knnFirst = item({ docKey: 'knn', finalRank: 2, finalScore: 0.01, image: 0.9, frameTs: '2026-12-04 10:00:00' })
const fusionFirst = item({ docKey: 'fusion', finalRank: 1, finalScore: 0.02, image: 0.3, frameTs: '2026-12-04 18:00:00' })

describe('frameSort', () => {
  it('sorts a knn-only search by image cosine instead of the fusion rank score', () => {
    expect(defaultFrameSort({
      searchKind: 'TEXT',
      enableImageVec: true,
      enableTextVec: false,
      enableFulltext: false,
      rerankEnabled: false,
      items: [fusionFirst, knnFirst],
    })).toBe('image')
    expect(sortFrames([fusionFirst, knnFirst], 'image').map((entry) => entry.docKey)).toEqual(['knn', 'fusion'])
  })

  it('keeps fusion as the default when several channels actually returned scores', () => {
    const mixed = [
      item({ docKey: 'a', finalRank: 1, finalScore: 0.02, image: 0.2, text: 0.8 }),
      item({ docKey: 'b', finalRank: 2, finalScore: 0.01, image: 0.9, text: 0.1 }),
    ]
    expect(defaultFrameSort({
      searchKind: 'TEXT',
      enableImageVec: true,
      enableTextVec: true,
      enableFulltext: false,
      rerankEnabled: false,
      items: mixed,
    })).toBe('fusion')
    expect(sortFrames(mixed, 'text').map((entry) => entry.docKey)).toEqual(['a', 'b'])
  })

  it('uses the only recalled channel as the sort score, and fusion when several channels hit', () => {
    expect(rankSortKey([fusionFirst])).toBe('image')
    expect(rankSortKey([
      item({ docKey: 'a', finalRank: 1, finalScore: 0.02, image: 0.2, text: 0.8 }),
      item({ docKey: 'b', finalRank: 2, finalScore: 0.01, image: 0.9, bm25: 6.2 }),
    ])).toBe('fusion')
    expect(rankSortKey([
      item({ docKey: 'reranked', finalRank: 1, finalScore: 0.8, image: 0.2, rerank: 0.8 }),
    ])).toBe('rerank')
  })

  it('uses image knn for image search and time order from early to late', () => {
    expect(defaultFrameSort({
      searchKind: 'IMAGE',
      enableImageVec: false,
      enableTextVec: false,
      enableFulltext: false,
      rerankEnabled: false,
      items: [fusionFirst, knnFirst],
    })).toBe('image')
    expect(sortFrames([fusionFirst, knnFirst], 'time').map((entry) => entry.docKey)).toEqual(['knn', 'fusion'])
  })
})
