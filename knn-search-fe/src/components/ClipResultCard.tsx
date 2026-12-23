import { CaretRightOutlined, LeftOutlined, PauseOutlined, PictureOutlined, RightOutlined } from '@ant-design/icons'
import { useEffect, useState } from 'react'
import { loadFrameImage } from '../api/frameImage'
import { buildFrameMediaUrl } from '../api/search'
import type { ClipSearchItem, FusedResultItem } from '../types'
import { FrameImage } from './FrameImage'
import { compareByFrameSort, type FrameSortKey } from './frameSort'
import { KnnScoreRow } from './KnnScoreRow'
import { OverflowPopover } from './OverflowPopover'

export interface ClipBehaviorMeta {
  captionZh?: string
  tags?: string[]
  scene?: Record<string, unknown>
  scoreItem: FusedResultItem
  coverIndex: number
}

export interface ClipGroup {
  key: string
  clipId: string
  cameraView: string
  frames: FusedResultItem[]
  best: FusedResultItem
  clipBehavior?: ClipBehaviorMeta
}

export function clipItemsToGroups(items: ClipSearchItem[]): ClipGroup[] {
  return items.map((item) => {
    const scoreItem: FusedResultItem = {
      docKey: item.docKey,
      finalRank: item.finalRank,
      finalScore: item.finalScore,
      fusedScore: item.fusedScore,
      rerankScore: item.rerankScore,
      rankDelta: item.rankDelta,
      document: item.clip,
      channelScores: item.channelScores,
    }
    const rawFrames = item.frames.length > 0 ? item.frames : [item.clip]
    const frames: FusedResultItem[] = rawFrames
      .map((doc) => ({
        docKey: doc.docKey || `${doc.clipId ?? item.clip.clipId}|${doc.cameraView ?? ''}|${doc.frameId ?? ''}`,
        finalRank: item.finalRank,
        finalScore: item.finalScore,
        fusedScore: item.fusedScore,
        rerankScore: item.rerankScore,
        rankDelta: item.rankDelta,
        document: doc,
        channelScores: item.channelScores,
      }))
      .sort(compareFrameTime)
    let cover = Math.floor(frames.length / 2)
    if (item.clip.frameUri) {
      const matched = frames.findIndex((f) => f.document.frameUri === item.clip.frameUri)
      if (matched >= 0) cover = matched
    }
    const clipId = item.clip.clipId || item.docKey
    const cameraView = item.clip.cameraView || ''
    return {
      key: `${clipId}::${cameraView}`,
      clipId,
      cameraView,
      frames,
      best: frames[cover] ?? scoreItem,
      clipBehavior: {
        captionZh: item.clip.captionZh,
        tags: item.clip.tags,
        scene: item.clip.scene,
        scoreItem,
        coverIndex: cover,
      },
    }
  })
}

export function groupResultsByClip(items: FusedResultItem[], sortKey: FrameSortKey = 'fusion'): ClipGroup[] {
  const groups = new Map<string, FusedResultItem[]>()
  for (const item of items) {
    const clipId = item.document.clipId || item.docKey
    const cameraView = item.document.cameraView || ''
    const key = item.document.clipId ? `${clipId}::${cameraView}` : item.docKey
    const list = groups.get(key) ?? []
    list.push(item)
    groups.set(key, list)
  }

  return [...groups.entries()]
    .map(([key, frames]) => {
      const ordered = [...frames].sort(compareFrameTime)
      const best = ordered.reduce((top, item) => (compareByFrameSort(item, top, sortKey) < 0 ? item : top))
      return {
        key,
        clipId: best.document.clipId || best.docKey,
        cameraView: best.document.cameraView || '',
        frames: ordered,
        best,
      }
    })
    .sort((a, b) => compareByFrameSort(a.best, b.best, sortKey))
}

function compareFrameTime(a: FusedResultItem, b: FusedResultItem) {
  const time = (a.document.frameTs || '').localeCompare(b.document.frameTs || '')
  if (time !== 0) return time
  return (a.document.frameOffsetMs ?? 0) - (b.document.frameOffsetMs ?? 0)
}

interface Props {
  group: ClipGroup
  order: number
  indexCode: string
  storageCode?: string | null
  sortKey?: FrameSortKey
  onOpen: (frameIndex: number) => void
}

