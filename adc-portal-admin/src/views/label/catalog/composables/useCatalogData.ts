/**
 * 目录管理页两条数据来源（整页 load(scope)）：
 *
 * 1. scope = 'ACTIVE'（启用）：优先 GET /mining/tag-tree/published/progress
 *    一次取回完整目录树 + 标签 + 每个标签值的打标进度（节点自带 children /
 *    tags），由 buildPublishedNode 转成与来源 2 完全一致的 CatalogNode。
 *    进度接口空树或请求失败时回退到 GET /mining/tag-tree/published（无进度，
 *    仅保证页面可看），仍失败再回退到来源 2；只 console.warn 记录原因，不弹
 *    错误提示。published / published/progress 可能不返回 editable，此时按可写
 *    处理，保持 ACTIVE 原有的可编辑行为。
 *
 * 2. scope = 'CURRENT_CHANGE'（草稿）：优先 GET /mining/tag-tree/current-change
 *    一次取回整棵草稿树（响应形状与 published 相同，由 buildPublishedNode
 *    归一化）。空树或请求失败（含未登录 401，接口层独立请求、不触发统一 401
 *    重新登录流程）时 console.warn 并回退到
 *    POST /mining/tag-tree/nodes 逐级递归翻页 + 末级目录
 *    POST /mining/tag-tree/tags/page 全量翻页；该 /nodes 路径同时是来源 1 的
 *    回退路径。草稿树不带打标进度，值 chip 一律按无进度展示（非绿、无 tooltip）。
 *    current-change 额外返回 editable（草稿是否可写）与 versionStatus；editable=
 *    false 时页面隐藏写操作按钮。
 *
 * 两条来源只负责取数与归一化，最终都产出 CatalogNode（category / children /
 * tags）；写操作后的局部刷新（reloadCategoryBranch / reloadTagNode）仍走原
 * 定向接口：ACTIVE 用 published/progress 全量刷新以保留进度，CURRENT_CHANGE
 * 继续用 /nodes + /tags/page 分支刷新，不改变页面交互。
 */
import { ref } from 'vue'
import {
  getCategoryTreeWithVersion,
  getCurrentChangeTagTree,
  getPublishedTagTree,
  getPublishedTagTreeProgress,
  getTagPage
} from '@/api/label/catalog'
import type {
  CatalogCategory,
  CatalogTag,
  PublishedTagTreeResponse,
  TagTreeScope,
  TagValueProgress
} from '@/types/label/catalog'

/** 目录树 / 标签分页接口允许的最大页大小。 */
export const CATALOG_PAGE_SIZE = 200
/** 防御异常 total 导致的无限翻页。 */
const MAX_PAGE_COUNT = 500
/** 同级目录并发保留上限，避免一次打出过多请求。 */
const FETCH_CONCURRENCY = 4
/** 全页网络请求并发上限：目录树和标签共用，避免递归时短时间打出几十个请求。 */
const MAX_CONCURRENT_REQUESTS = 6
let activeRequestCount = 0
const requestWaiters: Array<() => void> = []

const withRequestSlot = async <T>(task: () => Promise<T>): Promise<T> => {
  while (activeRequestCount >= MAX_CONCURRENT_REQUESTS) {
    await new Promise<void>((resolve) => requestWaiters.push(resolve))
  }
  activeRequestCount += 1
  try {
    return await task()
  } finally {
    activeRequestCount -= 1
    requestWaiters.shift()?.()
  }
}

export interface CatalogNumberRange {
  min?: number
  max?: number
}

export interface CatalogTagValueChip {
  key: string
  label: string
  progress?: TagValueProgress
}

export interface CatalogTagRow {
  key: string
  categoryCode: string
  tagCode: string
  tagName: string
  valueType: string
  valueUnit?: string
  status?: number
  values: string[]
  chips: CatalogTagValueChip[]
  /** NUMBER / STRING 的「无固定值」进度，只用于标签名旁的状态标识。 */
  tagLevelProgress?: TagValueProgress
  range?: CatalogNumberRange
  rangeLabel?: string
  valueCount: number
  countText: string
  emptyValueText: string
  searchText: string
  source: CatalogTag
}

export interface CatalogNode {
  category: CatalogCategory
  categoryCode: string
  children: CatalogNode[]
  tags: CatalogTagRow[]
}

