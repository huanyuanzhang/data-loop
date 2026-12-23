import { LeftOutlined, PictureOutlined, RightOutlined, SearchOutlined } from '@ant-design/icons'
import { Button, Drawer, Tag } from 'antd'
import { useEffect, useState } from 'react'
import { buildFrameMediaUrl } from '../api/search'
import { getModalContainer } from '../runtime'
import type { FusedResultItem } from '../types'
import { FrameImage } from './FrameImage'
import type { ClipGroup } from './ClipResultCard'
import { compareByFrameSort, FRAME_SORT_OPTIONS, type FrameSortKey } from './frameSort'
import { KnnScoreRow } from './KnnScoreRow'

interface Props {
  group: ClipGroup | null
  order: number
  initialIndex: number
  indexCode: string
  storageCode?: string | null
  sortKey?: FrameSortKey
  onClose: () => void
  onSearchSimilar?: (item: FusedResultItem) => void
}

function bestFrameIndex(frames: FusedResultItem[], sortKey?: FrameSortKey) {
  let index = 0
  for (let i = 1; i < frames.length; i += 1) {
    if (compareByFrameSort(frames[i], frames[index], sortKey ?? 'fusion') < 0) index = i
  }
  return index
}

function coverPhrase(sortKey?: FrameSortKey) {
  if (sortKey === 'time') return '采集时间最早'
  const label = FRAME_SORT_OPTIONS.find((option) => option.value === sortKey)?.label ?? '排序分'
  return `${label}最高`
}

export function ClipStackViewer({
  group,
  order,
  initialIndex,
  indexCode,
  storageCode,
  sortKey,
  onClose,
  onSearchSimilar,
}: Props) {
  const frames = group?.frames ?? []
  const [index, setIndex] = useState(initialIndex)
  const [failed, setFailed] = useState<Record<number, boolean>>({})

  useEffect(() => {
    const last = Math.max(frames.length - 1, 0)
    setIndex(Math.min(Math.max(initialIndex, 0), last))
    setFailed({})
  }, [group?.key, initialIndex, frames.length])

  useEffect(() => {
    if (!group) return
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return
      if (event.key === 'ArrowLeft') {
        event.preventDefault()
        setIndex((current) => Math.max(0, current - 1))
      }
      if (event.key === 'ArrowRight') {
        event.preventDefault()
        setIndex((current) => Math.min(frames.length - 1, current + 1))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [group, frames.length])

  const frame = frames[index]
  const behavior = group?.clipBehavior
  const bestIndex = behavior ? behavior.coverIndex : (frames.length ? bestFrameIndex(frames, sortKey) : 0)
  const coverLabel = coverPhrase(sortKey)
  const behind = frames.slice(index + 1, index + 3)

  const mediaUrl = (item: FusedResultItem, width?: number) => buildFrameMediaUrl({
    uri: item.document.frameUri,
    storageCode,
    indexCode,
    width,
  })

  return (
    <Drawer
      title={group ? `第${order}段 · ${frames.length} 帧` : '片段'}
      open={Boolean(group)}
      onClose={onClose}
      width={760}
      getContainer={getModalContainer}
      extra={
        frame && onSearchSimilar && frame.document.frameUri ? (
          <Button
            type="primary"
            icon={<SearchOutlined />}
            onClick={() => {
              onClose()
              onSearchSimilar(frame)
            }}
          >
            以此图搜图
          </Button>
        ) : null
      }
    >
      {group && frame && (
        <div className="clip-viewer">
          {behavior && (
            <div className="clip-behavior-box">
              <div className="clip-behavior-header">
                <strong>整段驾驶行为</strong>
                <KnnScoreRow item={behavior.scoreItem} sortKey={sortKey} />
              </div>
              <p className="clip-behavior-caption">
                {behavior.captionZh || '（无整段行为描述）'}
              </p>
              {behavior.tags && behavior.tags.length > 0 && (
                <div className="clip-behavior-tags">
                  {behavior.tags.map((tag) => (
                    <Tag key={tag}>{tag}</Tag>
                  ))}
                </div>
              )}
            </div>
          )}
          <p className="clip-viewer-hint">
            {behavior
              ? `这一段按采集时间排了 ${frames.length} 帧。上方是整段驾驶行为描述，下方可以前后翻看每一帧的画面与单帧描述。`
              : `这一段按采集时间排了 ${frames.length} 帧。卡片封面是${coverLabel}的那一帧，这里可以前后翻看每一帧。`}
          </p>
          <div className="clip-viewer-stage">
            {behind.map((item, offset) => {
              const depth = behind.length - offset
              const url = mediaUrl(item, 640)
              return (
                <div key={item.docKey} className={`clip-viewer-sheet is-back-${depth}`} aria-hidden>
                  {url && <FrameImage src={url} alt="" />}
                </div>
              )
            })}
            <div className="clip-viewer-sheet is-front">
              {mediaUrl(frame) && !failed[index] ? (
                <FrameImage
                  src={mediaUrl(frame)}
                  alt={frame.document.frameId || group.clipId}
                  onError={() => setFailed((current) => ({ ...current, [index]: true }))}
                />
              ) : (
                <div className="clip-viewer-fallback">
                  <PictureOutlined />
                  <span>无帧图</span>
                </div>
              )}
              {!behavior && index === bestIndex && <span className="clip-viewer-best">{coverLabel}</span>}
            </div>
            <button
              type="button"
              className="clip-viewer-nav is-prev"
              aria-label="上一帧"
              disabled={index === 0}
              onClick={() => setIndex((current) => Math.max(0, current - 1))}
            >
              <LeftOutlined />
            </button>
            <button
              type="button"
              className="clip-viewer-nav is-next"
              aria-label="下一帧"
              disabled={index >= frames.length - 1}
              onClick={() => setIndex((current) => Math.min(frames.length - 1, current + 1))}
            >
              <RightOutlined />
            </button>
          </div>

          <div className="clip-viewer-toolbar">
            <span>第 {index + 1} / {frames.length} 帧</span>
            <span>{frame.document.frameTs?.slice(0, 19) || '无时间'}</span>
            {index === bestIndex && <Tag color="blue">{behavior ? '默认封面' : '封面帧'}</Tag>}
          </div>

          <div className="clip-viewer-strip" aria-label="本段全部帧">
            {frames.map((item, frameIndex) => {
              const url = mediaUrl(item, 160)
              return (
                <button
                  key={item.docKey}
                  type="button"
                  className={frameIndex === index ? 'is-active' : ''}
                  aria-label={`第 ${frameIndex + 1} 帧`}
                  onClick={() => setIndex(frameIndex)}
                >
                  {url && !failed[frameIndex] ? (
                    <FrameImage
                      src={url}
                      alt=""
                      onError={() => setFailed((current) => ({ ...current, [frameIndex]: true }))}
                    />
                  ) : (
                    <PictureOutlined />
                  )}
                </button>
              )
            })}
          </div>

          {!behavior && <KnnScoreRow item={frame} showFrameRank sortKey={sortKey} />}
          {behavior && <div className="clip-viewer-frame-label">当前帧画面描述</div>}
          <p className="clip-viewer-caption">
            {frame.document.captionZh || '（无中文描述）'}
          </p>
          <div className="clip-viewer-id">{group.clipId}</div>
        </div>
      )}
    </Drawer>
  )
}