export function ClipResultCard({ group, order, indexCode, storageCode, sortKey, onOpen }: Props) {
  const behavior = group.clipBehavior
  const poster = behavior
    ? behavior.coverIndex
    : Math.max(0, group.frames.findIndex((item) => item.docKey === group.best.docKey))
  const [cursor, setCursor] = useState(poster)
  const [playing, setPlaying] = useState(false)
  const [failed, setFailed] = useState<Record<number, boolean>>({})
  const frame = group.frames[cursor] ?? group.best
  const thumbUrl = buildFrameMediaUrl({
    uri: frame.document.frameUri,
    storageCode,
    indexCode,
    width: 480,
  })

  useEffect(() => {
    setCursor(poster)
    setPlaying(false)
  }, [group.key, poster])

  useEffect(() => {
    if (!playing) return
    const urls = group.frames
      .map((item) => buildFrameMediaUrl({
        uri: item.document.frameUri,
        storageCode,
        indexCode,
        width: 480,
      }))
      .filter(Boolean)
    // 播放时预热 blob 缓存（并发限流在 frameImage 内部），失败静默——正式渲染帧自带 onError 兜底
    urls.forEach((url) => {
      loadFrameImage(url).catch(() => {})
    })
  }, [playing, group, indexCode, storageCode])

  useEffect(() => {
    if (!playing || group.frames.length < 2) return
    const timer = window.setInterval(() => {
      setCursor((current) => (current + 1) % group.frames.length)
    }, 800)
    return () => window.clearInterval(timer)
  }, [playing, group.frames.length])

  const step = (delta: number) => {
    setPlaying(false)
    setCursor((current) => {
      const next = current + delta
      if (next < 0 || next >= group.frames.length) return current
      return next
    })
  }

  return (
    <article
      className="frame-card clip-card"
      onMouseEnter={() => {
        if (group.frames.length > 1) {
          setCursor(0)
          setPlaying(true)
        }
      }}
      onMouseLeave={() => {
        setPlaying(false)
        setCursor(poster)
      }}
    >
      <div
        className={`frame-thumb-wrap${group.frames.length > 1 ? ' has-stack' : ''}`}
        onClick={() => onOpen(cursor)}
      >
        {group.frames.length > 1 && (
          <div className="clip-stack" aria-hidden>
            <span className="clip-stack-layer layer-2" />
            <span className="clip-stack-layer layer-1" />
          </div>
        )}
        <div className="clip-stack-front">
          {thumbUrl && !failed[cursor] ? (
            <FrameImage
              key={thumbUrl}
              src={thumbUrl}
              alt={group.clipId}
              className="frame-thumb-img"
              onError={() => setFailed((current) => ({ ...current, [cursor]: true }))}
            />
          ) : (
            <div className="frame-thumb-fallback">
              <PictureOutlined />
              <span>无帧图</span>
            </div>
          )}
        </div>
        <span className="frame-rank-badge" title="按当前排序从高到低排列后的第几段">
          第{order}段
        </span>
        <span className="frame-score-badge">{group.frames.length} 帧</span>
        {group.frames.length > 1 && (
          <>
            <button
              type="button"
              className="clip-step clip-step-prev"
              aria-label="上一帧"
              onClick={(event) => {
                event.stopPropagation()
                step(-1)
              }}
            >
              <LeftOutlined />
            </button>
            <button
              type="button"
              className="clip-step clip-step-next"
              aria-label="下一帧"
              onClick={(event) => {
                event.stopPropagation()
                step(1)
              }}
            >
              <RightOutlined />
            </button>
          </>
        )}
        {group.frames.length > 1 && (
          <button
            type="button"
            className="clip-play-button"
            aria-label={playing ? '暂停缩略图播放' : '播放缩略图'}
            onClick={(event) => {
              event.stopPropagation()
              setPlaying((value) => !value)
            }}
          >
            {playing ? <PauseOutlined /> : <CaretRightOutlined />}
          </button>
        )}
      </div>

      {group.frames.length > 1 && (
        <div className="clip-filmstrip" aria-label="片段帧序列">
          {group.frames.map((item, index) => (
            <button
              key={item.docKey}
              type="button"
              className={index === cursor ? 'is-active' : ''}
              aria-label={behavior ? `第 ${index + 1} 帧` : `第 ${index + 1} 帧，KNN 融合 ${item.finalScore.toFixed(4)}`}
              onClick={(event) => {
                event.stopPropagation()
                setPlaying(false)
                setCursor(index)
              }}
            />
          ))}
        </div>
      )}

      <div className="frame-card-body" onClick={() => onOpen(cursor)}>
        <div className="frame-meta-row">
          <OverflowPopover text={group.clipId} className="clip-id" onPeek={() => setPlaying(false)} />
          <span>{group.cameraView || '-'}</span>
        </div>
        <KnnScoreRow item={behavior ? behavior.scoreItem : frame} showFrameRank={!behavior} sortKey={sortKey} />
        <OverflowPopover
          text={behavior ? behavior.captionZh : frame.document.captionZh}
          className="frame-caption"
          title={behavior ? '整段驾驶行为' : '完整描述'}
          onPeek={() => setPlaying(false)}
          empty={<span className="muted">（无中文描述）</span>}
        />
        <div className="frame-meta-row">
          <span>
            {[frame.document.city, frame.document.vehicleId, frame.document.frameTs?.slice(0, 19)]
              .filter(Boolean)
              .join(' · ') || ' '}
          </span>
          <span>{cursor + 1}/{group.frames.length}</span>
        </div>
      </div>
    </article>
  )
}
