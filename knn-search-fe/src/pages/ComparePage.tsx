import {
  DeleteOutlined,
  InboxOutlined,
  PlusOutlined,
  SwapOutlined,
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
  Slider,
  Space,
  Spin,
  Tag,
  Upload,
  message,
} from 'antd'
import { useEffect, useMemo, useState } from 'react'
import { configApi } from '../api/config'
import { getErrorMessage } from '../api/http'
import { searchApi } from '../api/search'
import { FrameDetailDrawer } from '../components/FrameDetailDrawer'
import { FrameResultCard } from '../components/FrameResultCard'
import { rankSortKey } from '../components/frameSort'
import { passesCosine } from '../components/KnnScoreRow'
import { DEFAULT_SCALAR_FILTER, ScalarFilterPanel } from '../components/ScalarFilterPanel'
import type {
  CompareResponse,
  CompareVariant,
  FusedResultItem,
  RetrievalIndexConfig,
  ScalarFilter,
  SearchStrategyConfig,
} from '../types'

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = reject
    reader.readAsDataURL(file)
  })
}

export function ComparePage() {
  const [mode, setMode] = useState<'TEXT_TO_IMAGE' | 'IMAGE_TO_IMAGE'>('TEXT_TO_IMAGE')
  const [indexes, setIndexes] = useState<RetrievalIndexConfig[]>([])
  const [strategies, setStrategies] = useState<SearchStrategyConfig[]>([])

  const [queryText, setQueryText] = useState('')
  const [imageBase64, setImageBase64] = useState('')
  const [imageUrl, setImageUrl] = useState('')
  const [filter, setFilter] = useState<ScalarFilter>(DEFAULT_SCALAR_FILTER)
  const [minCosine, setMinCosine] = useState<number>()
  const [topK, setTopK] = useState(15)

  const [variants, setVariants] = useState<CompareVariant[]>([
    { label: '方案 A', indexCode: '', strategyCode: '' },
    { label: '方案 B', indexCode: '', strategyCode: '' },
  ])

  const [running, setRunning] = useState(false)
  const [result, setResult] = useState<CompareResponse | null>(null)
  const [drawerState, setDrawerState] = useState<{
    item: FusedResultItem
    indexCode: string
    storageCode?: string | null
  } | null>(null)

  useEffect(() => {
    Promise.all([configApi.listIndexes(), configApi.listStrategies()])
      .then(([idxs, strats]) => {
        const activeIdxs = idxs.filter((i) => i.enabled)
        setIndexes(activeIdxs)
        setStrategies(strats)
        if (activeIdxs.length) {
          setVariants([
            {
              label: '方案 A',
              indexCode: activeIdxs[0].code,
              strategyCode: strats[0]?.code ?? '',
            },
            {
              label: '方案 B',
              indexCode: activeIdxs[1]?.code ?? activeIdxs[0].code,
              strategyCode: strats[1]?.code ?? strats[0]?.code ?? '',
            },
          ])
        }
      })
      .catch((e) => message.error(getErrorMessage(e)))
  }, [])

  // 计算跨方案共同命中的 docKey，便于高亮对比
  const sharedDocKeys = useMemo(() => {
    if (!result || result.variants.length < 2) return new Set<string>()
    const counts = new Map<string, number>()
    for (const v of result.variants) {
      const seen = new Set(v.response.items.filter((item) => passesCosine(item, minCosine)).map((i) => i.docKey))
      seen.forEach((k) => counts.set(k, (counts.get(k) ?? 0) + 1))
    }
    const shared = new Set<string>()
    counts.forEach((cnt, key) => {
      if (cnt >= 2) shared.add(key)
    })
    return shared
  }, [result, minCosine])

  const runCompare = async () => {
    if (variants.some((v) => !v.indexCode)) {
      message.warning('请为每组对比方案选择检索索引')
      return
    }
    if (mode === 'TEXT_TO_IMAGE' && !queryText.trim()) {
      message.warning('请输入待对比的查询文本')
      return
    }
    if (mode === 'IMAGE_TO_IMAGE' && !imageBase64 && !imageUrl.trim()) {
      message.warning('请上传参考图或输入图片 URL')
      return
    }
    setRunning(true)
    try {
      const res = await searchApi.compare({
        mode,
        queryText: queryText.trim() || undefined,
        imageBase64: imageBase64 || undefined,
        imageUrl: imageUrl.trim() || undefined,
        filter,
        topK,
        variants,
      })
      setResult(res)
    } catch (e) {
      message.error(getErrorMessage(e))
    } finally {
      setRunning(false)
    }
  }

  return (
    <div>
      <div className="page-header-bar">
        <div>
          <h2 className="page-title">模型 / 策略 A/B 效果对比</h2>
          <p className="page-subtitle">同一 Query 并发请求 2~3 组不同的 Embedding 模型、向量引擎或融合/精排策略，直观评测召回差异与重合度</p>
        </div>
        <Segmented
          value={mode}
          onChange={(v) => setMode(v as 'TEXT_TO_IMAGE' | 'IMAGE_TO_IMAGE')}
          options={[
            { value: 'TEXT_TO_IMAGE', label: '文搜图对比' },
            { value: 'IMAGE_TO_IMAGE', label: '图搜图对比' },
          ]}
        />
      </div>

      <Card style={{ marginBottom: 14 }}>
        <Space direction="vertical" style={{ width: '100%' }} size={12}>
          {mode === 'TEXT_TO_IMAGE' ? (
            <Input
              size="large"
              value={queryText}
              onChange={(e) => setQueryText(e.target.value)}
              onPressEnter={runCompare}
              placeholder="输入统一对比查询，如：雨夜高速大货车压实线加塞、施工锥桶占道..."
            />
          ) : (
            <Row gutter={12}>
              <Col xs={24} md={10}>
                <Upload.Dragger
                  accept="image/*"
                  showUploadList={false}
                  beforeUpload={async (file) => {
                    setImageBase64(await fileToBase64(file))
                    setImageUrl('')
                    return false
                  }}
                >
                  {imageBase64 ? (
                    <img src={imageBase64} alt="compare" style={{ maxHeight: 110, maxWidth: '100%' }} />
                  ) : (
                    <p><InboxOutlined /> 上传统一对比参考图</p>
                  )}
                </Upload.Dragger>
              </Col>
              <Col xs={24} md={14}>
                <Input
                  addonBefore="图片 URL"
                  placeholder="或输入网络图片地址"
                  value={imageUrl}
                  onChange={(e) => {
                    setImageUrl(e.target.value)
                    if (e.target.value) setImageBase64('')
                  }}
                />
              </Col>
            </Row>
          )}

          <Row gutter={[12, 12]}>
            {variants.map((v, idx) => (
              <Col xs={24} md={variants.length === 3 ? 8 : 12} key={idx}>
                <Card
                  size="small"
                  title={
                    <Input
                      variant="borderless"
                      value={v.label}
                      style={{ fontWeight: 600, padding: 0 }}
                      onChange={(e) => {
                        const next = [...variants]
                        next[idx] = { ...v, label: e.target.value }
                        setVariants(next)
                      }}
                    />
                  }
                  extra={
                    variants.length > 2 && (
                      <Button
                        size="small"
                        type="text"
                        danger
                        icon={<DeleteOutlined />}
                        onClick={() => setVariants(variants.filter((_, i) => i !== idx))}
                      />
                    )
                  }
                >
                  <Space direction="vertical" style={{ width: '100%' }} size={8}>
                    <Select
                      style={{ width: '100%' }}
                      placeholder="选择检索索引（数据源 + 模型）"
                      value={v.indexCode || undefined}
                      onChange={(code) => {
                        const next = [...variants]
                        next[idx] = { ...v, indexCode: code }
                        setVariants(next)
                      }}
                      options={indexes.map((i) => ({ value: i.code, label: `${i.name} [${i.collectionOrTable}]` }))}
                    />
                    {mode === 'TEXT_TO_IMAGE' && (
                      <Select
                        style={{ width: '100%' }}
                        placeholder="选择融合 / 精排策略"
                        value={v.strategyCode || undefined}
                        onChange={(code) => {
                          const next = [...variants]
                          next[idx] = { ...v, strategyCode: code }
                          setVariants(next)
                        }}
                        options={strategies.map((s) => ({ value: s.code, label: s.name }))}
                      />
                    )}
                  </Space>
                </Card>
              </Col>
            ))}
          </Row>

          <Collapse
            ghost
            items={[
              {
                key: 'filter',
                label: '统一标量预过滤条件',
                children: (
                  <ScalarFilterPanel value={filter} onChange={setFilter} />
                ),
              },
            ]}
          />

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <Space>
              <span>每组 TopK：</span>
              <InputNumber min={1} max={100} value={topK} onChange={(v) => setTopK(v || 15)} />
              <span>最低余弦相似度</span>
              <div className="cosine-inline" style={{ width: 180 }}>
                <Slider
                  min={0}
                  max={1}
                  step={0.01}
                  value={minCosine ?? 0}
                  onChange={(v) => setMinCosine(v <= 0 ? undefined : v)}
                />
                <strong>{minCosine == null || minCosine <= 0 ? '不限' : minCosine.toFixed(2)}</strong>
              </div>
              {variants.length < 3 && (
                <Button
                  icon={<PlusOutlined />}
                  onClick={() =>
                    setVariants([
                      ...variants,
                      {
                        label: `方案 ${String.fromCharCode(65 + variants.length)}`,
                        indexCode: indexes[0]?.code ?? '',
                        strategyCode: strategies[0]?.code ?? '',
                      },
                    ])
                  }
                >
                  增加第 3 组对比
                </Button>
              )}
            </Space>
            <Button type="primary" size="large" icon={<SwapOutlined />} loading={running} onClick={runCompare}>
              开始 A/B 对比
            </Button>
          </div>
        </Space>
      </Card>

      {result && (
        <>
          <Alert
            type="info"
            showIcon
            style={{ marginBottom: 14 }}
            message={`A/B 并发对比完成（总耗时 ${result.totalMs}ms，绿色边框标记为跨方案共同命中帧）`}
            description={
              <Space wrap size={16}>
                {result.overlaps.map((o, idx) => (
                  <span key={idx}>
                    <strong>{o.leftLabel} vs {o.rightLabel}</strong>：共同命中 {o.overlap.intersectionCount} 帧 ·
                    重合率 {(o.overlap.overlapRatio * 100).toFixed(1)}% ·
                    Jaccard {(o.overlap.jaccard * 100).toFixed(1)}%
                  </span>
                ))}
              </Space>
            }
          />

          <Spin spinning={running}>
            <div
              className="compare-columns"
              style={{ gridTemplateColumns: `repeat(${result.variants.length}, minmax(0, 1fr))` }}
            >
              {result.variants.map((v, idx) => (
                <Card
                  key={idx}
                  size="small"
                  title={
                    <Space wrap>
                      <span>{v.label}</span>
                      <Tag color="blue">{v.response.engineType}</Tag>
                      <Tag color="purple">{v.response.embeddingModelCode}</Tag>
                    </Space>
                  }
                  extra={<Tag color="geekblue">{v.response.latency.totalMs}ms · {v.response.items.length}帧</Tag>}
                >
                  {v.response.items.filter((item) => passesCosine(item, minCosine)).length ? (
                    <Space direction="vertical" style={{ width: '100%' }} size={12}>
                      {v.response.items.filter((item) => passesCosine(item, minCosine)).map((item) => (
                        <FrameResultCard
                          key={item.docKey}
                          item={item}
                          indexCode={v.response.indexCode}
                          storageCode={v.response.storageCode}
                          sortKey={rankSortKey(v.response.items)}
                          sharedHighlight={sharedDocKeys.has(item.docKey)}
                          onSelect={(it) =>
                            setDrawerState({
                              item: it,
                              indexCode: v.response.indexCode,
                              storageCode: v.response.storageCode,
                            })
                          }
                        />
                      ))}
                    </Space>
                  ) : (
                    <Empty description="无命中" />
                  )}
                </Card>
              ))}
            </div>
          </Spin>
        </>
      )}

      <FrameDetailDrawer
        item={drawerState?.item ?? null}
        indexCode={drawerState?.indexCode ?? ''}
        storageCode={drawerState?.storageCode}
        onClose={() => setDrawerState(null)}
      />
    </div>
  )
}
