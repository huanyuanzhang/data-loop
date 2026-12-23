import type { FusedResultItem } from '../types'

export type FrameSortKey = 'image' | 'text' | 'bm25' | 'fusion' | 'rerank' | 'time'

export const FRAME_SORT_OPTIONS: Array<{ value: FrameSortKey; label: string }> = [
  { value: 'image', label: 'KNN 图' },
  { value: 'text', label: 'KNN 文' },
  { value: 'bm25', label: 'BM25' },
  { value: 'fusion', label: '融合分' },
  { value: 'rerank', label: '精排分' },
  { value: 'time', label: '时间' },
]

export function frameSortValue(item: FusedResultItem, key: FrameSortKey): number | string | null {
  switch (key) {
    case 'image':
      return finite(item.channelScores?.IMAGE_VEC?.rawScore)
    case 'text':
      return finite(item.channelScores?.TEXT_VEC?.rawScore)
    case 'bm25':
      return finite(item.channelScores?.FULLTEXT_BM25?.rawScore)
    case 'fusion':
      return finite(item.finalScore)
    case 'rerank':
      return finite(item.rerankScore)
    case 'time':
      return item.document.frameTs?.trim() || null
    default:
      return null
  }
}

/** 结果沿用后端名次。精排优先；只召回一路时用这一路的原始分；多路才是融合分。 */
export function rankSortKey(items: Array<{
  rerankScore?: number | null
  channelScores?: {
    IMAGE_VEC?: { rawScore?: number | null }
    TEXT_VEC?: { rawScore?: number | null }
    FULLTEXT_BM25?: { rawScore?: number | null }
  } | null
}>): FrameSortKey {
  if (items.some((item) => finite(item.rerankScore) != null)) return 'rerank'
  const channels: FrameSortKey[] = []
  if (items.some((item) => finite(item.channelScores?.IMAGE_VEC?.rawScore) != null)) channels.push('image')
  if (items.some((item) => finite(item.channelScores?.TEXT_VEC?.rawScore) != null)) channels.push('text')
  if (items.some((item) => finite(item.channelScores?.FULLTEXT_BM25?.rawScore) != null)) channels.push('bm25')
  if (channels.length === 1) return channels[0]
  return 'fusion'
}

export function frameSortAvailable(items: FusedResultItem[], key: FrameSortKey) {
  if (key === 'fusion' || key === 'time') return true
  return items.some((item) => frameSortValue(item, key) != null)
}

export function defaultFrameSort(input: {
  searchKind: 'TEXT' | 'IMAGE'
  enableImageVec: boolean
  enableTextVec: boolean
  enableFulltext: boolean
  rerankEnabled: boolean
  items: FusedResultItem[]
}): FrameSortKey {
  const present = (key: FrameSortKey) => input.items.length === 0 || frameSortAvailable(input.items, key)
  if (input.searchKind === 'IMAGE') return present('image') ? 'image' : 'fusion'
  if (input.rerankEnabled && present('rerank')) return 'rerank'

  const channels: FrameSortKey[] = []
  if (input.enableImageVec) channels.push('image')
  if (input.enableTextVec) channels.push('text')
  if (input.enableFulltext) channels.push('bm25')
  const scored = channels.filter((key) => input.items.length === 0 || frameSortAvailable(input.items, key))
  if (scored.length === 1) return scored[0]
  if (scored.length > 1) return 'fusion'
  if (frameSortAvailable(input.items, 'image')) return 'image'
  if (frameSortAvailable(input.items, 'text')) return 'text'
  if (frameSortAvailable(input.items, 'bm25')) return 'bm25'
  return 'fusion'
}

export function sortFrames(items: FusedResultItem[], key: FrameSortKey) {
  return [...items].sort((left, right) => compareByFrameSort(left, right, key))
}

export function compareByFrameSort(left: FusedResultItem, right: FusedResultItem, key: FrameSortKey) {
  return compareFrameSort(left, right, key)
}

export function frameSortBadge(item: FusedResultItem, key: FrameSortKey) {
  switch (key) {
    case 'image':
      return { text: `KNN 图 ${formatScore(item.channelScores?.IMAGE_VEC?.rawScore)}`, title: '按图向量余弦相似度排序' }
    case 'text':
      return { text: `KNN 文 ${formatScore(item.channelScores?.TEXT_VEC?.rawScore)}`, title: '按文本向量余弦相似度排序' }
    case 'bm25':
      return {
        text: `BM25 ${formatScore(item.channelScores?.FULLTEXT_BM25?.rawScore, 2)}`,
        title: '按中文分词 BM25 排序',
      }
    case 'fusion':
      return { text: `融合 ${formatScore(item.finalScore)}`, title: '按融合分排序' }
    case 'rerank':
      return { text: `精排 ${formatScore(item.rerankScore)}`, title: '按精排分排序' }
    case 'time':
      return { text: formatTime(item.document.frameTs), title: '按采集时间从早到晚排序' }
    default:
      return { text: `融合 ${formatScore(item.finalScore)}`, title: '按融合分排序' }
  }
}

function compareFrameSort(left: FusedResultItem, right: FusedResultItem, key: FrameSortKey) {
  if (key === 'time') {
    const leftTime = left.document.frameTs || '\uffff'
    const rightTime = right.document.frameTs || '\uffff'
    const byTime = leftTime.localeCompare(rightTime)
    if (byTime !== 0) return byTime
    const byOffset = (left.document.frameOffsetMs ?? 0) - (right.document.frameOffsetMs ?? 0)
    if (byOffset !== 0) return byOffset
    return left.finalRank - right.finalRank
  }

  const leftScore = frameSortValue(left, key)
  const rightScore = frameSortValue(right, key)
  const leftMissing = typeof leftScore !== 'number'
  const rightMissing = typeof rightScore !== 'number'
  if (leftMissing && rightMissing) return left.finalRank - right.finalRank
  if (leftMissing) return 1
  if (rightMissing) return -1
  if (leftScore !== rightScore) return rightScore - leftScore
  return left.finalRank - right.finalRank
}

function finite(value: number | null | undefined) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function formatScore(value: number | null | undefined, digits = 4) {
  return typeof value === 'number' && Number.isFinite(value) ? value.toFixed(digits) : '-'
}

function formatTime(value?: string) {
  const text = value?.trim()
  if (!text) return '无时间'
  return text.length > 11 ? text.slice(11, 19) : text
}