export interface CatalogSearchState {
  active: boolean
  categorySelf: Set<string>
  categorySubtree: Set<string>
  tagKeys: Set<string>
}

interface CatalogNodePage {
  editable: boolean | undefined
  versionCode: string
  total: number
  categories: CatalogCategory[]
}

/** 整页取数结果：两条来源（published / nodes）统一成同一形状。 */
interface CatalogLoadResult {
  nodes: CatalogNode[]
  editable: boolean
  versionCode: string
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const toOptionalNumber = (value: unknown): number | undefined => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : undefined
  }
  return undefined
}

/**
 * valueConfig 兼容三种历史形态：
 * 1. ENUM 数组：["a", "b"]
 * 2. NUMBER 对象：{ min, max }
 * 3. 写入侧 JSON.stringify 后的字符串："[\"a\"]" / "{\"min\":0}"
 * 解析失败或空配置统一返回 undefined。
 */
export const normalizeValueConfig = (raw: unknown): string[] | CatalogNumberRange | undefined => {
  let value = raw
  if (typeof value === 'string') {
    const text = value.trim()
    if (!text) return undefined
    try {
      value = JSON.parse(text)
    } catch {
      return undefined
    }
  }
  if (Array.isArray(value)) return value.map((item) => String(item))
  if (!isRecord(value)) return undefined
  const range: CatalogNumberRange = {}
  const min = toOptionalNumber(value.min)
  const max = toOptionalNumber(value.max)
  if (min !== undefined) range.min = min
  if (max !== undefined) range.max = max
  return Object.keys(range).length ? range : undefined
}

const formatRange = (range: CatalogNumberRange, unit?: string): string => {
  const minText = range.min !== undefined ? String(range.min) : '-∞'
  const maxText = range.max !== undefined ? String(range.max) : '+∞'
  return `范围 ${minText} ~ ${maxText}${unit ? ` ${unit}` : ''}`
}

export const toCatalogTagRow = (
  tag: CatalogTag,
  categoryCode: string,
  index: number
): CatalogTagRow => {
  const tagCode = tag.tagCode ?? ''
  const tagName = tag.tagName || tagCode || '未命名标签'
  const config = normalizeValueConfig(tag.valueConfig)
  // 兼容后端只回 valueConfig、不回 valueType 的情况；未知类型按原值展示。
  const valueType = tag.valueType || (Array.isArray(config) ? 'ENUM' : config ? 'NUMBER' : '')
  // 后端 valueType 还可能是 STRING / BOOL；类型声明已枚举，比较时统一转字符串。
  const valueTypeText = String(valueType)
  const values = valueType === 'ENUM' && Array.isArray(config) ? config : []
  const range = valueType === 'NUMBER' && config && !Array.isArray(config) ? config : undefined
  const rangeLabel = range ? formatRange(range, tag.valueUnit) : undefined

  // published/progress 在标签上挂 valueProgress；ENUM 按 tagValue 与 valueConfig
  // 对齐，NUMBER / STRING 只有一条「无固定值」，不生成 chip。
  const progressEntries = Array.isArray(tag.valueProgress)
    ? tag.valueProgress.filter((item) => Boolean(item))
    : []
  const progressByValue = new Map<string, TagValueProgress>()
  for (const item of progressEntries) {
    progressByValue.set(String(item.tagValue), item)
  }
  const chips: CatalogTagValueChip[] =
    valueType === 'ENUM'
      ? values.map((value, valueIndex) => ({
          key: `${value}::${valueIndex}`,
          label: value,
          progress: progressByValue.get(value)
        }))
      : valueType === 'NUMBER' && rangeLabel
        ? [{ key: 'range', label: rangeLabel }]
        : []
  const tagLevelProgress =
    valueTypeText === 'NUMBER' || valueTypeText === 'STRING' || valueTypeText === 'BOOL'
      ? (progressEntries.find((item) => item.tagValue === '无固定值') ??
        (progressEntries.length === 1 ? progressEntries[0] : undefined))
      : undefined

  let valueCount = 0
  let countText = '—'
  let emptyValueText = '—'
  if (valueType === 'ENUM') {
    valueCount = values.length
    countText = `${valueCount} 值`
    emptyValueText = values.length ? '' : '未配置'
  } else if (valueType === 'NUMBER') {
    if (range) {
      valueCount = 1
      countText = '1 值'
      emptyValueText = ''
    } else {
      countText = '未配置'
      emptyValueText = '未配置'
    }
  } else if (valueType === 'STRING') {
    countText = '自由文本'
    emptyValueText = '自由文本，无固定值'
  } else if (valueType === 'BOOL') {
    countText = '固定值 true / false'
    emptyValueText = 'true / false'
  }

  return {
    key: `${categoryCode}::${tagCode || 'tag'}::${index}`,
    categoryCode,
    tagCode,
    tagName,
    valueType: String(valueType),
    valueUnit: tag.valueUnit,
    status: tag.status,
    values,
    chips,
    tagLevelProgress,
    range,
    rangeLabel,
    valueCount,
    countText,
    emptyValueText,
    searchText: [tagName, tagCode, ...values, rangeLabel ?? ''].join(' ').toLowerCase(),
    source: tag
  }
}

