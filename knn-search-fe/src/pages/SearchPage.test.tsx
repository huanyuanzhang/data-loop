import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SearchPage } from './SearchPage'
import { configApi } from '../api/config'
import { searchApi } from '../api/search'

vi.mock('../api/config', () => ({
  configApi: {
    listIndexes: vi.fn(),
    listStrategies: vi.fn(),
    listRerankerModels: vi.fn(),
  },
}))

vi.mock('../api/search', () => ({
  buildFrameMediaUrl: () => '/api/media/frame?uri=test',
  searchApi: {
    searchByText: vi.fn(),
    searchClips: vi.fn(),
    searchByImage: vi.fn(),
  },
}))

describe('SearchPage', () => {
  beforeEach(() => {
    vi.mocked(configApi.listIndexes).mockResolvedValue([
      {
        id: 1,
        code: 'front-wide-qwen3',
        name: '前广 Qwen3-VL',
        datasourceId: 1,
        collectionOrTable: 'dwd_mining_clip_frame_di',
        embeddingVerFilter: 'qwen3-vl-emb-8b-1024d',
        imageEmbeddingModelId: 1,
        fieldMappingJson: '{}',
        description: '',
        enabled: true,
      },
      {
        id: 2,
        code: 'selectdb-front-wide-clip-qwen3',
        name: '前广主摄 · Clip 行为',
        datasourceId: 1,
        collectionOrTable: 'dwd_mining_clip_di',
        embeddingVerFilter: 'qwen3-vl-emb-8b-1024d',
        imageEmbeddingModelId: 1,
        textEmbeddingModelId: 1,
        fieldMappingJson: '{}',
        description: '',
        enabled: true,
      },
    ])
    vi.mocked(configApi.listStrategies).mockResolvedValue([
      {
        id: 1,
        code: 'hybrid-rrf-default',
        name: '三路加权 RRF',
        enableImageVec: true,
        enableTextVec: true,
        enableFulltext: true,
        fulltextFields: 'caption_zh',
        fulltextMatchMode: 'MATCH_ANY',
        recallTopK: 100,
        fusionMethod: 'WEIGHTED_RRF',
        rrfK: 60,
        weightImageVec: 0.5,
        weightTextVec: 0.3,
        weightFulltext: 0.2,
        rerankEnabled: false,
        rerankTopK: 30,
        rerankFailOpen: true,
        isDefault: true,
        description: '',
      },
    ])
    vi.mocked(configApi.listRerankerModels).mockResolvedValue([])
  })

  it('loads indexes/strategies and executes text-to-image search', async () => {
    vi.mocked(searchApi.searchByText).mockResolvedValue({
      indexCode: 'front-wide-qwen3',
      indexName: '前广 Qwen3-VL',
      engineType: 'SELECTDB',
      embeddingModelCode: 'qwen3-vl-8b',
      storageCode: 'bos-prod',
      items: [
        {
          docKey: 'clip1|front_wide|1001',
          finalRank: 1,
          finalScore: 0.0163,
          fusedScore: 0.0163,
          document: {
            docKey: 'clip1|front_wide|1001',
            clipId: 'clip1',
            cameraView: 'front_wide',
            frameId: '1001',
            frameUri: 'bos://b/k/data.tar#data/1001.jpg',
            captionZh: '夜间雨天施工反光锥桶占道',
          },
          channelScores: {
            IMAGE_VEC: { channel: 'IMAGE_VEC', rank: 1, rawScore: 0.91, normalizedScore: 0.0163, contribution: 0.008 },
          },
        },
      ],
      channelRecallCounts: { IMAGE_VEC: 1, TEXT_VEC: 0, FULLTEXT_BM25: 0 },
      latency: {
        imageEmbedMs: 120,
        textEmbedMs: 0,
        imageVecRecallMs: 40,
        textVecRecallMs: 0,
        fulltextRecallMs: 0,
        fusionMs: 1,
        rerankMs: 0,
        totalMs: 165,
      },
      warnings: [],
    })

    const user = userEvent.setup()
    render(<MemoryRouter><SearchPage /></MemoryRouter>)

    await waitFor(() => {
      expect(configApi.listIndexes).toHaveBeenCalled()
    })

    const input = screen.getByPlaceholderText(/输入中文场景描述/)
    await user.type(input, '夜间施工反光锥桶')
    await user.click(screen.getByRole('button', { name: /执行检索/ }))

    await waitFor(() => {
      expect(searchApi.searchByText).toHaveBeenCalledTimes(1)
      expect(screen.getByText('夜间雨天施工反光锥桶占道')).toBeInTheDocument()
      expect(screen.getByText(/总耗时 165ms/)).toBeInTheDocument()
      expect(screen.getByText('KNN 图 0.9100', { selector: '.knn-score' })).toHaveClass('is-sort-key')
      expect(screen.getByText('融合 0.0163', { selector: '.knn-score' })).not.toHaveClass('is-sort-key')
      expect(screen.getByLabelText('结果排序')).toBeInTheDocument()
    })

    await user.click(screen.getByText('帧 1'))
    expect(screen.getByText('KNN 图 0.9100', { selector: '.knn-score' })).toHaveClass('is-sort-key')
    expect(screen.getByText('融合 0.0163', { selector: '.knn-score' })).not.toHaveClass('is-sort-key')
  })

  it('clears image search conditions', async () => {
    const user = userEvent.setup()
    render(<MemoryRouter><SearchPage /></MemoryRouter>)
    await user.click(await screen.findByText('图搜图'))

    const imageUrl = screen.getByPlaceholderText(/网络图片地址/)
    const frameUri = screen.getByPlaceholderText(/点击结果卡片/)
    const comboText = screen.getByPlaceholderText(/图 \+ 文/)
    await user.type(imageUrl, 'https://example.com/a.jpg')
    await user.type(frameUri, 'bos://bucket/data.tar#data/1.jpg')
    await user.type(comboText, '超载的三轮车')
    await user.click(screen.getByRole('button', { name: '清除条件' }))

    expect(imageUrl).toHaveValue('')
    expect(frameUri).toHaveValue('')
    expect(comboText).toHaveValue('')
  })

  it('switches to text-to-clip mode and displays behavior caption and frame viewer', async () => {
    vi.mocked(searchApi.searchClips).mockResolvedValue({
      indexCode: 'selectdb-front-wide-clip-qwen3',
      indexName: '前广主摄 · Clip 行为',
      engineType: 'SELECTDB',
      embeddingModelCode: 'qwen3-vl-emb-8b-1024d',
      storageCode: 'bos-prod',
      items: [
        {
          docKey: 'clip_cutin|front_wide',
          finalRank: 1,
          finalScore: 0.0164,
          fusedScore: 0.0164,
          clip: {
            docKey: 'clip_cutin|front_wide',
            clipId: 'clip_cutin',
            cameraView: 'front_wide',
            frameUri: 'bos://b/k/payload.tar#data/2002.jpg',
            captionZh: '深色轿车从左侧车道向右变道切入自车正前方。',
            tags: ['切入加塞', '跟车行驶'],
          },
          channelScores: {
            TEXT_VEC: { channel: 'TEXT_VEC', rank: 1, rawScore: 0.87, normalizedScore: 0.01, contribution: 0.0098 },
            FULLTEXT_BM25: { channel: 'FULLTEXT_BM25', rank: 1, rawScore: 9.5, normalizedScore: 0.0066, contribution: 0.0066 },
          },
          frames: [
            {
              docKey: 'clip_cutin|front_wide|2001',
              frameTs: '2026-12-04 18:05:06.000',
              clipId: 'clip_cutin',
              cameraView: 'front_wide',
              frameId: '2001',
              frameOffsetMs: 0,
              frameUri: 'bos://b/k/payload.tar#data/2001.jpg',
              captionZh: '单帧1：左侧轿车接近',
            },
            {
              docKey: 'clip_cutin|front_wide|2002',
              frameTs: '2026-12-04 18:05:10.000',
              clipId: 'clip_cutin',
              cameraView: 'front_wide',
              frameId: '2002',
              frameOffsetMs: 4000,
              frameUri: 'bos://b/k/payload.tar#data/2002.jpg',
              captionZh: '单帧2：轿车切入自车前方',
            },
          ],
        },
      ],
      channelRecallCounts: { IMAGE_VEC: 0, TEXT_VEC: 1, FULLTEXT_BM25: 1 },
      latency: {
        imageEmbedMs: 0,
        textEmbedMs: 80,
        imageVecRecallMs: 0,
        textVecRecallMs: 25,
        fulltextRecallMs: 18,
        fusionMs: 1,
        rerankMs: 0,
        totalMs: 140,
      },
      warnings: [],
    })

    const user = userEvent.setup()
    render(<MemoryRouter><SearchPage /></MemoryRouter>)

    await waitFor(() => {
      expect(configApi.listIndexes).toHaveBeenCalled()
    })

    await user.click(await screen.findByText('文搜 Clip'))
    const input = screen.getByPlaceholderText(/输入整段驾驶行为描述/)
    await user.type(input, '左侧轿车切入加塞')
    await user.click(screen.getByRole('button', { name: /执行检索/ }))

    await waitFor(() => {
      expect(searchApi.searchClips).toHaveBeenCalledTimes(1)
      expect(screen.getByText('深色轿车从左侧车道向右变道切入自车正前方。')).toBeInTheDocument()
      expect(screen.getByText(/命中 1 段/)).toBeInTheDocument()
      expect(screen.getByText('融合 0.0164', { selector: '.knn-score' })).toHaveClass('is-sort-key')
      expect(screen.getByText('KNN 文 0.8700')).not.toHaveClass('is-sort-key')
    })

    await user.click(screen.getByText('深色轿车从左侧车道向右变道切入自车正前方。'))
    await waitFor(() => {
      expect(screen.getByText('整段驾驶行为')).toBeInTheDocument()
      expect(screen.getByText('单帧1：左侧轿车接近')).toBeInTheDocument()
    })
    const nextButtons = screen.getAllByRole('button', { name: '下一帧' })
    await user.click(nextButtons[nextButtons.length - 1])
    await waitFor(() => {
      expect(screen.getByText('单帧2：轿车切入自车前方')).toBeInTheDocument()
    })
  })
})
