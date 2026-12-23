import { PictureOutlined, SearchOutlined } from '@ant-design/icons'
import { Button, Tooltip } from 'antd'
import { useState } from 'react'
import { buildFrameMediaUrl } from '../api/search'
import type { FusedResultItem } from '../types'
import { FrameImage } from './FrameImage'
import type { FrameSortKey } from './frameSort'
import { KnnScoreRow } from './KnnScoreRow'
import { OverflowPopover } from './OverflowPopover'

interface Props {
  item: FusedResultItem
  indexCode: string
  storageCode?: string | null
  sharedHighlight?: boolean
  displayRank?: number
  sortKey?: FrameSortKey
  onSelect: (item: FusedResultItem) => void
  onSearchSimilar?: (item: FusedResultItem) => void
}

export function FrameResultCard({
  item,
  indexCode,
  storageCode,
  sharedHighlight,
  displayRank,
  sortKey,
  onSelect,
  onSearchSimilar,
}: Props) {
  const [imgFailed, setImgFailed] = useState(false)
  const doc = item.document
  const thumbUrl = buildFrameMediaUrl({
    uri: doc.frameUri,
    storageCode,
    indexCode,
    width: 480,
  })

  return (
    <div
      className={`frame-card ${sharedHighlight ? 'frame-card-shared' : ''}`}
      onClick={() => onSelect(item)}
    >
      <div className="frame-thumb-wrap">
        {thumbUrl && !imgFailed ? (
          <FrameImage
            src={thumbUrl}
            alt={doc.frameId || doc.docKey}
            className="frame-thumb-img"
            onError={() => setImgFailed(true)}
          />
        ) : (
          <div style={{ color: '#86909c', textAlign: 'center', fontSize: 12, padding: 12 }}>
            <PictureOutlined style={{ fontSize: 22, display: 'block', marginBottom: 4 }} />
            {doc.frameUri ? '缩略图加载失败（检查对象存储配置）' : '无帧图 URI'}
          </div>
        )}
        <span className="frame-rank-badge" title={sortKey ? '按当前排序的名次' : '该帧在全部命中结果中的名次'}>
          第{displayRank ?? item.finalRank}名
        </span>
      </div>

      <div className="frame-card-body">
        <div className="frame-meta-row">
          <OverflowPopover text={doc.frameId || doc.docKey} className="clip-id" />
          <span>{doc.cameraView || '-'}</span>
        </div>

        <KnnScoreRow item={item} sortKey={sortKey} />
        {sharedHighlight && <span className="knn-score knn-score-shared">共同命中</span>}

        <OverflowPopover
          text={doc.captionZh}
          className="frame-caption"
          title="完整描述"
          empty={<span style={{ color: '#86909c' }}>（无中文描述）</span>}
        />

        <div className="frame-meta-row" style={{ marginTop: 'auto', paddingTop: 4 }}>
          <span>{[doc.city, doc.vehicleId, doc.frameTs?.slice(0, 19)].filter(Boolean).join(' · ') || ' '}</span>
          {onSearchSimilar && doc.frameUri && (
            <Tooltip title="以该帧为参考图执行图搜图">
              <Button
                size="small"
                type="link"
                icon={<SearchOutlined />}
                style={{ padding: 0, height: 'auto', fontSize: 12 }}
                onClick={(e) => {
                  e.stopPropagation()
                  onSearchSimilar(item)
                }}
              >
                以图搜图
              </Button>
            </Tooltip>
          )}
        </div>
      </div>
    </div>
  )
}
