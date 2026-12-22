/**
 * 标签分布统计（概览 tab）· 真实接口数据源
 *
 * 数据来源：
 *  - getDatasetTagOverview   → 左栏「目录结构」导航（TOTAL 汇总 + CATEGORY 场景）
 *  - getDatasetTagKeyDetails → 右栏「标签键」分布卡片（一次 l2Code=ALL 拉全量后在本地过滤）
 *
 * 交互（本次实现范围，对齐 design/dataset_chart.html）：
 *  - 查询行：目录结构下拉（导航）+ 标签键联想框（导航）+ 标签值联想框 / 数值控件。
 *    其中「标签值框 / 数值控件」是下钻入口——选值/输入后加入唯一一条下钻条件条，选完清空输入框；
 *    标签键、目录只是导航，不进条件条。
 *  - 下钻条件条：同键合并为一个 chip，不同键之间用「且」分隔，展示命中数 + 占比。
 *  - 命中数（真实接口）：把下钻条件拼成 tagFilter 调 clip 列表查询接口 queryClips 取 total；
 *    占比 = 命中数 / totalClips。ENUM 多值 IN、NUMBER 精确值 EQ/GT/LT/GTE/LTE、
 *    NUMBER 分桶 GTE+LT（左闭右开）、同键分桶并集用多 group + logic=OR、键间 AND。
 */
import { computed, ref, watch } from 'vue'
import * as DatasetApi from '@/api/data/dataset'
import type { DatasetTagKeyVO, DatasetTagOverviewRowVO } from '@/api/data/dataset'
import { queryClips } from '@/api/data/slice'
import type { ClipCondition, ClipConditionGroup, ClipOperator } from '@/api/data/slice'

/** 排序模式（沿用既有文案；本地排序，不向后端传 sort） */
export type SortMode = 'default' | 'hits' | 'gap'

/**
 * 下钻条件（条件条里同键合并前的一条原始条件）
 *  - enum   枚举值勾选
 *  - bucket 数值分桶勾选
 *  - num    数值操作符 + 精确值（一个 NUMBER 键要么分桶多选、要么一条 num 条件，二者互斥）
 */
export type DrillCond =
  | { kind: 'enum'; keyCode: string; keyLabel: string; value: string }
  | { kind: 'bucket'; keyCode: string; keyLabel: string; bucket: string }
  | { kind: 'num'; keyCode: string; keyLabel: string; op: string; value: number }

/** 排序下拉选项 */
export const SORT_OPTIONS: ReadonlyArray<{ value: SortMode; label: string }> = [
  { value: 'default', label: '按目录结构顺序' },
  { value: 'hits', label: '按命中次数降序' },
  { value: 'gap', label: '按覆盖缺口降序' }
]

/** 场景配色（循环分配） */
const SCENARIO_COLORS = [
  '#1677ff',
  '#13c2c2',
  '#722ed1',
  '#fa8c16',
  '#52c41a',
  '#eb2f96',
  '#2f54eb',
  '#a0d911',
  '#fa541c'
]

/** 左栏场景卡视图模型 */
export interface NavGroupVM {
  l1: string
  l1Code: string
  l2: string
  l2Code: string
  /** 三级场景（该行存在三级场景时有值；名称拼接与 l3Code 传参用） */
  l3: string
  l3Code: string
  hits: number
  cover: number
  pct: number
  keys: number
  gaps: number
  segs: number[]
  color: string
  active: boolean
  dim: boolean
  /** 过滤时该场景下命中的标签键数 */
  match: number
}

/** 枚举行视图模型 */
export interface EnumRowVM {
  label: string
  count: number
  pct: number
  widthPct: number
  zero: boolean
  hl: boolean
}

/** 直方图列视图模型 */
export interface HistColVM {
  label: string
  count: number
  heightPx: number
  zero: boolean
}

/** 右栏标签键卡片视图模型 */
export interface CardVM {
  keyCode: string
  label: string
  typeLabel: 'ENUM' | 'NUMBER'
  clipCnt: number
  totalClips: number
  missingCnt: number
  unit?: string
  enumRows?: EnumRowVM[]
  hist?: { cols: HistColVM[] }
}

/** 右栏按场景折叠的分组（与左栏导航同构；存在三级场景时以 l3 细分） */
export interface CardSectionVM {
  l1: string
  l1Code: string
  l2: string
  l2Code: string
  l3: string
  l3Code: string
  color: string
  cards: CardVM[]
}

