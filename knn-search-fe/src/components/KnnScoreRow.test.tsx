import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { FusedResultItem } from '../types'
import { KnnScoreRow } from './KnnScoreRow'

const item: FusedResultItem = {
  docKey: 'clip|front_wide|1',
  finalRank: 1,
  finalScore: 0.0143,
  fusedScore: 0.0143,
  rerankScore: 0.81,
  document: { docKey: 'clip|front_wide|1' },
  channelScores: {
    IMAGE_VEC: { channel: 'IMAGE_VEC', rank: 2, rawScore: 0.5476, normalizedScore: 0.01, contribution: 0.005 },
    TEXT_VEC: { channel: 'TEXT_VEC', rank: 1, rawScore: 0.6492, normalizedScore: 0.01, contribution: 0.006 },
    FULLTEXT_BM25: { channel: 'FULLTEXT_BM25', rank: 3, rawScore: 6.27, normalizedScore: 0.01, contribution: 0.003 },
  },
}

describe('KnnScoreRow', () => {
  it('highlights only the score that orders the results', () => {
    const { rerender } = render(<KnnScoreRow item={item} sortKey="fusion" />)

    expect(screen.getByText('融合 0.0143')).toHaveClass('is-sort-key')
    expect(screen.getByText('KNN 图 0.5476')).not.toHaveClass('is-sort-key')
    expect(screen.getByText('KNN 文 0.6492')).not.toHaveClass('is-sort-key')
    expect(screen.getByText('BM25 6.27')).not.toHaveClass('is-sort-key')
    expect(screen.getByText('精排 0.8100')).not.toHaveClass('is-sort-key')

    rerender(<KnnScoreRow item={item} sortKey="image" />)
    expect(screen.getByText('KNN 图 0.5476')).toHaveClass('is-sort-key')
    expect(screen.getByText('融合 0.0143')).not.toHaveClass('is-sort-key')

    rerender(<KnnScoreRow item={item} sortKey="rerank" />)
    expect(screen.getByText('精排 0.8100')).toHaveClass('is-sort-key')
    expect(screen.getByText('融合 0.0143')).not.toHaveClass('is-sort-key')
  })
})
