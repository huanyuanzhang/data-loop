import {
  ClockCircleOutlined,
  CloseOutlined,
  InboxOutlined,
  PictureOutlined,
  SearchOutlined,
  SlidersOutlined,
  VideoCameraOutlined,
} from '@ant-design/icons'
import {
  Alert,
  Button,
  Card,
  Col,
  Collapse,
  Empty,
  Input,
  InputNumber,
  Row,
  Segmented,
  Select,
  Skeleton,
  Slider,
  Space,
  Switch,
  Tag,
  Upload,
  message,
} from 'antd'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { configApi } from '../api/config'
import { getErrorMessage } from '../api/http'
import { searchApi } from '../api/search'
import { ClipResultCard, clipItemsToGroups, groupResultsByClip, type ClipGroup } from '../components/ClipResultCard'
import { ClipStackViewer } from '../components/ClipStackViewer'
import { FrameDetailDrawer } from '../components/FrameDetailDrawer'
import { FrameResultCard } from '../components/FrameResultCard'
import { defaultFrameSort, FRAME_SORT_OPTIONS, frameSortAvailable, rankSortKey, sortFrames, type FrameSortKey } from '../components/frameSort'
import { passesCosine } from '../components/KnnScoreRow'
import { ScalarFilterPanel, DEFAULT_SCALAR_FILTER } from '../components/ScalarFilterPanel'
import type { SearchReplayState } from './HistoryPage'
import type {
  ClipSearchResponse,
  FulltextMatchMode,
  FusedResultItem,
  FusionMethod,
  RerankerModelView,
  RetrievalIndexConfig,
  ScalarFilter,
  SearchResponse,
  SearchStrategyConfig,
  StrategyOverride,
} from '../types'

function isClipIndex(index: RetrievalIndexConfig) {
  return index.code.includes('-clip-') || index.collectionOrTable.includes('mining_clip_di')
}

function GallerySkeleton() {
  return (
    <div className="frame-gallery-grid" aria-busy="true" aria-label="正在检索">
      {Array.from({ length: 8 }, (_, index) => (
        <div className="frame-card frame-card-skeleton" key={index}>
          <Skeleton.Image active className="frame-skeleton-media" />
          <div className="frame-card-body">
            <Skeleton active title={false} paragraph={{ rows: 2, width: ['80%', '50%'] }} />
          </div>
        </div>
      ))}
    </div>
  )
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = reject
    reader.readAsDataURL(file)
  })
}

