import { SearchOutlined } from '@ant-design/icons'
import { Button, Descriptions, Drawer, Space, Table, Tag } from 'antd'
import { buildFrameMediaUrl } from '../api/search'
import { getModalContainer } from '../runtime'
import type { FusedResultItem } from '../types'
import { FrameImage } from './FrameImage'

interface Props {
  item: FusedResultItem | null
  indexCode: string
  storageCode?: string | null
  onClose: () => void
  onSearchSimilar?: (item: FusedResultItem) => void
}

export function FrameDetailDrawer({ item, indexCode, storageCode, onClose, onSearchSimilar }: Props) {
  if (!item) return null
  const doc = item.document
  const fullUrl = buildFrameMediaUrl({ uri: doc.frameUri, storageCode, indexCode })
  const channelRows = Object.values(item.channelScores ?? {}).filter(Boolean)

  return (
    <Drawer
      title={`帧详情 · Rank #${item.finalRank}`}
      open={Boolean(item)}
      onClose={onClose}
      width={680}
      getContainer={getModalContainer}
      extra={
        onSearchSimilar && doc.frameUri ? (
          <Button
            type="primary"
            icon={<SearchOutlined />}
            onClick={() => {
              onClose()
              onSearchSimilar(item)
            }}
          >
            以此图搜图
          </Button>
        ) : null
      }
    >
      {fullUrl && (
        <div style={{ marginBottom: 16, borderRadius: 10, overflow: 'hidden', background: '#14161a' }}>
          <FrameImage src={fullUrl} alt={doc.frameId} style={{ width: '100%', display: 'block', maxHeight: 380, objectFit: 'contain' }} />
        </div>
      )}

      <Descriptions bordered size="small" column={2} style={{ marginBottom: 16 }}>
        <Descriptions.Item label="综合得分">{item.finalScore.toFixed(6)}</Descriptions.Item>
        <Descriptions.Item label="融合得分">{item.fusedScore.toFixed(6)}</Descriptions.Item>
        {item.rerankScore != null && (
          <Descriptions.Item label="精排得分">
            {item.rerankScore.toFixed(6)}（位次变化 {item.rankDelta != null && item.rankDelta > 0 ? `+${item.rankDelta}` : item.rankDelta ?? 0}）
          </Descriptions.Item>
        )}
        <Descriptions.Item label="相机视角">{doc.cameraView || '-'}</Descriptions.Item>
        <Descriptions.Item label="Clip ID" span={2}>
          <span style={{ fontFamily: 'monospace', fontSize: 12 }}>{doc.clipId || '-'}</span>
        </Descriptions.Item>
        <Descriptions.Item label="Frame ID">{doc.frameId || '-'}</Descriptions.Item>
        <Descriptions.Item label="采集时间">{doc.frameTs || '-'}</Descriptions.Item>
        <Descriptions.Item label="车辆 / 城市">{[doc.vehicleId, doc.city].filter(Boolean).join(' / ') || '-'}</Descriptions.Item>
        <Descriptions.Item label="车速 / 接管 / 送标">
          {doc.egoSpeed ?? '-'} km/h · {doc.hasTakeover ? '有接管' : '正常'} · {doc.labeled ? '已送标' : '未送标'}
        </Descriptions.Item>
        <Descriptions.Item label="向量版本" span={2}>{doc.embeddingVer || '-'}</Descriptions.Item>
        <Descriptions.Item label="中文描述" span={2}>{doc.captionZh || '（无）'}</Descriptions.Item>
        <Descriptions.Item label="标签" span={2}>
          <Space size={4} wrap>
            {(doc.tags ?? []).length ? doc.tags!.map((t) => <Tag key={t}>{t}</Tag>) : '-'}
          </Space>
        </Descriptions.Item>
        <Descriptions.Item label="场景属性" span={2}>
          <span style={{ fontFamily: 'monospace', fontSize: 12 }}>
            {doc.scene && Object.keys(doc.scene).length ? JSON.stringify(doc.scene) : '{}'}
          </span>
        </Descriptions.Item>
        <Descriptions.Item label="帧 URI" span={2}>
          <span style={{ fontFamily: 'monospace', fontSize: 11, wordBreak: 'break-all' }}>{doc.frameUri || '-'}</span>
        </Descriptions.Item>
      </Descriptions>

      <h4 style={{ margin: '0 0 8px' }}>各路召回得分拆解</h4>
      <Table
        size="small"
        rowKey="channel"
        pagination={false}
        dataSource={channelRows}
        columns={[
          { title: '通道', dataIndex: 'channel', render: (v: string) => <Tag>{v}</Tag> },
          { title: '路内排名', dataIndex: 'rank', render: (v: number) => `#${v}` },
          { title: '原始分', dataIndex: 'rawScore', render: (v: number) => v.toFixed(6) },
          { title: '归一化 / RRF 项', dataIndex: 'normalizedScore', render: (v: number) => v.toFixed(6) },
          { title: '加权贡献', dataIndex: 'contribution', render: (v: number) => v.toFixed(6) },
        ]}
      />
    </Drawer>
  )
}