/** 标签键联想下拉条目 */
export interface KeyDropItem {
  k: string
  label: string
  l1: string
  l2: string
  /** 三级场景名（键带三级时拼接展示用） */
  l3: string
}

/** 标签值联想下拉条目 */
export interface ValDropItem {
  k: string
  v: string
  label: string
  on: boolean
}

/** 下钻条件条的一个 chip（同键合并后的展示文本） */
export interface CondGroupVM {
  keyCode: string
  text: string
}

/** 数值操作符 → 后端 ClipOperator 映射（下钻 num 条件） */
const OP_TO_CLIP: Record<string, ClipOperator> = {
  '=': 'EQ',
  '>': 'GT',
  '<': 'LT',
  '≥': 'GTE',
  '≤': 'LTE'
}

export function useLabelDistribution(
  getDatasetId: () => number | undefined,
  getVersionId: () => number | undefined
) {
  const datasetId = computed(() => getDatasetId())
  const versionId = computed(() => getVersionId())

  const loading = ref(false)
  const overviewRows = ref<DatasetTagOverviewRowVO[]>([])
  const keyRows = ref<DatasetTagKeyVO[]>([])

  // ─── 查询/导航状态 ─────────────────────────────────────────
  const cat = ref('') // 一级场景 code（scenario_l1_code）
  const group = ref('') // 二级场景 code（scenario_l2_code）
  const group3 = ref('') // 三级场景 code（scenario_l3_code，选中带三级的导航行时有值）
  const key = ref('') // 选中的标签键 code（scenario_key_code）
  const keyQ = ref('') // 标签键输入
  const valQ = ref('') // 标签值输入（下钻入口的联想过滤，选完即清空）
  const sort = ref<SortMode>('default')
  // 下钻筛选条件（枚举值 / 数值分桶 / 数值操作符）
  const focus = ref<DrillCond[]>([])
  // 数值控件：操作符 + 精确值（NUMBER 键的下钻入口）
  const op = ref('=')
  const numInput = ref('')

  // ─── 拉取数据 ─────────────────────────────────────────────
  async function fetch() {
    const id = datasetId.value
    if (!id) {
      overviewRows.value = []
      keyRows.value = []
      return
    }
    loading.value = true
    try {
      const [ov, kd] = await Promise.all([
        DatasetApi.getDatasetTagOverview(id),
        DatasetApi.getDatasetTagKeyDetails(id, 'ALL')
      ])
      overviewRows.value = ov?.rows ?? []
      keyRows.value = kd ?? []
    } catch {
      overviewRows.value = []
      keyRows.value = []
    } finally {
      loading.value = false
    }
  }

  watch(datasetId, fetch, { immediate: true })

  // ─── 派生：总览 ───────────────────────────────────────────
  const totalRow = computed(() => overviewRows.value.find((r) => r.stat_level === 'TOTAL'))
  const categoryRows = computed(() => overviewRows.value.filter((r) => r.stat_level === 'CATEGORY'))
  /** 三级场景行（数据质检四层标签树：相机/激光雷达等，挂在父二级行下） */
  const subCategoryRows = computed(() => overviewRows.value.filter((r) => r.stat_level === 'SUBCATEGORY'))
  const totalHits = computed(() => totalRow.value?.occ_cnt ?? 0)
  const totalCover = computed(() => totalRow.value?.clip_cnt ?? 0)
  const totalKeys = computed(() => totalRow.value?.tag_key_cnt ?? 0)
  const totalGaps = computed(() => totalRow.value?.missing_cnt ?? 0)
  const totalPct = computed(() => totalRow.value?.clip_pct ?? 100)
  /** 数据集 Clip 总数（下钻命中占比的分母；fallback 到覆盖 Clip 数） */
  const totalClips = computed(() => totalRow.value?.total_clips ?? totalCover.value)

  /** 某标签键的 unit（数值键展示、条件条后缀） */
  function keyUnitOf(keyCode: string): string {
    return keyRows.value.find((r) => r.scenario_key_code === keyCode)?.value_unit ?? ''
  }

  /** 将下钻条件按后端 tagFilter 协议拼装成 ClipConditionGroup 数组（键间「且」，同键分桶「并集」） */
  function buildTagFilter(conds: DrillCond[]): ClipConditionGroup[] {
    const order: string[] = []
    const byKey = new Map<string, DrillCond[]>()
    for (const c of conds) {
      const arr = byKey.get(c.keyCode) ?? []
      if (!arr.length) order.push(c.keyCode)
      arr.push(c)
      byKey.set(c.keyCode, arr)
    }

    const groups: ClipConditionGroup[] = []
    for (const kk of order) {
      const fs = byKey.get(kk)!
      const keyRow = keyRows.value.find((r) => r.scenario_key_code === kk)
      const l1 = keyRow?.scenario_l1_code ?? ''
      const l2 = keyRow?.scenario_l2_code ?? ''
      const tagPath = `${l1}.${l2}.${kk}`
      const first = fs[0]

      if (first.kind === 'enum') {
        const values = fs.map((f) => (f.kind === 'enum' ? f.value : ''))
        groups.push({
          logic: 'AND',
          conditions: [
            {
              categoryCode: l2,
              tagPath,
              field: kk,
              operator: values.length > 1 ? 'IN' : 'EQ',
              value: values.length > 1 ? values : values[0],
              valueType: 'STRING'
            }
          ],
          children: []
        })
      } else if (first.kind === 'num') {
        groups.push({
          logic: 'AND',
          conditions: [
            {
              categoryCode: l2,
              tagPath,
              field: kk,
              operator: OP_TO_CLIP[first.op] ?? 'EQ',
              value: first.value,
              valueType: 'NUMBER'
            }
          ],
          children: []
        })
      } else {
        // NUMBER 分桶多选：每分桶一个 group；同键分桶间「并集（OR）」，首分桶与前键「且（AND）」
        fs.forEach((f, i) => {
          if (f.kind !== 'bucket') return
          const detail = keyRow?.details?.find((d) => d.scenario_value === f.bucket)
          const min = detail?.scenario_min_value ?? null
          const max = detail?.scenario_max_value ?? null
          const conds: ClipCondition[] = []
          if (min != null) {
            conds.push({ categoryCode: l2, tagPath, field: kk, operator: 'GTE', value: min, valueType: 'NUMBER' })
          }
          if (max != null && isFinite(max)) {
            conds.push({ categoryCode: l2, tagPath, field: kk, operator: 'LT', value: max, valueType: 'NUMBER' })
          }
          groups.push({ logic: i === 0 ? 'AND' : 'OR', conditions: conds, children: [] })
        })
      }
    }
    return groups
  }

  /** 下钻命中 Clip 数（真实接口：clip 列表查询接口按 tagFilter 拼装参数取 total） */
  const focusHits = ref(0)
  let focusHitSeq = 0

  async function refreshFocusHits() {
    const seq = ++focusHitSeq
    const conds = focus.value
    if (!conds.length) {
      focusHits.value = totalClips.value
      return
    }
    const id = datasetId.value
    const vId = versionId.value
    if (!id || !vId) {
      focusHits.value = 0
      return
    }
    try {
      const resp = await queryClips({
        collectTime: {},
        dataset: { datasetId: id, versionId: vId },
        tagFilter: buildTagFilter(conds),
        page: { pageNum: 1, pageSize: 999 }
      })
      if (seq !== focusHitSeq) return
      focusHits.value = resp?.pageInfo?.total ?? resp?.total ?? 0
    } catch {
      if (seq !== focusHitSeq) return
      focusHits.value = 0
    }
  }

  watch([focus, totalClips], refreshFocusHits)

  /** 下钻命中占比（%） */
  const focusPct = computed(() =>
    !focus.value.length ? 100 : totalClips.value ? (focusHits.value / totalClips.value) * 100 : 0
  )

  const filtering = computed(() => !!(key.value || keyQ.value.trim() || valQ.value.trim()))

  const keyQText = computed(() => keyQ.value.trim().toLowerCase())
  const valQText = computed(() => valQ.value.trim().toLowerCase())

  /** 标签键是否命中键名/键值联想（本地过滤，纯函数） */
  function keyMatches(r: DatasetTagKeyVO, kq: string, vq: string): boolean {
    if (
      kq &&
      !r.scenario_key.toLowerCase().includes(kq) &&
      !r.scenario_key_code.toLowerCase().includes(kq)
    ) {
      return false
    }
    if (vq && !(r.details ?? []).some((d) => (d.scenario_value ?? '').toLowerCase().includes(vq))) {
      return false
    }
    return true
  }

  // ─── 左栏场景卡 ───────────────────────────────────────────
  const navGroups = computed<NavGroupVM[]>(() => {
    const kq = keyQText.value
    const vq = valQText.value
    // 三级场景行按 l1+l2 归到父二级行下；存在三级子行的父行由子行代替展示
    // （该分支下父行全部键都带三级，保留父行会与三级行在侧栏/右栏重复成片）
    const childrenByL2 = new Map<string, DatasetTagOverviewRowVO[]>()
    for (const r of subCategoryRows.value) {
      const k = `${r.scenario_l1_code ?? ''}|${r.scenario_l2_code ?? ''}`
      const arr = childrenByL2.get(k) ?? []
      arr.push(r)
      childrenByL2.set(k, arr)
    }
    const toVM = (r: DatasetTagOverviewRowVO, i: number): NavGroupVM => {
      const l2 = r.scenario_l2_code ?? ''
      const l1 = r.scenario_l1_code ?? ''
      const l3Code = r.scenario_l3_code ?? ''
      // 存在三级场景的行按 l3 细分键集；纯二级行只挂无三级的键
      const keysOfScene = l3Code
        ? keyRows.value.filter((k) => k.scenario_l3_code === l3Code)
        : keyRows.value.filter((k) => k.scenario_l2_code === l2 && !k.scenario_l3_code)
      const segs = keysOfScene.map((k) => k.occ_cnt)
      const match = keysOfScene.filter((k) => keyMatches(k, kq, vq)).length
      return {
        l1: r.scenario_l1 ?? '',
        l1Code: l1,
        l2: r.scenario_l2 ?? '',
        l2Code: l2,
        l3: r.scenario_l3 ?? '',
        l3Code,
        hits: r.occ_cnt,
        cover: r.clip_cnt,
        pct: r.clip_pct,
        keys: r.tag_key_cnt,
        gaps: r.missing_cnt,
        segs,
        color: SCENARIO_COLORS[i % SCENARIO_COLORS.length],
        active: group.value === l2 && cat.value === l1 && group3.value === l3Code,
        dim: filtering.value && match === 0,
        match
      }
    }
    const list: NavGroupVM[] = []
    let i = 0
    for (const r of categoryRows.value) {
      const children = childrenByL2.get(`${r.scenario_l1_code ?? ''}|${r.scenario_l2_code ?? ''}`)
      if (children?.length) {
        for (const c of children) list.push(toVM(c, i++))
      } else {
        list.push(toVM(r, i++))
      }
    }
    if (sort.value === 'hits') list.sort((a, b) => b.hits - a.hits)
    else if (sort.value === 'gap') list.sort((a, b) => b.gaps - a.gaps)
    return list
  })

  /** 全库匹配到的标签键数（「全部标签目录」卡 footer 的「匹配 N」） */
  const allMatch = computed(() => {
    const kq = keyQText.value
    const vq = valQText.value
    return keyRows.value.filter((k) => keyMatches(k, kq, vq)).length
  })

  // ─── 标签键联想 ───────────────────────────────────────────
  const keyInputText = computed(() => {
    if (key.value) {
      const r = keyRows.value.find((k) => k.scenario_key_code === key.value)
      return r?.scenario_key ?? key.value
    }
    return keyQ.value
  })

  const keyDropItems = computed<KeyDropItem[]>(() => {
    const q = keyQ.value.trim().toLowerCase()
    return keyRows.value
      .filter(
        (r) =>
          !q ||
          r.scenario_key.toLowerCase().includes(q) ||
          r.scenario_key_code.toLowerCase().includes(q)
      )
      .slice(0, 30)
      .map((r) => ({
        k: r.scenario_key_code,
        label: r.scenario_key,
        l1: r.scenario_l1 ?? '',
        l2: r.scenario_l2 ?? '',
        l3: r.scenario_l3 ?? ''
      }))
  })

  // ─── 右栏卡片 ─────────────────────────────────────────────
  const filteredKeyRows = computed(() => {
    const kq = keyQText.value
    const vq = valQText.value
    const list = keyRows.value.filter((r) => {
      if (key.value && r.scenario_key_code !== key.value) return false
      if (
        kq &&
        !r.scenario_key.toLowerCase().includes(kq) &&
        !r.scenario_key_code.toLowerCase().includes(kq)
      ) {
        return false
      }
      if (vq && !(r.details ?? []).some((d) => (d.scenario_value ?? '').toLowerCase().includes(vq))) {
        return false
      }
      if (!key.value && group.value && r.scenario_l2_code !== group.value) return false
      if (group3.value && r.scenario_l3_code !== group3.value) return false
      return true
    })
    const sorted = [...list]
    if (sort.value === 'hits') sorted.sort((a, b) => b.occ_cnt - a.occ_cnt)
    else if (sort.value === 'gap') {
      sorted.sort((a, b) => (b.missing_cnt ?? 0) - (a.missing_cnt ?? 0))
    }
    return sorted
  })

  function buildCard(r: DatasetTagKeyVO): CardVM {
    const vq = valQText.value
    const totalClips = r.total_clips || 1
    const unit = r.value_unit ?? undefined

    if (r.value_type === 'ENUM') {
      const enumDetails = r.details ?? []
      const enumMax = Math.max(1, ...enumDetails.map((d) => d.clip_cnt))
      const enumRows: EnumRowVM[] = enumDetails.map((d) => ({
        label: d.scenario_value ?? '',
        count: d.clip_cnt,
        pct: d.clip_pct,
        widthPct: (d.clip_cnt / enumMax) * 100,
        zero: d.clip_cnt === 0,
        hl: !!vq && (d.scenario_value ?? '').toLowerCase().includes(vq)
      }))
      return {
        keyCode: r.scenario_key_code,
        label: r.scenario_key,
        typeLabel: 'ENUM',
        clipCnt: r.clip_cnt,
        totalClips,
        missingCnt: r.missing_cnt,
        unit,
        enumRows
      }
    }

    const details = r.details ?? []
    const max = Math.max(1, ...details.map((d) => d.clip_cnt))
    const cols: HistColVM[] = details.map((d) => ({
      label: d.scenario_value ?? '',
      count: d.clip_cnt,
      heightPx: Math.max(2, (d.clip_cnt / max) * 72),
      zero: d.clip_cnt === 0
    }))
    return {
      keyCode: r.scenario_key_code,
      label: r.scenario_key,
      typeLabel: 'NUMBER',
      clipCnt: r.clip_cnt,
      totalClips,
      missingCnt: r.missing_cnt,
      unit,
      hist: { cols }
    }
  }

  /** 导航行与键行的归属匹配：l3 行按 l3 归属，纯 l2 行只挂无三级的键 */
  const keyBelongsToNav = (r: DatasetTagKeyVO, g: NavGroupVM) =>
    g.l3Code
      ? r.scenario_l3_code === g.l3Code
      : r.scenario_l2_code === g.l2Code && !r.scenario_l3_code

  /** 右栏：按场景折叠的分组（顺序与左栏 navGroups 一致，存在三级场景时以 l3 细分） */
  const cardSections = computed<CardSectionVM[]>(() => {
    return navGroups.value
      .filter((g) => filteredKeyRows.value.some((r) => keyBelongsToNav(r, g)))
      .map((g) => ({
        l1: g.l1,
        l1Code: g.l1Code,
        l2: g.l2,
        l2Code: g.l2Code,
        l3: g.l3,
        l3Code: g.l3Code,
        color: g.color,
        cards: filteredKeyRows.value
          .filter((r) => keyBelongsToNav(r, g))
          .map((r) => buildCard(r))
      }))
  })

  // ─── 目录下拉选项 ─────────────────────────────────────────
  const dirValue = computed(() =>
    cat.value && group.value ? `${cat.value}|${group.value}|${group3.value}` : ''
  )
  const dirOptions = computed(() => {
    // 有三级子行的二级在下拉中直接展开为「二级 / 三级」选项（第三层），与侧栏导航同构
    const l3ByL2 = new Map<string, { code: string; name: string }[]>()
    for (const r of subCategoryRows.value) {
      const l2c = r.scenario_l2_code ?? ''
      const arr = l3ByL2.get(l2c) ?? []
      arr.push({ code: r.scenario_l3_code ?? '', name: r.scenario_l3 ?? '' })
      l3ByL2.set(l2c, arr)
    }
    const m = new Map<string, { cat: string; groups: { value: string; name: string }[] }>()
    for (const r of categoryRows.value) {
      const l1c = r.scenario_l1_code ?? ''
      const l1n = r.scenario_l1 ?? l1c
      const l2c = r.scenario_l2_code ?? ''
      const l2n = r.scenario_l2 ?? l2c
      if (!m.has(l1c)) m.set(l1c, { cat: l1n, groups: [] })
      const groups = m.get(l1c)!.groups
      const children = l3ByL2.get(l2c)
      if (children?.length) {
        for (const c of children) {
          groups.push({ value: `${l1c}|${l2c}|${c.code}`, name: `${l2n} / ${c.name}` })
        }
      } else {
        groups.push({ value: `${l1c}|${l2c}`, name: l2n })
      }
    }
    return [...m.entries()].map(([catCode, v]) => ({ catCode, cat: v.cat, groups: v.groups }))
  })

  // ─── 数值控件 ─────────────────────────────────────────────
  const focusedKey = computed(() => keyRows.value.find((k) => k.scenario_key_code === key.value))
  const isNum = computed(() => focusedKey.value?.value_type === 'NUMBER')
  const numUnit = computed(() => focusedKey.value?.value_unit ?? '')

  // ─── 标签值联想（下钻入口） ───────────────────────────────
  const valDropItems = computed<ValDropItem[]>(() => {
    const q = valQ.value.trim().toLowerCase()
    const items: (ValDropItem & { prio: number })[] = []
    for (const r of keyRows.value) {
      const prio = key.value === r.scenario_key_code ? 0 : cat.value === r.scenario_l1_code ? 1 : 2
      for (const d of r.details ?? []) {
        const v = d.scenario_value ?? ''
        if (!v) continue
        if (!q || v.toLowerCase().includes(q)) {
          items.push({
            k: r.scenario_key_code,
            v,
            label: r.scenario_key,
            prio,
            on: isPicked(r.scenario_key_code, v)
          })
        }
      }
    }
    items.sort((a, b) => a.prio - b.prio)
    return items.slice(0, 40)
  })

  /** 当前选中键已勾选值的展示文本（顿号分隔，用于输入框失焦时回显已选值） */
  const pickedValText = computed(() => {
    if (!key.value) return ''
    return focus.value
      .filter((f) => f.keyCode === key.value)
      .map((f) => (f.kind === 'enum' ? f.value : f.kind === 'bucket' ? f.bucket : String(f.value)))
      .join('、')
  })

  /** 下钻条件条：同键合并展示（inherit 设计图 renderOvDist 的合并口径） */
  const condGroups = computed<CondGroupVM[]>(() => {
    const order: string[] = []
    const byKey = new Map<string, DrillCond[]>()
    for (const c of focus.value) {
      const arr = byKey.get(c.keyCode) ?? []
      if (!arr.length) order.push(c.keyCode)
      arr.push(c)
      byKey.set(c.keyCode, arr)
    }
    return order.map((kk) => {
      const fs = byKey.get(kk)!
      const unit = keyUnitOf(kk)
      const keyLabel = fs[0].keyLabel
      const first = fs[0]
      let text: string
      if (first.kind === 'enum') {
        text = `${keyLabel} = ${fs.map((f) => (f.kind === 'enum' ? f.value : '')).join(' 且 ')}`
      } else if (first.kind === 'bucket') {
        text = `${keyLabel} ∈ ${fs.map((f) => (f.kind === 'bucket' ? f.bucket : '')).join('、')}${unit ? ' ' + unit : ''}`
      } else {
        text = `${keyLabel} ${first.op} ${first.value}${unit ? ' ' + unit : ''}`
      }
      return { keyCode: kk, text }
    })
  })

  // ─── 动作 ─────────────────────────────────────────────────
  function pickNav(l1: string, l2: string, l3Code?: string) {
    if (l1 && cat.value === l1 && group.value === l2 && group3.value === (l3Code ?? '')) {
      cat.value = ''
      group.value = ''
      group3.value = ''
    } else {
      cat.value = l1
      group.value = l2
      group3.value = l3Code ?? ''
    }
    key.value = ''
  }

  function dirChange(v: string) {
    const p = v ? v.split('|') : []
    cat.value = p[0] ?? ''
    group.value = p[1] ?? ''
    group3.value = p[2] ?? ''
    key.value = ''
    keyQ.value = ''
  }

  function onKeyInput(t: string) {
    const label = key.value ? (focusedKey.value?.scenario_key ?? '') : ''
    if (key.value && label !== t.trim()) key.value = ''
    keyQ.value = t
  }

  /** 选中标签键（导航），清空键输入并把导航定位到该键所在场景 */
  function selectKey(kk: string) {
    key.value = kk
    keyQ.value = ''
    const r = keyRows.value.find((k) => k.scenario_key_code === kk)
    if (r) {
      cat.value = r.scenario_l1_code ?? ''
      group.value = r.scenario_l2_code ?? ''
      group3.value = r.scenario_l3_code ?? ''
    }
  }

  function pickKeyItem(kk: string) {
    selectKey(kk)
  }

  function onValInput(t: string) {
    valQ.value = t
  }

  function onNumInput(t: string) {
    numInput.value = t
    commitNum()
  }

  function setOp(v: string) {
    op.value = v
    commitNum()
  }

  function sortChange(v: SortMode) {
    sort.value = v
  }

  /** 勾选/取消枚举值或分桶（NUMBER 分桶会替换该键的「操作符 + 数值」条件） */
  function togglePick(kind: 'enum' | 'bucket', keyCode: string, keyLabel: string, value: string) {
    const idx = focus.value.findIndex(
      (c) =>
        c.keyCode === keyCode &&
        ((kind === 'enum' && c.kind === 'enum' && c.value === value) ||
          (kind === 'bucket' && c.kind === 'bucket' && c.bucket === value))
    )
    if (idx >= 0) {
      focus.value = focus.value.filter((_, i) => i !== idx)
      return
    }
    if (kind === 'bucket') {
      focus.value = focus.value.filter((c) => !(c.keyCode === keyCode && c.kind === 'num'))
      focus.value = [...focus.value, { kind: 'bucket', keyCode, keyLabel, bucket: value }]
    } else {
      focus.value = [...focus.value, { kind: 'enum', keyCode, keyLabel, value }]
    }
  }

  /** 某值/分桶是否已被勾选 */
  function isPicked(keyCode: string, value: string): boolean {
    return focus.value.some(
      (f) =>
        f.keyCode === keyCode &&
        ((f.kind === 'enum' && f.value === value) ||
          (f.kind === 'bucket' && f.bucket === value))
    )
  }

  /**
   * 标签值联想下拉选中：成为下钻条件，选完清空输入框。
   * NUMBER 键命中分桶；ENUM 键命中枚举值。
   */
  function pickValItem(kk: string, v: string) {
    if (key.value !== kk) selectKey(kk)
    const r = keyRows.value.find((k) => k.scenario_key_code === kk)
    const kind = r?.value_type === 'NUMBER' ? 'bucket' : 'enum'
    togglePick(kind, kk, r?.scenario_key ?? kk, v)
    valQ.value = ''
  }

  /** 数值控件提交：清空该键分桶/数值条件，输入合法数值则写入一条 num 条件 */
  function commitNum() {
    const kk = key.value
    if (!kk) return
    focus.value = focus.value.filter((c) => c.keyCode !== kk)
    const t = numInput.value.trim()
    if (t !== '' && !isNaN(parseFloat(t))) {
      const r = keyRows.value.find((k) => k.scenario_key_code === kk)
      focus.value = [
        ...focus.value,
        { kind: 'num', keyCode: kk, keyLabel: r?.scenario_key ?? kk, op: op.value, value: parseFloat(t) }
      ]
    }
  }

  /** 移除某个标签键的全部下钻条件 */
  function removeKey(keyCode: string) {
    focus.value = focus.value.filter((c) => c.keyCode !== keyCode)
  }

  /** 清空全部下钻条件 */
  function clearFocus() {
    focus.value = []
  }

  function reset() {
    cat.value = ''
    group.value = ''
    group3.value = ''
    key.value = ''
    keyQ.value = ''
    valQ.value = ''
    sort.value = 'default'
    op.value = '='
    numInput.value = ''
    focus.value = []
  }

  return {
    loading,
    sort,
    sortOptions: SORT_OPTIONS,
    op,
    numInput,
    // 汇总
    totalHits,
    totalCover,
    totalKeys,
    totalGaps,
    allMatch,
    filtering,
    // 下钻
    condGroups,
    focusHits,
    focusPct,
    togglePick,
    isPicked,
    removeKey,
    clearFocus,
    // 查询/导航
    keyInputText,
    valQ,
    pickedValText,
    isNum,
    numUnit,
    dirValue,
    dirOptions,
    totalPct,
    navGroups,
    cardSections,
    keyDropItems,
    valDropItems,
    // actions
    pickNav,
    dirChange,
    onKeyInput,
    pickKeyItem,
    onValInput,
    onNumInput,
    setOp,
    pickValItem,
    sortChange,
    reset
  }
}