export const countNodeTags = (node: CatalogNode): number =>
  node.tags.length + node.children.reduce((total, child) => total + countNodeTags(child), 0)

export const countNodeValues = (node: CatalogNode): number =>
  node.tags.reduce((total, tag) => total + tag.valueCount, 0) +
  node.children.reduce((total, child) => total + countNodeValues(child), 0)

export const createEmptySearchState = (): CatalogSearchState => ({
  active: false,
  categorySelf: new Set<string>(),
  categorySubtree: new Set<string>(),
  tagKeys: new Set<string>()
})

/**
 * 搜索命中：目录名、标签名、tagCode、值文本。
 * categorySelf 记录目录名本身命中；categorySubtree 记录自身或后代命中。
 * 目录名命中时，渲染侧会把整棵子树都视为命中（ancestorMatched）。
 */
export const buildCatalogSearchState = (
  nodes: CatalogNode[],
  keyword: string
): CatalogSearchState => {
  const text = keyword.trim().toLowerCase()
  const state = createEmptySearchState()
  if (!text) return state
  state.active = true

  const visit = (node: CatalogNode): boolean => {
    const selfMatched = node.category.categoryName.toLowerCase().includes(text)
    if (selfMatched) state.categorySelf.add(node.categoryCode)

    let matched = selfMatched
    for (const child of node.children) {
      if (visit(child)) matched = true
    }
    for (const tag of node.tags) {
      if (tag.searchText.includes(text)) {
        state.tagKeys.add(tag.key)
        matched = true
      }
    }
    if (matched) state.categorySubtree.add(node.categoryCode)
    return matched
  }

  nodes.forEach(visit)
  return state
}

export const findCatalogNode = (
  nodes: CatalogNode[],
  categoryCode: string
): CatalogNode | undefined => {
  for (const node of nodes) {
    if (node.categoryCode === categoryCode) return node
    const found = findCatalogNode(node.children, categoryCode)
    if (found) return found
  }
  return undefined
}

export const findCatalogPath = (nodes: CatalogNode[], categoryCode: string): CatalogNode[] => {
  for (const node of nodes) {
    if (node.categoryCode === categoryCode) return [node]
    const childPath = findCatalogPath(node.children, categoryCode)
    if (childPath.length) return [node, ...childPath]
  }
  return []
}

const mapWithConcurrency = async <T, R>(
  items: T[],
  limit: number,
  task: (item: T) => Promise<R>
): Promise<R[]> => {
  const results = new Array<R>(items.length)
  let cursor = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const index = cursor
      cursor += 1
      if (index >= items.length) return
      results[index] = await task(items[index])
    }
  })
  await Promise.all(workers)
  return results
}

/**
 * 按 parentCategoryCode 递归翻页拉取目录节点。
 * 接口 total 大于当前已取数量时继续请求，直到取完或返回空页。
 */
const fetchNodePage = async (
  parentCategoryCode: string,
  scope: TagTreeScope
): Promise<CatalogNodePage> => {
  const first = await withRequestSlot(() =>
    getCategoryTreeWithVersion(parentCategoryCode, scope, undefined, 1, CATALOG_PAGE_SIZE)
  )
  const categories = [...(first.categories ?? [])]
  let total = Number(first.total) || categories.length
  let pageNo = 2
  while (categories.length < total && pageNo <= MAX_PAGE_COUNT) {
    const next = await withRequestSlot(() =>
      getCategoryTreeWithVersion(parentCategoryCode, scope, undefined, pageNo, CATALOG_PAGE_SIZE)
    )
    const page = next.categories ?? []
    if (!page.length) break
    categories.push(...page)
    total = Math.max(total, Number(next.total) || 0)
    pageNo += 1
  }
  return {
    editable: first.editable,
    versionCode: first.tagTreeVersionCode || '',
    total,
    categories
  }
}

