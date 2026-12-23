import type { FusedResultItem } from '../types'
import type { FrameSortKey } from './frameSort'

export function cosineSimilarity(item: FusedResultItem): number | null {
  const scores = [item.channelScores?.IMAGE_VEC?.rawScore, item.channelScores?.TEXT_VEC?.rawScore].filter(
    (value): value is number => typeof value === 'number' && Number.isFinite(value),
  )
  if (!scores.length) return null
  return Math.max(...scores)
}

export function passesCosine(item: FusedResultItem, minCosine?: number) {
  if (minCosine == null || minCosine <= 0) return true
  const score = cosineSimilarity(item)
  return score != null && score + 1e-6 >= minCosine
}

export function KnnScoreRow({
  item,
  showFrameRank = false,
  sortKey,
}: {
  item: FusedResultItem
  showFrameRank?: boolean
  sortKey?: FrameSortKey
}) {
  const image = item.channelScores?.IMAGE_VEC
  const text = item.channelScores?.TEXT_VEC
  const bm25 = item.channelScores?.FULLTEXT_BM25

  return (
    <div className="knn-score-row">
      {image && (
        <span className={scoreClass('image', 'image', sortKey)} title={scoreTitle('图向量余弦相似度，向量已归一化，内积即余弦', 'image', sortKey)}>
          KNN 图 {formatKnn(image.rawScore)}
        </span>
      )}
      {text && (
        <span className={scoreClass('text', 'text', sortKey)} title={scoreTitle('文本向量余弦相似度', 'text', sortKey)}>
          KNN 文 {formatKnn(text.rawScore)}
        </span>
      )}
      {bm25 && (
        <span className={scoreClass('bm25', 'bm25', sortKey)} title={scoreTitle('中文分词 BM25，尺度和余弦相似度不同', 'bm25', sortKey)}>
          BM25 {bm25.rawScore.toFixed(2)}
        </span>
      )}
      <span className={scoreClass('fused', 'fusion', sortKey)} title={scoreTitle('多路融合后的分数', 'fusion', sortKey)}>
        融合 {item.finalScore.toFixed(4)}
      </span>
      {item.rerankScore != null && (
        <span className={scoreClass('rerank', 'rerank', sortKey)} title={scoreTitle('精排模型分', 'rerank', sortKey)}>
          精排 {item.rerankScore.toFixed(4)}
        </span>
      )}
      {showFrameRank && (
        <span className="knn-score knn-score-rank" title="当前画面在全部命中帧中的名次，只属于这一帧">
          帧排名 {item.finalRank}
        </span>
      )}
    </div>
  )
}

function scoreClass(kind: string, key: FrameSortKey, sortKey?: FrameSortKey) {
  return `knn-score knn-score-${kind}${sortKey === key ? ' is-sort-key' : ''}`
}

function scoreTitle(base: string, key: FrameSortKey, sortKey?: FrameSortKey) {
  return sortKey === key ? `${base}。当前结果按这个分数排序` : base
}

function formatKnn(value: number) {
  return Number.isFinite(value) ? value.toFixed(4) : '-'
}
