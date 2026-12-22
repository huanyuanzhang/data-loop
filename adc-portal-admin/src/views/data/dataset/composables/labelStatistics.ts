/**
 * 标签分布统计：纯函数计算
 *
 * 将 design/dataset_chart.html 第 3623-3937 行的概览分布统计算法移植为无状态纯函数：
 * - 确定性 mock 分布（seedRand + keyDist）
 * - 下钻子集（subset）、分布（keyDistribution）、条件卡口径（facetDistribution）
 * - 汇总统计（statistics）
 *
 * 全部函数无副作用、无内部缓存；缓存/响应式交给 Vue 的 computed 处理。
 * 关键点：分布由 `no|key.k` 作为种子确定性生成，因此重复调用结果一致。
 */
import {
  LABEL_TAXONOMY,
  allEntries,
  entryByKey,
  keyLabels,
  type DistKey
} from './labelTaxonomy'

/** 分布上下文：数据集编号 + Clip 总数（对应设计稿 d.no / d.items） */
export interface DistContext {
  no: string
  items: number
}

/** 单个取值行 */
export interface DistRow {
  label: string
  count: number
}

/** 标签键分布结果 */
export interface KeyDist {
  /** 有值（命中） Clip 数 */
  tagged: number
  rows: DistRow[]
}

/** 下钻/筛选条件（对应设计稿 focus 数组） */
export type FocusCond =
  | { kind: 'enum'; k: string; keyLabel: string; value: string }
  | { kind: 'bucket'; k: string; keyLabel: string; bucket: string }
  | { kind: 'op'; k: string; keyLabel: string; op: string; v: number }

/** 条件卡口径分布结果 */
export interface FacetDist extends KeyDist {
  /** 仅受「其它条件」约束的人口数 */
  pop: number
  /** 按键级口径（any）覆盖数 */
  any: number
}

/** 查询过滤状态（对应设计稿 ovState.key / keyQ / valQ） */
export interface QueryFilter {
  key: string
  keyQ: string
  valQ: string
}

/** 分组汇总统计 */
export interface GroupStat {
  cat: string
  g: string
  hits: number
  gaps: number
  keys: number
  match: number
  cover: number
  segs: number[]
}

/** 全量统计结果 */
export interface Stats {
  groups: GroupStat[]
  total: number
  sub: { n: number; sig: boolean }
  items: number
  allKeys: number
  allMatch: number
  allGaps: number
  allCover: number
}