/**
 * 拉取单个末级目录下的全部标签。
 * status 固定传 0：按“全部状态”处理（沿用现有 getTagPage 的默认值，前端代码未定义更细的状态枚举），
 * 避免像旧页面那样把目录 status 当成标签 status 传，导致下线标签被漏掉。
 */
const fetchAllTags = async (categoryCode: string, scope: TagTreeScope): Promise<CatalogTag[]> => {
  const tags: CatalogTag[] = []
  let pageNo = 1
  while (pageNo <= MAX_PAGE_COUNT) {
    const result = await withRequestSlot(() =>
      getTagPage({
        pageNo,
        pageSize: CATALOG_PAGE_SIZE,
        scope,
        categoryCode,
        status: 0
      })
    )
    const list = result.list ?? []
    tags.push(...list)
    const total = Number(result.total) || 0
    if (!list.length || tags.length >= total) break
    pageNo += 1
  }
  return tags
}

const buildCatalogNode = async (
  category: CatalogCategory,
  scope: TagTreeScope
): Promise<CatalogNode> => {
  const node: CatalogNode = {
    category,
    categoryCode: category.categoryCode,
    children: [],
    tags: []
  }

  // hasChildren=false 时直接拉标签；true/undefined 时先探子节点，空结果再按末级处理。
  if (category.hasChildren !== false) {
    const childPage = await fetchNodePage(category.categoryCode, scope)
    node.children = await mapWithConcurrency(childPage.categories, FETCH_CONCURRENCY, (child) =>
      buildCatalogNode(child, scope)
    )
  }
  if (!node.children.length) {
    const tags = await fetchAllTags(category.categoryCode, scope)
    node.tags = tags.map((tag, index) => toCatalogTagRow(tag, category.categoryCode, index))
  }
  return node
}

/**
 * published 分支的节点转换入口：把接口返回的嵌套 CatalogCategory
 * （children / tags 已内嵌）转成与 /nodes 路径形状一致的 CatalogNode。
 * - category 只保留目录元信息，children / tags 分别落到 CatalogNode 对应字段；
 * - published 可能缺 hasChildren，按 children 数量推断；
 * - published 可能缺 status，保持 undefined（不默认成下线），UI 已有兜底。
 */
const buildPublishedNode = (category: CatalogCategory): CatalogNode => {
  const childCategories = Array.isArray(category.children) ? category.children : []
  const categoryTags = Array.isArray(category.tags) ? category.tags : []
  // status 在接口类型里是必填，但 published 可能不返回；这里不补默认值，
  // 保持 undefined，页面用 `status === 1` 判断，不会误显示成已下线。
  const categoryMeta: CatalogCategory = {
    ...category,
    hasChildren: category.hasChildren ?? childCategories.length > 0
  }
  delete categoryMeta.children
  delete categoryMeta.tags

  return {
    category: categoryMeta,
    categoryCode: categoryMeta.categoryCode,
    children: childCategories.map((child) => buildPublishedNode(child)),
    tags: categoryTags.map((tag, index) => toCatalogTagRow(tag, categoryMeta.categoryCode, index))
  }
}

/** published 系分支请求入口：一次 GET 取回整棵树，进度接口、旧接口与草稿共用转换。 */
const fetchPublishedCatalog = async (
  fetcher: () => Promise<PublishedTagTreeResponse>
): Promise<CatalogLoadResult> => {
  const published = await fetcher()
  const tree = Array.isArray(published?.tree) ? published.tree : []
  return {
    nodes: tree.map((category) => buildPublishedNode(category)),
    // current-change 会返回 editable；published/progress 可能没有该字段，
    // 此时按可写处理，保持 ACTIVE 原有行为。
    editable: published?.editable ?? true,
    // 草稿（current-change）没有版本号时返回空字符串，保持现状，不做兜底文案。
    versionCode: published?.versionCode ?? ''
  }
}

