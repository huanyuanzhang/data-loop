import { describe, expect, it } from 'vitest'
import type { FusedResultItem } from '../types'
import { groupResultsByClip } from './ClipResultCard'

function frame(partial: {
  clipId: string
  docKey: string
  finalRank: number
  finalScore: number
  text: number
}): FusedResultItem {
  return {
    docKey: partial.docKey,
    finalRank: partial.finalRank,
    finalScore: partial.finalScore,
    fusedScore: partial.finalScore,
    document: { docKey: partial.docKey, clipId: partial.clipId, cameraView: 'front_wide' },
    channelScores: {
      TEXT_VEC: { channel: 'TEXT_VEC', rank: partial.finalRank, rawScore: partial.text, normalizedScore: 0, contribution: 0 },
    },
  }
}

describe('groupResultsByClip', () => {
  const frames = [
    frame({ clipId: 'a', docKey: 'a1', finalRank: 1, finalScore: 0.02, text: 0.4 }),
    frame({ clipId: 'b', docKey: 'b1', finalRank: 2, finalScore: 0.01, text: 0.9 }),
  ]

  it('orders clips by the selected score instead of the backend fusion rank', () => {
    expect(groupResultsByClip(frames, 'fusion').map((group) => group.clipId)).toEqual(['a', 'b'])
    expect(groupResultsByClip(frames, 'text').map((group) => group.clipId)).toEqual(['b', 'a'])
  })
})