// ─── 确定性 PRNG（OV_SEED_RAND：FNV-1a + mulberry32） ─────────────
function seedRand(seedStr: string): () => number {
  let h = 2166136261
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  let s = h >>> 0
  return () => {
    s |= 0
    s = (s + 0x6d2b79f5) | 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** 标签键的基础分布（OV_BASE / OV_KEY_DIST）：确定性、仅依赖 no + key.k */
export function baseDist(ctx: DistContext, key: DistKey): KeyDist {
  const rnd = seedRand(`${ctx.no}|${key.k}`)
  const total = ctx.items || 1000
  const labels = keyLabels(key)
  const cov =
    key.type === 'num'
      ? 0.5 + rnd() * 0.45
      : key.sparse
        ? 0.05 + rnd() * 0.12
        : 0.35 + rnd() * 0.55
  const tagged = Math.round(total * cov)
  const w = labels.map((_, i) => {
    if (key.type === 'enum' && rnd() < 0.12) return 0
    let base = 0.2 + rnd()
    if (key.type === 'num') base += i === Math.floor(labels.length / 2) ? 0.8 : 0
    return base
  })
  let wSum = w.reduce((a, b) => a + b, 0)
  if (wSum <= 0) {
    w[0] = 1
    wSum = 1
  }
  const rows: DistRow[] = []
  let acc = 0
  labels.forEach((l, i) => {
    let c = i === labels.length - 1 ? tagged - acc : Math.round((tagged * w[i]) / wSum)
    if (c < 0) c = 0
    acc += c
    rows.push({ label: l, count: c })
  })
  return { tagged, rows }
}

/** 解析分桶标签对应的数值区间（OV_BUCKET_RANGE） */
export function bucketRange(label: string): [number, number] | null {
  let m = /^(-?\d+(?:\.\d+)?)\s*[-~]\s*(-?\d+(?:\.\d+)?)$/.exec(label)
  if (m) return [parseFloat(m[1]), parseFloat(m[2])]
  m = /^(-?\d+(?:\.\d+)?)\s*\+$/.exec(label)
  if (m) return [parseFloat(m[1]), Infinity]
  return null
}

/** 数值条件下单个分桶的命中比例（OV_NUM_FRAC） */
export function numFrac(range: [number, number] | null, op: string, v: number): number {
  if (!range) return 0
  let lo = range[0]
  let hi = range[1]
  if (!isFinite(hi)) hi = lo <= 0 ? 100 : lo * 2
  if (hi <= lo) hi = lo + 1
  if (op === '=') return v >= lo && v < hi ? 1 : 0
  if (op === '>' || op === '≥') return Math.max(0, Math.min(1, (hi - Math.max(lo, v)) / (hi - lo)))
  return Math.max(0, Math.min(1, (Math.min(hi, v) - lo) / (hi - lo)))
}

/** 某标签键的焦点条件列表（OV_FOCUS_OF） */
export function focusOfKey(focus: FocusCond[], k: string): FocusCond[] {
  return focus.filter((f) => f.k === k)
}

/** 标签值/分桶是否已被选中（OV_IS_PICKED，供下拉 ✓ 标记） */
export function isValuePicked(focus: FocusCond[], kk: string, v: string): boolean {
  return focus.some(
    (f) =>
      f.k === kk &&
      ((f.kind === 'enum' && f.value === v) || (f.kind === 'bucket' && f.bucket === v))
  )
}

/** 某条件下命中的 Clip 数（OV_FOCUS_HITS） */
export function focusHits(base: KeyDist, f: FocusCond): number {
  let sum = 0
  for (const r of base.rows) {
    if (f.kind === 'enum') {
      if (r.label === f.value) sum += r.count
    } else if (f.kind === 'bucket') {
      if (r.label === f.bucket) sum += r.count
    } else {
      sum += r.count * numFrac(bucketRange(r.label), f.op, f.v)
    }
  }
  return sum
}

/** 单个标签键条件的命中比例（OV_KEY_RATIO） */
export function keyRatio(ctx: DistContext, k: string, focus: FocusCond[]): number {
  const entry = entryByKey(k)
  if (!entry) return 1
  const fs = focusOfKey(focus, k)
  if (!fs.length) return 1
  const base = baseDist(ctx, entry.key)
  const items = ctx.items || 1000
  if (fs[0].kind === 'enum') {
    let r = 1
    for (const f of fs) r *= Math.min(0.98, focusHits(base, f) / items)
    return r
  }
  let hits = 0
  for (const f of fs) hits += focusHits(base, f)
  return Math.min(0.98, hits / items)
}

/** 下钻条件命中的 Clip 子集（OV_SUB） */
export function subset(ctx: DistContext, focus: FocusCond[]): { n: number; sig: boolean } {
  const items = ctx.items || 1000
  if (!focus.length) return { n: items, sig: false }
  let p = 1
  const seen = new Set<string>()
  for (const f of focus) {
    if (seen.has(f.k)) continue
    seen.add(f.k)
    p *= keyRatio(ctx, f.k, focus)
  }
  const n = Math.round(items * p)
  return { n: Math.max(0, Math.min(n, items)), sig: true }
}

/** 当前子集下的标签键分布（OV_DIST，未下钻时即全量分布） */
export function keyDistribution(ctx: DistContext, key: DistKey, focus: FocusCond[]): KeyDist {
  const base = baseDist(ctx, key)
  const items = ctx.items || 1000
  const sub = subset(ctx, focus)
  if (!sub.sig) return base

  const focs = focusOfKey(focus, key.k)
  let rows: DistRow[] = []
  let tagged = 0
  let acc = 0

  if (focs.length && focs[0].kind === 'enum') {
    base.rows.forEach((r) => {
      const on = focs.some((f) => f.kind === 'enum' && f.value === r.label)
      const c = on ? sub.n : Math.min(sub.n, Math.round((sub.n * r.count) / items))
      acc += c
      rows.push({ label: r.label, count: c })
    })
    tagged = acc
  } else if (focs.length) {
    const picked: { label: string; w: number }[] = []
    base.rows.forEach((r) => {
      let w = 0
      for (const f of focs) {
        if (f.kind === 'enum') {
          if (r.label === f.value) w += r.count
        } else if (f.kind === 'bucket') {
          if (r.label === f.bucket) w += r.count
        } else {
          w += r.count * numFrac(bucketRange(r.label), f.op, f.v)
        }
      }
      if (w > 0) picked.push({ label: r.label, w })
    })
    const psum = picked.reduce((a, r) => a + r.w, 0) || 1
    picked.forEach((r, i) => {
      let c = i === picked.length - 1 ? sub.n - acc : Math.round((sub.n * r.w) / psum)
      c = Math.max(0, Math.min(c, sub.n - acc))
      acc += c
      rows.push({ label: r.label, count: c })
    })
    tagged = acc
  } else {
    const scale = sub.n / items
    base.rows.forEach((r) => {
      const c = Math.round(r.count * scale)
      acc += c
      rows.push({ label: r.label, count: c })
    })
    tagged = acc
  }

  return { tagged, rows }
}

/** 条件卡口径分布：分布只受「其它条件」约束（OV_FACET_DIST） */
export function facetDistribution(ctx: DistContext, key: DistKey, focus: FocusCond[]): FacetDist {
  const base = baseDist(ctx, key)
  const items = ctx.items || 1000
  const focs = focusOfKey(focus, key.k)
  let p = 1
  const seen = new Set<string>()
  for (const f of focus) {
    if (f.k === key.k || seen.has(f.k)) continue
    seen.add(f.k)
    p *= keyRatio(ctx, f.k, focus)
  }
  const pop = Math.max(1, Math.min(items, Math.round(items * p)))
  const sub = subset(ctx, focus)

  let rows: DistRow[]
  let tagged: number
  let any: number

  if (key.type === 'enum') {
    rows = base.rows.map((r) => {
      const on = focs.some((f) => f.kind === 'enum' && f.value === r.label)
      return {
        label: r.label,
        count: on ? sub.n : Math.min(sub.n, Math.round((sub.n * r.count) / items))
      }
    })
    tagged = sub.n
    const bsum = base.rows.reduce((a, r) => a + r.count, 0)
    any = Math.max(0, Math.min(pop, Math.round((bsum * pop) / items)))
  } else {
    const selW = (r: DistRow) => {
      let w = 0
      for (const f of focs) {
        if (f.kind === 'bucket') {
          if (r.label === f.bucket) w += r.count
        } else if (f.kind === 'op') {
          const fr = numFrac(bucketRange(r.label), f.op, f.v)
          if (fr > 0) w += r.count * fr
        }
      }
      return w
    }
    type TmpRow = { label: string; b: number; w: number; count: number }
    const tmp: TmpRow[] = base.rows.map((r) => ({ label: r.label, b: r.count, w: selW(r), count: 0 }))
    const selList = tmp.filter((r) => r.w > 0)
    const wsum = selList.reduce((a, r) => a + r.w, 0) || 1
    let accSel = 0
    const lastSel = selList[selList.length - 1]
    for (const r of tmp) {
      if (!r.w) {
        r.count = Math.round(r.b * p)
        continue
      }
      let c = r === lastSel ? sub.n - accSel : Math.round((sub.n * r.w) / wsum)
      c = Math.max(0, Math.min(c, sub.n - accSel))
      accSel += c
      r.count = c
    }
    tagged = tmp.reduce((a, r) => a + r.count, 0)
    any = tagged
    rows = tmp.map((r) => ({ label: r.label, count: r.count }))
  }

  return { tagged, pop, any, rows }
}

/** 卡片显示口径：当前键有下钻条件时走 faceted，否则走子集分布（OV_CARD_DIST） */
export function cardDistribution(
  ctx: DistContext,
  key: DistKey,
  focus: FocusCond[]
): KeyDist | FacetDist {
  return focusOfKey(focus, key.k).length
    ? facetDistribution(ctx, key, focus)
    : keyDistribution(ctx, key, focus)
}

/** 命中行数合计（OV_ROW_HITS） */
export function rowHits(dist: KeyDist): number {
  return dist.rows.reduce((a, r) => a + r.count, 0)
}

/** 缺失（count=0）行数（OV_ROW_GAPS） */
export function rowGaps(dist: KeyDist): number {
  return dist.rows.filter((r) => r.count === 0).length
}

/** 标签键是否命中查询条件（OV_KEY_MATCH） */
export function keyMatch(key: DistKey, filter: QueryFilter): boolean {
  if (filter.key) return key.k === filter.key
  const kq = (filter.keyQ || '').trim().toLowerCase()
  const vq = (filter.valQ || '').trim().toLowerCase()
  if (kq && !key.label.toLowerCase().includes(kq) && !key.k.toLowerCase().includes(kq)) return false
  if (vq && !keyLabels(key).some((v) => String(v).toLowerCase().includes(vq))) return false
  return true
}

/** 是否处于查询/筛选状态（OV_FILTERING） */
export function isFiltering(filter: QueryFilter): boolean {
  return !!(filter.key || (filter.keyQ || '').trim() || (filter.valQ || '').trim())
}

/** 全量汇总统计（OV_STATS） */
export function statistics(ctx: DistContext, focus: FocusCond[], filter: QueryFilter): Stats {
  const sub = subset(ctx, focus)
  const items = ctx.items || 1000
  let allNocov = 1
  let allKeys = 0
  let allMatch = 0
  let allGaps = 0
  let total = 0
  const groups: GroupStat[] = []

  for (const c of LABEL_TAXONOMY) {
    for (const g of c.groups) {
      let nocov = 1
      let hits = 0
      let gaps = 0
      let match = 0
      const segs: number[] = []
      g.keys.forEach((k) => {
        const dd = keyDistribution(ctx, k, focus)
        const covF = Math.min(1, dd.tagged / Math.max(1, sub.n))
        nocov *= 1 - covF
        allNocov *= 1 - covF
        const kh = rowHits(dd)
        hits += kh
        gaps += rowGaps(dd)
        segs.push(kh)
        allKeys++
        if (keyMatch(k, filter)) {
          match++
          allMatch++
        }
      })
      allGaps += gaps
      total += hits
      groups.push({
        cat: c.cat,
        g: g.g,
        hits,
        gaps,
        keys: g.keys.length,
        match,
        cover: Math.round(sub.n * (1 - nocov)),
        segs
      })
    }
  }

  return {
    groups,
    total,
    sub,
    items,
    allKeys,
    allMatch,
    allGaps,
    allCover: Math.round(sub.n * (1 - allNocov))
  }
}

/** 目录结构下拉的选项（OV_BUILD_DIR_SEL）：按目录分组渲染 <optgroup> */
export function dirSelOptions(): { cat: string; groups: string[] }[] {
  return LABEL_TAXONOMY.map((c) => ({ cat: c.cat, groups: c.groups.map((g) => g.g) }))
}

/** 全部标签键条目（供查询/排序使用） */
export const ENTRIES = allEntries()