/** 回退 / 草稿路径：/nodes 逐级递归 + 每个末级目录 /tags/page 全量翻页。 */
const loadFromNodeApi = async (scope: TagTreeScope): Promise<CatalogLoadResult> => {
  const rootPage = await fetchNodePage('', scope)
  const nodes = await mapWithConcurrency(rootPage.categories, FETCH_CONCURRENCY, (category) =>
    buildCatalogNode(category, scope)
  )
  return {
    nodes,
    editable: rootPage.editable !== false,
    versionCode: rootPage.versionCode
  }
}

/**
 * ACTIVE 分支入口：优先 /published/progress 一次拿全量树 + 标签 + 打标进度。
 * 进度接口空树/失败时回退旧 /published（无进度），仍失败再回退 /nodes；
 * 全程只 console.warn 记录原因，不向上抛错打断页面。
 */
const loadActiveCatalog = async (): Promise<CatalogLoadResult> => {
  try {
    const progress = await fetchPublishedCatalog(getPublishedTagTreeProgress)
    if (progress.nodes.length) return progress
    console.warn(
      '[useCatalogData] published/progress 标签树为空（tree 为空数组），回退到 published 旧接口'
    )
  } catch (error) {
    console.warn(
      '[useCatalogData] GET /mining/tag-tree/published/progress 请求失败，回退到 published 旧接口',
      error
    )
  }
  try {
    const published = await fetchPublishedCatalog(() => getPublishedTagTree(true))
    if (published.nodes.length) return published
    console.warn('[useCatalogData] published 标签树为空（tree 为空数组），回退到 /nodes 递归取数')
  } catch (error) {
    console.warn(
      '[useCatalogData] GET /mining/tag-tree/published 请求失败，回退到 /nodes 递归取数',
      error
    )
  }
  return loadFromNodeApi('ACTIVE')
}

/**
 * CURRENT_CHANGE 分支入口：优先 GET /mining/tag-tree/current-change 一次取回整棵草稿树。
 * 草稿树的标签没有 valueProgress，转换后值 chip 自然非绿、无 tooltip。
 * 空树或请求失败（包括未登录 401，接口层已绕开统一 401 刷新 / 重新登录流程）时
 * console.warn 并回退 /nodes 递归 + /tags/page，不向上抛错，避免页面白屏或弹错。
 */
const loadCurrentChangeCatalog = async (): Promise<CatalogLoadResult> => {
  try {
    const currentChange = await fetchPublishedCatalog(getCurrentChangeTagTree)
    if (currentChange.nodes.length) return currentChange
    console.warn(
      '[useCatalogData] current-change 标签树为空（tree 为空数组），回退到 /nodes 递归取数'
    )
  } catch (error) {
    console.warn(
      '[useCatalogData] GET /mining/tag-tree/current-change 请求失败，回退到 /nodes 递归取数',
      error
    )
  }
  return loadFromNodeApi('CURRENT_CHANGE')
}

