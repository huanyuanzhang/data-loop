import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { ComparePage } from './ComparePage'
import { configApi } from '../api/config'
import { searchApi } from '../api/search'

vi.mock('../api/config', () => ({
  configApi: {
    listIndexes: vi.fn(),
    listStrategies: vi.fn(),
  },
}))

vi.mock('../api/search', () => ({
  buildFrameMediaUrl: ({ uri }: { uri?: string }) => (uri ? `/api/media/frame?uri=${encodeURIComponent(uri)}` : ''),
  searchApi: {
    compare: vi.fn(),
  },
}))

describe('ComparePage', () => {
  it('submits A/B comparison variants and displays overlap metrics and shared hits', async () => {
    vi.mocked(configApi.listIndexes).mockResolvedValue([
      {
        id: 1,
        code: 'selectdb_qwen3vl',
        name: 'SelectDB Qwen3-VL 1024d',
        datasourceId: 1,
        collectionOrTable: 'dwd_mining_clip_frame_di',
        embeddingVerFilter: 'qwen3-vl-8b-1024d',
        imageEmbeddingModelId: 1,
        fieldMappingJson: '{}',
        description: 'SelectDB index',
        enabled: true,
      },
      {
        id: 2,
        code: 'milvus_qwen3vl',
        name: 'Milvus Qwen3-VL 1024d',
        datasourceId: 2,
        collectionOrTable: 'ad_mining_frames',
        embeddingVerFilter: '',
        imageEmbeddingModelId: 1,
        fieldMappingJson: '{}',
        description: 'Milvus index',
        enabled: true,
      },
    ])
    vi.mocked(configApi.listStrategies).mockResolvedValue([
      {
        id: 1,
        code: 'default_hybrid_rrf',
        name: '三路混合 RRF',
        enableImageVec: true,
        enableTextVec: true,
        enableFulltext: true,
        fulltextFields: 'caption_zh,tags_text',
        fulltextMatchMode: 'MATCH_ANY',
        recallTopK: 50,
        fusionMethod: 'WEIGHTED_RRF',
        rrfK: 60,
        weightImageVec: 0.5,
        weightTextVec: 0.3,
        weightFulltext: 0.2,
        rerankEnabled: false,
        rerankTopK: 20,
        rerankFailOpen: true,
        isDefault: true,
        description: 'Default hybrid strategy',
      },
    ])
    const sharedItem = {
      docKey: 'frame_shared',
      finalRank: 1,
      finalScore: 0.029,
      fusedScore: 0.029,
      document: {
        docKey: 'frame_shared',
        frameId: 'frame_shared',
        clipId: 'clip_01',
        cameraView: 'front_wide',
        frameUri: 'bos://bucket/data.tar#data/frame_shared.jpg',
        captionZh: '夜晚雨天高速施工锥桶',
        tags: ['construction'],
        scene: {},
      },
      channelScores: {},
    }
    vi.mocked(searchApi.compare).mockResolvedValue({
      mode: 'TEXT_TO_IMAGE',
      variants: [
        {
          label: '方案 A',
          response: {
            indexCode: 'selectdb_qwen3vl',
            indexName: 'SelectDB Qwen3-VL 1024d',
            engineType: 'SELECTDB',
            embeddingModelCode: 'qwen3_vl_8b',
            items: [sharedItem],
            channelRecallCounts: { IMAGE_VEC: 1 },
            latency: {
              imageEmbedMs: 80,
              textEmbedMs: 0,
              imageVecRecallMs: 12,
              textVecRecallMs: 10,
              fulltextRecallMs: 9,
              fusionMs: 1,
              rerankMs: 0,
              totalMs: 105,
            },
            warnings: [],
          },
        },
        {
          label: '方案 B',
          response: {
            indexCode: 'milvus_qwen3vl',
            indexName: 'Milvus Qwen3-VL 1024d',
            engineType: 'MILVUS',
            embeddingModelCode: 'qwen3_vl_8b',
            items: [sharedItem],
            channelRecallCounts: { IMAGE_VEC: 1 },
            latency: {
              imageEmbedMs: 75,
              textEmbedMs: 0,
              imageVecRecallMs: 15,
              textVecRecallMs: 12,
              fulltextRecallMs: 8,
              fusionMs: 1,
              rerankMs: 0,
              totalMs: 112,
            },
            warnings: [],
          },
        },
      ],
      overlaps: [
        {
          leftLabel: '方案 A',
          rightLabel: '方案 B',
          overlap: {
            leftCount: 1,
            rightCount: 1,
            intersectionCount: 1,
            overlapRatio: 1.0,
            jaccard: 1.0,
          },
        },
      ],
      totalMs: 118,
    })

    const user = userEvent.setup()
    render(<ComparePage />)

    const queryInput = await screen.findByPlaceholderText(/输入统一对比查询/)
    await user.type(queryInput, '夜晚雨天施工锥桶')
    await user.click(screen.getByRole('button', { name: /开始 A\/B 对比/ }))

    await waitFor(() => expect(searchApi.compare).toHaveBeenCalledTimes(1))
    expect(await screen.findByText(/方案 A vs 方案 B/)).toBeInTheDocument()
    expect(await screen.findByText(/Jaccard 100.0%/)).toBeInTheDocument()
    expect(await screen.findAllByText('夜晚雨天高速施工锥桶')).toHaveLength(2)
  })
})