export function SearchPage() {
  const [mode, setMode] = useState<'TEXT' | 'CLIP' | 'IMAGE'>('TEXT')
  const [indexes, setIndexes] = useState<RetrievalIndexConfig[]>([])
  const [strategies, setStrategies] = useState<SearchStrategyConfig[]>([])
  const [rerankers, setRerankers] = useState<RerankerModelView[]>([])

  const [indexCode, setIndexCode] = useState<string>('')
  const [clipIndexCode, setClipIndexCode] = useState<string>('')
  const [strategyCode, setStrategyCode] = useState<string>('')
  const [override, setOverride] = useState<StrategyOverride>({
    enableImageVec: true,
    enableTextVec: false,
    enableFulltext: false,
    fulltextFields: 'caption_zh',
    fulltextMatchMode: 'MATCH_ANY',
    recallTopK: 100,
    fusionMethod: 'WEIGHTED_RRF',
    rrfK: 60,
    weightImageVec: 0.5,
    weightTextVec: 0.3,
    weightFulltext: 0.2,
    rerankEnabled: false,
    rerankerModelId: null,
    rerankTopK: 30,
    rerankFailOpen: true,
  })
  const [clipOverride, setClipOverride] = useState<StrategyOverride>({
    enableImageVec: false,
    enableTextVec: true,
    enableFulltext: true,
    fulltextFields: 'caption_zh,tags_text',
    fulltextMatchMode: 'MATCH_ANY',
    recallTopK: 100,
    fusionMethod: 'WEIGHTED_RRF',
    rrfK: 60,
    weightImageVec: 0,
    weightTextVec: 0.6,
    weightFulltext: 0.4,
    rerankEnabled: false,
    rerankerModelId: null,
    rerankTopK: 30,
    rerankFailOpen: true,
  })

  const [queryText, setQueryText] = useState('')
  const [imageBase64, setImageBase64] = useState<string>('')
  const [imageUrl, setImageUrl] = useState<string>('')
  const [frameUri, setFrameUri] = useState<string>('')
  const [topK, setTopK] = useState<number>(30)
  const [filter, setFilter] = useState<ScalarFilter>(DEFAULT_SCALAR_FILTER)
  const [minCosine, setMinCosine] = useState<number>()

  const [searching, setSearching] = useState(false)
  const [response, setResponse] = useState<SearchResponse | null>(null)
  const [clipResponse, setClipResponse] = useState<ClipSearchResponse | null>(null)
  const [selectedItem, setSelectedItem] = useState<FusedResultItem | null>(null)
  const [clipViewer, setClipViewer] = useState<{ group: ClipGroup; frameIndex: number; order: number } | null>(null)
  const [resultView, setResultView] = useState<'clip' | 'frame'>('clip')
  const [frameSort, setFrameSort] = useState<FrameSortKey>('image')

  // 历史重现：navigate state 一次性消费；ref 让异步加载的默认索引/策略不覆盖重放值
  const location = useLocation()
  const navigate = useNavigate()
  const replayRef = useRef<SearchReplayState['replay'] | null>(null)

  useEffect(() => {
    const state = location.state as SearchReplayState | null
    const replay = state?.replay
    if (!replay) return
    replayRef.current = replay
    // 立即清残留态，防止刷新重放
    navigate(location.pathname, { replace: true, state: null })
    setMode(replay.mode)
    if (replay.mode === 'IMAGE') {
      message.info(`图搜历史无法还原参考图（${replay.imageHint || '无提示'}），请重新上传后再检索`)
      return
    }
    if (replay.queryText) setQueryText(replay.queryText)
    if (replay.filterJson) {
      try {
        const parsed = JSON.parse(replay.filterJson)
        if (parsed && typeof parsed === 'object') setFilter({ ...DEFAULT_SCALAR_FILTER, ...parsed })
      } catch {
        // 历史 filter 快照损坏时忽略，保持默认筛选
      }
    }
  }, [location.state, location.pathname, navigate])

  const frameIndexes = useMemo(() => {
    const list = indexes.filter((i) => !isClipIndex(i))
    return list.length > 0 ? list : indexes
  }, [indexes])
  const clipIndexes = useMemo(() => {
    const list = indexes.filter(isClipIndex)
    return list.length > 0 ? list : indexes
  }, [indexes])

  const visibleItems = useMemo(
    () => (response?.items ?? []).filter((item) => passesCosine(item, minCosine)),
    [response, minCosine],
  )
  const sortedFrames = useMemo(() => sortFrames(visibleItems, frameSort), [visibleItems, frameSort])
  const clipGroups = useMemo(() => groupResultsByClip(visibleItems, frameSort), [visibleItems, frameSort])

  const visibleClipItems = useMemo(
    () =>
      (clipResponse?.items ?? []).filter((item) =>
        passesCosine(
          {
            docKey: item.docKey,
            finalRank: item.finalRank,
            finalScore: item.finalScore,
            fusedScore: item.fusedScore,
            document: item.clip,
            channelScores: item.channelScores,
          },
          minCosine,
        ),
      ),
    [clipResponse, minCosine],
  )
  const behaviorClipGroups = useMemo(() => clipItemsToGroups(visibleClipItems), [visibleClipItems])
  const behaviorRankSort = useMemo(() => rankSortKey(visibleClipItems), [visibleClipItems])

  useEffect(() => {
    Promise.all([
      configApi.listIndexes(),
      configApi.listStrategies(),
      configApi.listRerankerModels(),
    ])
      .then(([idxs, strats, rrs]) => {
        const activeIdxs = idxs.filter((i) => i.enabled)
        setIndexes(activeIdxs)
        setStrategies(strats)
        setRerankers(rrs.filter((r) => r.enabled))
        const replay = replayRef.current
        const defaultFrame = activeIdxs.find((i) => !isClipIndex(i)) ?? activeIdxs[0]
        const defaultClip = activeIdxs.find(isClipIndex) ?? activeIdxs[0]
        // 重放索引：三种模式都恢复历史首值（IMAGE 的历史 indexCodes 同样记录在案）；
        // 重放值为空时回落默认索引，避免「默认被守卫跳过 + 重放值为空」的死胡同
        const replayIndex = replay ? (replay.indexCodes || '').split(',')[0]?.trim() : ''
        if (replay?.mode === 'CLIP') {
          if (defaultFrame) setIndexCode(defaultFrame.code)
          setClipIndexCode(replayIndex || defaultClip?.code || '')
        } else {
          setIndexCode(replayIndex || defaultFrame?.code || '')
          if (defaultClip) setClipIndexCode(defaultClip.code)
        }
        const replayStrategy = replay?.strategyCode
          ? strats.find((s) => s.code === replay.strategyCode)
          : undefined
        const def = replayStrategy ?? strats.find((s) => s.isDefault) ?? strats[0]
        if (def) {
          if (replay?.mode === 'CLIP') {
            // CLIP 检索读 clipOverride：重放策略必须应用到 clipOverride，
            // 且不动 TEXT 的 override（避免把文搜图通道/权重污染成该策略）
            setStrategyCode(def.code)
            setClipOverride((prev) => ({
              ...prev,
              fulltextFields: def.fulltextFields,
              fulltextMatchMode: def.fulltextMatchMode,
              recallTopK: def.recallTopK,
              fusionMethod: def.fusionMethod,
              rrfK: def.rrfK,
              weightTextVec: def.weightTextVec,
              weightFulltext: def.weightFulltext,
              rerankEnabled: def.rerankEnabled,
              rerankerModelId: def.rerankerModelId ?? null,
              rerankTopK: def.rerankTopK,
              rerankFailOpen: def.rerankFailOpen,
            }))
          } else {
            applyStrategyPreset(def, false)
          }
        }
      })
      .catch((e) => message.error(getErrorMessage(e)))
  }, [])

  const applyStrategyPreset = (s: SearchStrategyConfig, keepChannels: boolean) => {
    setStrategyCode(s.code)
    setOverride((prev) => ({
      enableImageVec: keepChannels ? prev.enableImageVec : true,
      enableTextVec: keepChannels ? prev.enableTextVec : false,
      enableFulltext: keepChannels ? prev.enableFulltext : false,
      fulltextFields: s.fulltextFields,
      fulltextMatchMode: s.fulltextMatchMode,
      recallTopK: s.recallTopK,
      fusionMethod: s.fusionMethod,
      rrfK: s.rrfK,
      weightImageVec: s.weightImageVec,
      weightTextVec: s.weightTextVec,
      weightFulltext: s.weightFulltext,
      rerankEnabled: s.rerankEnabled,
      rerankerModelId: s.rerankerModelId ?? null,
      rerankTopK: s.rerankTopK,
      rerankFailOpen: s.rerankFailOpen,
    }))
  }

  const activeOverride = mode === 'CLIP' ? clipOverride : override
  const updateActiveOverride = (next: StrategyOverride) => {
    if (mode === 'CLIP') setClipOverride(next)
    else setOverride(next)
  }
  const activeChannelCount = mode === 'CLIP'
    ? [clipOverride.enableTextVec, clipOverride.enableFulltext].filter(Boolean).length
    : [override.enableImageVec, override.enableTextVec, override.enableFulltext].filter(Boolean).length
  const fusionActive = activeChannelCount >= 2
  const rrfActive = fusionActive && activeOverride.fusionMethod === 'WEIGHTED_RRF'

  const runSearch = async (overrideFrameUri?: string, queryOverride?: string) => {
    const targetIndex = mode === 'CLIP' && !overrideFrameUri ? clipIndexCode : indexCode
    if (!targetIndex) {
      message.warning('请先在「挖掘基建配置 → 检索索引绑定」中创建检索索引')
      return
    }
    const text = (queryOverride ?? queryText).trim()
    setSearching(true)
    try {
      if (mode === 'CLIP' && !overrideFrameUri) {
        if (!text) {
          message.warning('请输入整段驾驶行为描述，例如“自车跟随前车通过红绿灯路口”或“左侧轿车切入加塞”')
          setSearching(false)
          return
        }
        const res = await searchApi.searchClips({
          indexCode: targetIndex,
          frameIndexCode: indexCode || undefined,
          strategyOverride: clipOverride,
          queryText: text,
          filter,
          topK,
        })
        setClipResponse(res)
        setClipViewer(null)
      } else if (mode === 'TEXT' && !overrideFrameUri) {
        if (!text) {
          message.warning('请输入查询描述，例如“夜间雨天高速施工反光锥桶占道”')
          setSearching(false)
          return
        }
        const res = await searchApi.searchByText({
          indexCode: targetIndex,
          strategyCode: strategyCode || undefined,
          strategyOverride: override,
          queryText: text,
          filter,
          topK,
        })
        setResponse(res)
        setClipViewer(null)
        setFrameSort(defaultFrameSort({
          searchKind: 'TEXT',
          enableImageVec: Boolean(override.enableImageVec),
          enableTextVec: Boolean(override.enableTextVec),
          enableFulltext: Boolean(override.enableFulltext),
          rerankEnabled: Boolean(override.rerankEnabled),
          items: res.items,
        }))
      } else {
        const uriToUse = overrideFrameUri ?? frameUri
        if (!imageBase64 && !imageUrl.trim() && !uriToUse.trim()) {
          message.warning('请上传参考图片、粘贴图片或输入图片 URL')
          setSearching(false)
          return
        }
        const res = await searchApi.searchByImage({
          indexCode: targetIndex,
          imageBase64: overrideFrameUri ? undefined : imageBase64 || undefined,
          imageUrl: overrideFrameUri ? undefined : imageUrl.trim() || undefined,
          frameUri: uriToUse.trim() || undefined,
          queryText: text || undefined,
          filter,
          topK,
        })
        setResponse(res)
        setClipViewer(null)
        setFrameSort(defaultFrameSort({
          searchKind: 'IMAGE',
          enableImageVec: true,
          enableTextVec: false,
          enableFulltext: false,
          rerankEnabled: false,
          items: res.items,
        }))
      }
    } catch (e) {
      message.error(getErrorMessage(e))
    } finally {
      setSearching(false)
    }
  }

  const hasImageQuery = Boolean(imageBase64 || imageUrl.trim() || frameUri.trim() || queryText.trim())

  const clearImageQuery = () => {
    setImageBase64('')
    setImageUrl('')
    setFrameUri('')
    setQueryText('')
  }

  const handleSearchSimilar = (item: FusedResultItem) => {
    if (!item.document.frameUri) return
    setMode('IMAGE')
    setImageBase64('')
    setImageUrl('')
    setFrameUri(item.document.frameUri)
    runSearch(item.document.frameUri)
  }

  return (
    <div className="search-page">
      <div className="page-header-bar">
        <div>
          <h2 className="page-title search-page-title">多模态数据挖掘检索</h2>
          <p className="page-subtitle">文搜图可组合图向量、文本向量与中文分词；文搜 Clip 按整段驾驶行为检索；图搜图支持上传、网络地址或已有帧。</p>
        </div>
      </div>

      <Card className="search-workbench">
        <div className="search-workbench-top">
          <Segmented
            value={mode}
            onChange={(v) => {
              setMode(v as 'TEXT' | 'CLIP' | 'IMAGE')
              setClipViewer(null)
              setSelectedItem(null)
            }}
            options={[
              { value: 'TEXT', label: '文搜图', icon: <SearchOutlined /> },
              { value: 'CLIP', label: '文搜 Clip', icon: <VideoCameraOutlined /> },
              { value: 'IMAGE', label: '图搜图', icon: <PictureOutlined /> },
            ]}
          />
        </div>

        {mode === 'TEXT' || mode === 'CLIP' ? (
          <div className="search-query-row">
            <Input
              size="large"
              allowClear
              value={queryText}
              onChange={(e) => setQueryText(e.target.value)}
              onPressEnter={() => runSearch()}
              placeholder={
                mode === 'CLIP'
                  ? '输入整段驾驶行为描述，如：左侧轿车切入加塞、自车跟随大货车通过红绿灯路口、收费站低速跟车通行...'
                  : '输入中文场景描述，如：夜间中雨高速施工反光锥桶占道、防撞缓冲车、路口鬼探头...'
              }
            />
            <Button type="primary" size="large" icon={<SearchOutlined />} loading={searching} onClick={() => runSearch()}>
              执行检索
            </Button>
          </div>
        ) : (
            <Row gutter={[14, 12]}>
              <Col xs={24} md={10}>
                <Upload.Dragger
                  accept="image/*"
                  showUploadList={false}
                  beforeUpload={async (file) => {
                    const b64 = await fileToBase64(file)
                    setImageBase64(b64)
                    setImageUrl('')
                    setFrameUri('')
                    return false
                  }}
                >
                  {imageBase64 ? (
                    <div className="image-query-preview">
                      <img src={imageBase64} alt="query" style={{ maxHeight: 140, maxWidth: '100%', objectFit: 'contain' }} />
                      <Button
                        className="image-query-clear"
                        size="small"
                        shape="circle"
                        aria-label="清除参考图"
                        icon={<CloseOutlined />}
                        onClick={(event) => {
                          event.stopPropagation()
                          setImageBase64('')
                        }}
                      />
                    </div>
                  ) : (
                    <>
                      <p className="ant-upload-drag-icon"><InboxOutlined /></p>
                      <p className="ant-upload-text">点击或拖拽参考图到此处</p>
                      <p className="ant-upload-hint">支持 JPEG / PNG / WEBP，自动转 Base64 编码</p>
                    </>
                  )}
                </Upload.Dragger>
              </Col>
              <Col xs={24} md={14}>
                <Space direction="vertical" style={{ width: '100%' }} size={10}>
                  <Input
                    allowClear
                    addonBefore="图片 URL"
                    placeholder="或输入 http(s)://... 网络图片地址"
                    value={imageUrl}
                    onChange={(e) => {
                      setImageUrl(e.target.value)
                      if (e.target.value) {
                        setImageBase64('')
                        setFrameUri('')
                      }
                    }}
                  />
                  <Input
                    allowClear
                    addonBefore="已有帧 URI"
                    placeholder="bos://.../data.tar#data/xxx.jpg（点击结果卡片「以图搜图」自动填充）"
                    value={frameUri}
                    onChange={(e) => {
                      setFrameUri(e.target.value)
                      if (e.target.value) {
                        setImageBase64('')
                        setImageUrl('')
                      }
                    }}
                  />
                  <Input
                    allowClear
                    addonBefore="组合文本（可选）"
                    placeholder="多模态模型支持「图 + 文」组合检索，如：夜间雨天类似场景"
                    value={queryText}
                    onChange={(e) => setQueryText(e.target.value)}
                    onPressEnter={() => runSearch()}
                  />
                  <Space>
                    <Button type="primary" icon={<SearchOutlined />} loading={searching} onClick={() => runSearch()}>
                      执行检索
                    </Button>
                    <Button disabled={!hasImageQuery} onClick={clearImageQuery}>
                      清除条件
                    </Button>
                  </Space>
                </Space>
              </Col>
            </Row>
        )}

        <div className="search-toolbar">
          <label className="field-label">
            <span>{mode === 'CLIP' ? 'Clip 检索索引' : '检索索引'}</span>
            <Select
              placeholder="选择检索索引"
              popupMatchSelectWidth={false}
              value={(mode === 'CLIP' ? clipIndexCode : indexCode) || undefined}
              onChange={mode === 'CLIP' ? setClipIndexCode : setIndexCode}
              options={(mode === 'CLIP' ? clipIndexes : frameIndexes).map((i) => ({
                value: i.code,
                label: `${i.name} [${i.collectionOrTable}]`,
              }))}
            />
          </label>
          {mode === 'TEXT' && (
            <label className="field-label">
              <span>融合策略</span>
              <Select
                placeholder="选择策略模板"
                popupMatchSelectWidth={false}
                value={strategyCode || undefined}
                onChange={(code) => {
                  const found = strategies.find((s) => s.code === code)
                  if (found) applyStrategyPreset(found, true)
                }}
                options={strategies.map((s) => ({ value: s.code, label: s.name }))}
              />
            </label>
          )}
          <div className="toolbar-tail">
            <label className="field-label field-label-narrow">
              <span>返回 TopK</span>
              <InputNumber min={1} max={500} value={topK} onChange={(v) => setTopK(v || 30)} />
            </label>
            <label className="field-label field-label-cosine">
              <span>最低余弦相似度</span>
              <div className="cosine-inline">
                <Slider
                  min={0}
                  max={1}
                  step={0.01}
                  value={minCosine ?? 0}
                  tooltip={{ formatter: (v) => ((v ?? 0) <= 0 ? '不限' : (v ?? 0).toFixed(2)) }}
                  onChange={(v) => setMinCosine(v <= 0 ? undefined : v)}
                />
                <strong>{minCosine == null || minCosine <= 0 ? '不限' : minCosine.toFixed(2)}</strong>
              </div>
            </label>
          </div>
        </div>

        <Collapse
          ghost
          style={{ marginTop: 10 }}
          items={[
            ...(mode === 'TEXT' || mode === 'CLIP'
              ? [
                  {
                    key: 'strategy-tune',
                    label: (
                      <Space size={6}>
                        <SlidersOutlined />
                        <span>召回通道与融合</span>
                      </Space>
                    ),
                    children: (
                      <div className="tune-panel">
                        <Row gutter={[16, 12]}>
                          {mode === 'TEXT' && (
                            <Col xs={24} md={8}>
                              <Space style={{ marginBottom: 4 }}>
                                <Switch
                                  size="small"
                                  checked={override.enableImageVec}
                                  onChange={(v) => setOverride({ ...override, enableImageVec: v })}
                                />
                                <span>图向量 image_vec{fusionActive ? `（权重 ${override.weightImageVec}）` : ''}</span>
                              </Space>
                              <Slider
                                min={0}
                                max={1}
                                step={0.05}
                                disabled={!override.enableImageVec || !fusionActive}
                                value={override.weightImageVec}
                                onChange={(v) => setOverride({ ...override, weightImageVec: v })}
                              />
                            </Col>
                          )}
                          <Col xs={24} md={mode === 'CLIP' ? 12 : 8}>
                            <Space style={{ marginBottom: 4 }}>
                              <Switch
                                size="small"
                                checked={activeOverride.enableTextVec}
                                onChange={(v) => updateActiveOverride({ ...activeOverride, enableTextVec: v })}
                              />
                              <span>文本向量 text_vec{fusionActive ? `（权重 ${activeOverride.weightTextVec}）` : ''}</span>
                            </Space>
                            <Slider
                              min={0}
                              max={1}
                              step={0.05}
                              disabled={!activeOverride.enableTextVec || !fusionActive}
                              value={activeOverride.weightTextVec}
                              onChange={(v) => updateActiveOverride({ ...activeOverride, weightTextVec: v })}
                            />
                          </Col>
                          <Col xs={24} md={mode === 'CLIP' ? 12 : 8}>
                            <Space style={{ marginBottom: 4 }}>
                              <Switch
                                size="small"
                                checked={activeOverride.enableFulltext}
                                onChange={(v) => updateActiveOverride({ ...activeOverride, enableFulltext: v })}
                              />
                              <span>中文分词 BM25{fusionActive ? `（权重 ${activeOverride.weightFulltext}）` : ''}</span>
                            </Space>
                            <Slider
                              min={0}
                              max={1}
                              step={0.05}
                              disabled={!activeOverride.enableFulltext || !fusionActive}
                              value={activeOverride.weightFulltext}
                              onChange={(v) => updateActiveOverride({ ...activeOverride, weightFulltext: v })}
                            />
                          </Col>
                        </Row>
                        <p className="tune-hint">
                          {fusionActive
                            ? '两路及以上会按权重合成一条排序。只开一路时，顺序就是这一路自己的相似度。'
                            : mode === 'CLIP'
                              ? '文搜 Clip 支持文本语义向量与中文分词两路。两路同时打开时融合算法和权重才会参与排序。'
                              : '当前只开了图向量。再打开文本向量或中文分词后，融合算法和权重才会参与排序。'}
                        </p>
                        <div className="tune-row">
                          <label className={`tune-field${fusionActive ? '' : ' is-inactive'}`}>
                            <span>融合算法</span>
                            <Select
                              disabled={!fusionActive}
                              value={activeOverride.fusionMethod}
                              onChange={(v) => updateActiveOverride({ ...activeOverride, fusionMethod: v as FusionMethod })}
                              options={[
                                { value: 'WEIGHTED_RRF', label: '加权 RRF（推荐）' },
                                { value: 'MINMAX_WEIGHTED', label: 'Min-Max 归一化加权' },
                              ]}
                            />
                            <em>{fusionActive ? '决定多路结果怎么合成' : '至少打开两路才生效'}</em>
                          </label>
                          <label className={`tune-field${rrfActive ? '' : ' is-inactive'}`}>
                            <span>RRF 常数 k</span>
                            <InputNumber
                              min={1}
                              max={500}
                              disabled={!rrfActive}
                              value={activeOverride.rrfK}
                              onChange={(v) => updateActiveOverride({ ...activeOverride, rrfK: v || 60 })}
                            />
                            <em>{rrfActive ? '越大越削弱名次差异' : '只在加权 RRF 且多路时生效'}</em>
                          </label>
                          <label className={`tune-field${activeOverride.enableFulltext ? '' : ' is-inactive'}`}>
                            <span>分词模式</span>
                            <Select
                              disabled={!activeOverride.enableFulltext}
                              value={activeOverride.fulltextMatchMode}
                              onChange={(v) => updateActiveOverride({ ...activeOverride, fulltextMatchMode: v as FulltextMatchMode })}
                              options={[
                                { value: 'MATCH_ANY', label: 'MATCH_ANY（任一词）' },
                                { value: 'MATCH_ALL', label: 'MATCH_ALL（全部词）' },
                                { value: 'MATCH_PHRASE', label: 'MATCH_PHRASE（短语）' },
                              ]}
                            />
                            <em>{activeOverride.enableFulltext ? '只作用于中文分词这一路' : '打开中文分词后才生效'}</em>
                          </label>
                          <label className="tune-field">
                            <span>模型精排</span>
                            <div className="tune-rerank">
                              <Switch
                                checked={activeOverride.rerankEnabled}
                                onChange={(v) => updateActiveOverride({ ...activeOverride, rerankEnabled: v })}
                              />
                              <Select
                                allowClear
                                disabled={!activeOverride.rerankEnabled}
                                placeholder="选择 Reranker 模型"
                                value={activeOverride.rerankerModelId ?? undefined}
                                onChange={(v) => updateActiveOverride({ ...activeOverride, rerankerModelId: v ?? null })}
                                options={rerankers.map((r) => ({ value: r.id, label: r.name }))}
                              />
                            </div>
                            <em>融合之后用模型再排一次，与上面的算法无关</em>
                          </label>
                        </div>
                      </div>
                    ),
                  },
                ]
              : []),
            {
              key: 'scalar-filter',
              label: '标量过滤',
              children: (
                <ScalarFilterPanel value={filter} onChange={setFilter} />
              ),
            },
          ]}
        />
      </Card>

      {mode === 'CLIP' ? (
        clipResponse && (
          <>
            {clipResponse.warnings.length > 0 && (
              <Alert
                type="warning"
                showIcon
                style={{ marginBottom: 12 }}
                message={clipResponse.warnings.join('；')}
              />
            )}
            <div className="latency-bar">
              <ClockCircleOutlined style={{ color: '#165dff' }} />
              <strong>总耗时 {clipResponse.latency.totalMs}ms</strong>
              <Tag color="blue">{clipResponse.engineType}</Tag>
              <Tag color="purple">模型：{clipResponse.embeddingModelCode}</Tag>
              <span>编码：{clipResponse.latency.textEmbedMs}ms</span>
              <span>文向量：{clipResponse.latency.textVecRecallMs}ms（{clipResponse.channelRecallCounts.TEXT_VEC ?? 0}段）</span>
              <span>分词：{clipResponse.latency.fulltextRecallMs}ms（{clipResponse.channelRecallCounts.FULLTEXT_BM25 ?? 0}段）</span>
              <span>融合：{clipResponse.latency.fusionMs}ms</span>
              {clipResponse.latency.rerankMs > 0 && <span>精排：{clipResponse.latency.rerankMs}ms</span>}
              <span style={{ marginLeft: 'auto', fontWeight: 500 }}>
                命中 {clipResponse.items.length} 段
                {visibleClipItems.length !== clipResponse.items.length ? `，余弦筛选后 ${visibleClipItems.length} 段` : ''}
              </span>
            </div>
          </>
        )
      ) : (
        response && (
          <>
            {response.warnings.length > 0 && (
              <Alert
                type="warning"
                showIcon
                style={{ marginBottom: 12 }}
                message={response.warnings.join('；')}
              />
            )}
            <div className="latency-bar">
              <ClockCircleOutlined style={{ color: '#165dff' }} />
              <strong>总耗时 {response.latency.totalMs}ms</strong>
              <Tag color="blue">{response.engineType}</Tag>
              <Tag color="purple">模型：{response.embeddingModelCode}</Tag>
              <span>编码：{response.latency.imageEmbedMs + response.latency.textEmbedMs}ms</span>
              <span>图向量：{response.latency.imageVecRecallMs}ms（{response.channelRecallCounts.IMAGE_VEC ?? 0}条）</span>
              <span>文向量：{response.latency.textVecRecallMs}ms（{response.channelRecallCounts.TEXT_VEC ?? 0}条）</span>
              <span>分词：{response.latency.fulltextRecallMs}ms（{response.channelRecallCounts.FULLTEXT_BM25 ?? 0}条）</span>
              <span>融合：{response.latency.fusionMs}ms</span>
              {response.latency.rerankMs > 0 && <span>精排：{response.latency.rerankMs}ms</span>}
              <span style={{ marginLeft: 'auto', fontWeight: 500 }}>
                命中 {response.items.length} 帧
                {visibleItems.length !== response.items.length ? `，余弦筛选后 ${visibleItems.length} 帧` : ''}
              </span>
            </div>
          </>
        )
      )}

      <div className="result-stage">
        {mode !== 'CLIP' && (
          <div className="result-view-bar">
            {visibleItems.length > 0 && (
              <label className="frame-sort-field">
                <span>排序</span>
                <Select
                  size="small"
                  value={frameSort}
                  aria-label="结果排序"
                  popupMatchSelectWidth={false}
                  onChange={(value) => setFrameSort(value)}
                  options={FRAME_SORT_OPTIONS.map((option) => ({
                    ...option,
                    disabled: !frameSortAvailable(visibleItems, option.value),
                  }))}
                />
              </label>
            )}
            <Segmented
              value={resultView}
              onChange={(value) => setResultView(value as 'clip' | 'frame')}
              options={[
                { value: 'clip', label: response ? `Clip ${clipGroups.length}` : 'Clip' },
                { value: 'frame', label: response ? `帧 ${visibleItems.length}` : '帧' },
              ]}
            />
          </div>
        )}
        {searching ? (
          <GallerySkeleton />
        ) : mode === 'CLIP' ? (
          clipResponse && behaviorClipGroups.length > 0 ? (
            <div className="clip-gallery-grid">
              {behaviorClipGroups.map((group, index) => (
                <ClipResultCard
                  key={group.key}
                  group={group}
                  order={index + 1}
                  indexCode={clipResponse.indexCode}
                  storageCode={clipResponse.storageCode}
                  sortKey={behaviorRankSort}
                  onOpen={(frameIndex) => setClipViewer({ group, frameIndex, order: index + 1 })}
                />
              ))}
            </div>
          ) : (
            <Card className="search-empty">
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description={
                  clipResponse
                    ? minCosine
                      ? '没有达到余弦相似度下限的片段'
                      : '未命中符合条件的 Clip 片段'
                    : '输入整段驾驶行为描述开始检索 Clip'
                }
              />
            </Card>
          )
        ) : response && visibleItems.length > 0 ? (
          resultView === 'clip' ? (
            <div className="clip-gallery-grid">
              {clipGroups.map((group, index) => (
                <ClipResultCard
                  key={group.key}
                  group={group}
                  order={index + 1}
                  indexCode={response.indexCode}
                  storageCode={response.storageCode}
                  sortKey={frameSort}
                  onOpen={(frameIndex) => setClipViewer({ group, frameIndex, order: index + 1 })}
                />
              ))}
            </div>
          ) : (
            <div className="frame-gallery-grid">
              {sortedFrames.map((item, index) => (
                <FrameResultCard
                  key={item.docKey}
                  item={item}
                  displayRank={index + 1}
                  sortKey={frameSort}
                  indexCode={response.indexCode}
                  storageCode={response.storageCode}
                  onSelect={setSelectedItem}
                  onSearchSimilar={handleSearchSimilar}
                />
              ))}
            </div>
          )
        ) : (
          <Card className="search-empty">
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description={
                response
                  ? minCosine
                    ? '没有达到余弦相似度下限的结果'
                    : '未命中符合条件的帧'
                  : '输入查询或上传参考图开始检索'
              }
            />
          </Card>
        )}
      </div>

      <FrameDetailDrawer
        item={selectedItem}
        indexCode={response?.indexCode || indexCode}
        storageCode={response?.storageCode}
        onClose={() => setSelectedItem(null)}
        onSearchSimilar={handleSearchSimilar}
      />
      <ClipStackViewer
        group={clipViewer?.group ?? null}
        order={clipViewer?.order ?? 0}
        initialIndex={clipViewer?.frameIndex ?? 0}
        indexCode={mode === 'CLIP' ? (clipResponse?.indexCode || clipIndexCode) : (response?.indexCode || indexCode)}
        storageCode={mode === 'CLIP' ? clipResponse?.storageCode : response?.storageCode}
        sortKey={mode === 'CLIP' ? behaviorRankSort : frameSort}
        onClose={() => setClipViewer(null)}
        onSearchSimilar={handleSearchSimilar}
      />
    </div>
  )
}