export const useCatalogData = () => {
  const roots = ref<CatalogNode[]>([])
  const loading = ref(false)
  // 取数完成前按只读处理，避免 editable=false 的响应到达前闪现写按钮。
  const editable = ref(false)
  const versionCode = ref('')
  const loadError = ref('')
  let loadSequence = 0

  /**
   * 整页取数。折叠状态由页面单独保存。
   * ACTIVE 优先 published/progress 全量树（一次请求，含打标进度），空树/失败
   * 回退 published 旧接口，再回退 /nodes；CURRENT_CHANGE 优先 current-change
   * 整树（不含进度），空树/失败回退 /nodes 递归 + 末级 /tags/page；VERSION 仍走
   * /nodes。
   */
  const load = async (scope: TagTreeScope): Promise<void> => {
    const sequence = ++loadSequence
    loading.value = true
    loadError.value = ''
    try {
      const result =
        scope === 'ACTIVE'
          ? await loadActiveCatalog()
          : scope === 'CURRENT_CHANGE'
            ? await loadCurrentChangeCatalog()
            : await loadFromNodeApi(scope)
      if (sequence !== loadSequence) return
      roots.value = result.nodes
      editable.value = result.editable
      versionCode.value = result.versionCode
    } catch (error) {
      if (sequence !== loadSequence) return
      loadError.value = error instanceof Error ? error.message : '目录数据加载失败'
      throw error
    } finally {
      if (sequence === loadSequence) loading.value = false
    }
  }

  /**
   * ACTIVE 写操作后的局部刷新：
   * published/progress 是全量接口，重新请求一次（含进度）后只替换目标节点；
   * 不能再用 /tags/page 或 /nodes 重建，否则会把该目录已有进度清空。
   * 目标节点不存在时（新增/删除导致结构变化）用新树整体兜底。
   */
  const refreshActiveNode = async (categoryCode: string): Promise<void> => {
    const result = await loadActiveCatalog()
    editable.value = result.editable
    versionCode.value = result.versionCode
    if (!categoryCode) {
      roots.value = result.nodes
      return
    }
    const freshNode = findCatalogNode(result.nodes, categoryCode)
    const path = findCatalogPath(roots.value, categoryCode)
    if (!freshNode || !path.length) {
      roots.value = result.nodes
      return
    }
    if (path.length === 1) {
      const index = roots.value.findIndex((node) => node.categoryCode === categoryCode)
      if (index < 0) {
        roots.value = result.nodes
        return
      }
      roots.value.splice(index, 1, freshNode)
      return
    }
    const parentNode = path[path.length - 2]
    const index = parentNode.children.findIndex((node) => node.categoryCode === categoryCode)
    if (index < 0) {
      roots.value = result.nodes
      return
    }
    parentNode.children.splice(index, 1, freshNode)
  }

  /**
   * 只重载 categoryCode 这一支：
   * 先从祖父层拿该节点最新元信息（hasChildren 可能因增删子目录变化），再重建该节点子树。
   * 编辑目录传被编辑节点，新增/删除目录传父节点。
   * ACTIVE 走 published/progress 全量刷新以保留进度；CURRENT_CHANGE 仍走 /nodes
   * 定向刷新，只有无法定位节点时才调用 load(scope) 重载整树（优先 current-change）。
   */
  const reloadCategoryBranch = async (categoryCode: string, scope: TagTreeScope): Promise<void> => {
    if (scope === 'ACTIVE') {
      await refreshActiveNode(categoryCode)
      return
    }
    if (!categoryCode) {
      await load(scope)
      return
    }
    const path = findCatalogPath(roots.value, categoryCode)
    if (!path.length) {
      await load(scope)
      return
    }
    const grandParentCode = path.length > 1 ? path[path.length - 2].categoryCode : ''
    const siblingPage = await fetchNodePage(grandParentCode, scope)
    editable.value = siblingPage.editable !== false
    const freshCategory = siblingPage.categories.find(
      (category) => category.categoryCode === categoryCode
    )
    if (!freshCategory) {
      await load(scope)
      return
    }
    const freshNode = await buildCatalogNode(freshCategory, scope)
    if (path.length === 1) {
      const index = roots.value.findIndex((node) => node.categoryCode === categoryCode)
      if (index < 0) {
        await load(scope)
        return
      }
      roots.value.splice(index, 1, freshNode)
      return
    }
    const grandParentNode = path[path.length - 2]
    const index = grandParentNode.children.findIndex((node) => node.categoryCode === categoryCode)
    if (index < 0) {
      await load(scope)
      return
    }
    grandParentNode.children.splice(index, 1, freshNode)
  }

  /** 标签增删改后只重载该末级目录的标签，不动目录树其他分支。
   *  ACTIVE 用 published/progress 全量刷新以保留进度；CURRENT_CHANGE 继续用
   *  /tags/page 定向刷新，草稿本就不带进度。
   */
  const reloadTagNode = async (categoryCode: string, scope: TagTreeScope): Promise<void> => {
    // ACTIVE 的标签进度来自 published/progress，必须整树刷新后再替换目标目录；
    // /tags/page 不返回 valueProgress，直接用它重建会让同目录进度全部丢失。
    if (scope === 'ACTIVE') {
      await refreshActiveNode(categoryCode)
      return
    }
    const node = findCatalogNode(roots.value, categoryCode)
    if (!node) return
    const tags = await fetchAllTags(categoryCode, scope)
    node.tags = tags.map((tag, index) => toCatalogTagRow(tag, categoryCode, index))
  }

  return {
    roots,
    loading,
    editable,
    versionCode,
    loadError,
    load,
    reloadCategoryBranch,
    reloadTagNode
  }
}
