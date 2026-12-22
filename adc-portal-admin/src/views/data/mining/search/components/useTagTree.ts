import { computed, onBeforeUnmount, ref, shallowRef } from 'vue'
import {
  getMiningPublishedTagTree,
  getMiningPublishedTagTreeProgress
} from '@/api/data/mining/tag'
import type { CatalogCategory, CatalogTag } from '@/types/label/catalog'

/**
 * 标签树面板的数据层。
 *
 * 数据来源与标签筛选弹窗保持同一口径（main 分支接口）：
 * 主接口 GET /mining/tag-tree/published/progress（带每个值的打标进度），
 * 该接口不可用或返回空树时静默回退 GET /mining/tag-tree/published。
 * 本文件不新增 API 模块，也不请求 /mining/tag-tree/nodes 逐级懒加载。
 */

export type TagTreeTagType = 'ENUM' | 'NUMBER' | 'BOOLEAN' | 'STRING' | 'TIMESTAMP'

export interface TagTreeSelection {
  tagPath: string
  field: string
  value: string | number | boolean
}

export interface TagTreeValueNode {
  key: string
  value: string | number
  label: string
  /** 小写的「显示值 + 原始值」，用于本地搜索 */
  searchText: string
  /** 由 selected 带入、但不在已发布 valueConfig 中的值（例如数值型标签的已选值） */
  custom?: boolean
  /** 打标进度：该值下已打标 clip 数；published/progress 接口才有，回退接口没有 */
  taggedClipCnt?: number
  /** 打标进度：该值下有值 clip 数 */
  taggedValuedClipCnt?: number
}

export interface TagTreeTagNode {
  kind: 'tag'
  key: string
  categoryCode: string
  categoryName: string
  categoryPathLabel: string
  tagPath: string
  field: string
  fieldName: string
  tagType: TagTreeTagType
  valueUnit?: string
  values: TagTreeValueNode[]
  valueKeySet: Set<string>
  range?: { min?: number; max?: number }
  /** 该标签下全部值的 taggedClipCnt 之和；没有 progress 时不挂 */
  taggedClipCnt?: number
  /** 该标签下全部值的 taggedValuedClipCnt 之和；没有 progress 时不挂 */
  taggedValuedClipCnt?: number
  /** 小写的标签名 / 编码 / 路径，用于本地搜索 */
  searchText: string
}

export interface TagTreeCategoryNode {
  kind: 'category'
  key: string
  categoryCode: string
  categoryName: string
  children: TagTreeCategoryNode[]
  tags: TagTreeTagNode[]
  /** 小写的目录名 / 编码，用于本地搜索 */
  searchText: string
}

export interface TagTreeCategoryRow {
  kind: 'category'
  key: string
  depth: number
  category: TagTreeCategoryNode
}

export interface TagTreeTagRow {
  kind: 'tag'
  key: string
  depth: number
  tag: TagTreeTagNode
  values: TagTreeValueNode[]
}

export type TagTreeRow = TagTreeCategoryRow | TagTreeTagRow

export interface UseTagTreeOptions {
  /** 右侧当前已选条件；面板只把它当唯一真值，不在内部另存勾选状态 */
  selected: () => TagTreeSelection[]
  /** 防抖后的搜索词变化时通知外层 */
  onSearch?: (keyword: string) => void
  /** 输入防抖时长，默认 200ms */
  debounceMs?: number
  /**
   * 可选的数据加载器；返回与真实已发布标签树接口同形状的响应。
   * 不传时沿用 main 分支的 published/progress → published 取数链，供 dev harness 注入 mock。
   */
  loader?: () => Promise<unknown>
}

/**
 * 大树阈值（目录 + 标签键 + 标签值）。
 *
 * 已发布标签树在业务上通常有几百个目录/标签键，但单个标签值域可能上千。
 * 超过 1500 个节点后，一次展开就会产生数千个 el-checkbox，首屏和展开交互
 * 会出现明显掉帧。这里不换 el-tree-v2：本面板的值节点必须保持独立受控复选，
 * 父级/目录只做聚合展示，用 el-tree 的父级复选框会产生半选态二义性，而且
 * 双列值布局和右侧「已选 N」也无法直接复用树节点渲染。因此改为「分页值列表」：
 * 每个标签一次只渲染 60 个值，点「加载更多」递增，搜索时只渲染命中值。
 * 1500 / 60 与现有 VirtualTagValueSelect、原型方案的量级经验保持一致。
 */
export const TAG_TREE_LARGE_THRESHOLD = 1500
export const TAG_TREE_VALUE_BATCH_SIZE = 60

const DEFAULT_DEBOUNCE_MS = 200

/**
 * 已发布标签树的模块级缓存。
 *
 * 弹窗在「标签树模式 / 条件组模式」之间切换时会给 TagConditionChips 走
 * v-if 卸载重挂，TagTreePanel 的 onMounted 会重新触发取数；标签树短时间
 * 内不会有变化，这里做模块级复用：
 * - 并发调用共享同一个 Promise（首屏两次挂载只发一次请求）；
 * - 成功后按 TTL 缓存，过期后重新拉取；
 * - 失败不写缓存，下次挂载可重试。
 */
const PUBLISHED_TREE_TTL_MS = 5 * 60 * 1000
let publishedTreePromise: Promise<CatalogCategory[]> | null = null
let publishedTreeCache: { tree: CatalogCategory[]; at: number } | null = null

/** 面板取数顺序与 main 分支一致：先带进度的整树，空树或异常时回退旧 published 接口。 */
const fetchPublishedTagTree = async (): Promise<CatalogCategory[]> => {
  let tree: CatalogCategory[] = []
  try {
    const progressResult = await getMiningPublishedTagTreeProgress()
    tree = progressResult?.tree || []
    if (!tree.length) {
      console.warn('[useTagTree] published/progress 标签树为空，回退到 published 旧接口')
    }
  } catch (error) {
    console.warn('[useTagTree] published/progress 请求失败，回退到 published 旧接口', error)
  }
  if (tree.length) return tree
  const fallbackResult = await getMiningPublishedTagTree(true)
  return fallbackResult?.tree || []
}

const loadPublishedTagTreeForTree = async (): Promise<{ tree: CatalogCategory[] }> => {
  if (publishedTreeCache && Date.now() - publishedTreeCache.at < PUBLISHED_TREE_TTL_MS) {
    return { tree: publishedTreeCache.tree }
  }
  if (!publishedTreePromise) {
    publishedTreePromise = fetchPublishedTagTree()
      .then((tree) => {
        if (tree.length) publishedTreeCache = { tree, at: Date.now() }
        return tree
      })
      .finally(() => {
        publishedTreePromise = null
      })
  }
  return { tree: await publishedTreePromise }
}

/** 供测试或强制刷新使用：清空已发布标签树缓存。 */
export const clearPublishedTagTreeCache = () => {
  publishedTreeCache = null
  publishedTreePromise = null
}

interface TagTreeIndex {
  tagByKey: Map<string, TagTreeTagNode>
  tagKeysByPath: Map<string, string>
  tagKeysByField: Map<string, Set<string>>
  parentKeyByKey: Map<string, string>
  expandableKeys: Set<string>
  nodeCount: number
}

const createEmptyIndex = (): TagTreeIndex => ({
  tagByKey: new Map(),
  tagKeysByPath: new Map(),
  tagKeysByField: new Map(),
  parentKeyByKey: new Map(),
  expandableKeys: new Set(),
  nodeCount: 0
})

const normalizeTagType = (value: unknown, valueConfig: unknown): TagTreeTagType => {
  const type = typeof value === 'string' ? value.toUpperCase() : ''
  if (type === 'NUMBER') return 'NUMBER'
  if (type === 'BOOLEAN' || type === 'BOOL') return 'BOOLEAN'
  if (type === 'TIMESTAMP' || type === 'DATETIME' || type === 'DATE') return 'TIMESTAMP'
  if (type === 'STRING' || type === 'TEXT') return 'STRING'
  // 目录接口当前只声明 ENUM | NUMBER；若后端只给了对象型 valueConfig，按数值型兜底。
  if (!type && valueConfig && !Array.isArray(valueConfig) && typeof valueConfig === 'object') {
    return 'NUMBER'
  }
  return 'ENUM'
}

const parseValueConfig = (valueConfig: unknown): unknown => {
  if (typeof valueConfig !== 'string') return valueConfig
  try {
    return JSON.parse(valueConfig)
  } catch {
    return null
  }
}

const getNumberRange = (valueConfig: unknown): { min?: number; max?: number } | undefined => {
  if (!valueConfig || Array.isArray(valueConfig) || typeof valueConfig !== 'object') return undefined
  const { min, max } = valueConfig as { min?: unknown; max?: unknown }
  const range: { min?: number; max?: number } = {}
  if (typeof min === 'number') range.min = min
  if (typeof max === 'number') range.max = max
  return Object.keys(range).length ? range : undefined
}

const formatValueLabel = (tagType: TagTreeTagType, value: string, valueUnit?: string) => {
  if (tagType === 'BOOLEAN') {
    if (value === 'true') return '是'
    if (value === 'false') return '否'
    return value
  }
  return valueUnit ? `${value} ${valueUnit}` : value
}

const formatSelectionLabel = (
  tag: TagTreeTagNode,
  value: string | number | boolean
) => {
  if (tag.tagType === 'BOOLEAN') {
    return value === true || String(value) === 'true' ? '是' : '否'
  }
  const text = String(value)
  return tag.valueUnit ? `${text} ${tag.valueUnit}` : text
}

const normalizeNodeValue = (value: string | number | boolean): string | number => {
  if (typeof value === 'boolean') return value ? 'true' : 'false'
  return value
}

/**
 * 打标进度索引：tagValue → { taggedClipCnt, taggedValuedClipCnt }。
 *
 * 与条件组模式（TagFilterDialog.getTagTaggedClipCnt）口径一致：
 * - 逐值：valueProgress 按 tagValue 匹配；
 * - 标签键汇总：该标签下全部值的 taggedClipCnt 之和；
 * - 回退接口（published）没有 valueProgress，索引为空、不展示数量。
 */
type ValueProgressIndex = Map<string, { taggedClipCnt?: number; taggedValuedClipCnt?: number }>

const buildValueProgressIndex = (progress: unknown): ValueProgressIndex => {
  const index: ValueProgressIndex = new Map()
  if (!Array.isArray(progress)) return index
  progress.forEach((item) => {
    const raw = item as { tagValue?: unknown; taggedClipCnt?: unknown; taggedValuedClipCnt?: unknown }
    if (raw?.tagValue === undefined || raw?.tagValue === null) return
    index.set(String(raw.tagValue), {
      taggedClipCnt: typeof raw.taggedClipCnt === 'number' ? raw.taggedClipCnt : undefined,
      taggedValuedClipCnt:
        typeof raw.taggedValuedClipCnt === 'number' ? raw.taggedValuedClipCnt : undefined
    })
  })
  return index
}

/** 标签键列的数量：该标签下全部值的 taggedClipCnt / taggedValuedClipCnt 之和。 */
const getTagProgressSummary = (progressIndex?: ValueProgressIndex) => {
  if (!progressIndex || !progressIndex.size) return {}
  let taggedClipCnt = 0
  let taggedValuedClipCnt = 0
  progressIndex.forEach((item) => {
    taggedClipCnt += Number(item.taggedClipCnt) || 0
    taggedValuedClipCnt += Number(item.taggedValuedClipCnt) || 0
  })
  return { taggedClipCnt, taggedValuedClipCnt }
}

const buildValueNodes = (
  tagKey: string,
  tagType: TagTreeTagType,
  valueConfig: unknown,
  valueUnit?: string,
  progressIndex?: ValueProgressIndex
): TagTreeValueNode[] => {
  const values: TagTreeValueNode[] = []
  const seen = new Set<string>()
  const append = (raw: unknown) => {
    const text = String(raw)
    if (seen.has(text)) return
    seen.add(text)
    const label = formatValueLabel(tagType, text, valueUnit)
    const numericValue = Number(text)
    const progress = progressIndex?.get(text)
    const node: TagTreeValueNode = {
      key: `${tagKey}::${text}`,
      value: tagType === 'NUMBER' && Number.isFinite(numericValue) ? numericValue : text,
      label,
      searchText: `${label} ${text}`.toLowerCase(),
      custom: false
    }
    if (progress) {
      node.taggedClipCnt = progress.taggedClipCnt
      node.taggedValuedClipCnt = progress.taggedValuedClipCnt
    }
    values.push(node)
  }

  if (Array.isArray(valueConfig)) valueConfig.forEach(append)
  // BOOLEAN 即使没有 valueConfig 也提供「是 / 否」两个值节点。
  if (tagType === 'BOOLEAN' && !values.length) {
    append('true')
    append('false')
  }
  return values
}

const normalizePublishedTree = (categories: CatalogCategory[]) => {
  const tagByKey = new Map<string, TagTreeTagNode>()
  const tagKeysByPath = new Map<string, string>()
  const tagKeysByField = new Map<string, Set<string>>()
  const parentKeyByKey = new Map<string, string>()
  const expandableKeys = new Set<string>()
  let nodeCount = 0
  let fallbackCode = 0

  const buildCategories = (
    nodes: CatalogCategory[],
    parentNames: string[],
    parentKey: string
  ): TagTreeCategoryNode[] =>
    nodes.map((category) => {
      const categoryCode =
        category.categoryCode || `category-${(fallbackCode += 1)}`
      const categoryName = category.categoryName || categoryCode
      const categoryPathLabel = [...parentNames, categoryName].join(' / ')
      const key = `category:${categoryCode}`
      const node: TagTreeCategoryNode = {
        kind: 'category',
        key,
        categoryCode,
        categoryName,
        children: [],
        tags: [],
        searchText: `${categoryName} ${categoryCode}`.toLowerCase()
      }
      parentKeyByKey.set(key, parentKey)
      expandableKeys.add(key)
      nodeCount += 1

      node.children = buildCategories(
        category.children || [],
        [...parentNames, categoryName],
        key
      )
      node.tags = (category.tags || []).flatMap((rawTag: CatalogTag): TagTreeTagNode[] => {
        const tagCode = rawTag.tagCode || ''
        if (!tagCode) return []
        const tagPath = rawTag.tagPath || `${categoryCode}.${tagCode}`
        const tagKey = `tag:${tagPath}`
        const valueConfig = parseValueConfig(rawTag.valueConfig)
        const tagType = normalizeTagType(rawTag.valueType, valueConfig)
        const progressIndex = buildValueProgressIndex(rawTag.valueProgress)
        const values = buildValueNodes(
          tagKey,
          tagType,
          valueConfig,
          rawTag.valueUnit,
          progressIndex
        )
        const tag: TagTreeTagNode = {
          kind: 'tag',
          key: tagKey,
          categoryCode,
          categoryName,
          categoryPathLabel,
          tagPath,
          field: tagCode,
          fieldName: rawTag.tagName || tagCode,
          tagType,
          valueUnit: rawTag.valueUnit || undefined,
          values,
          valueKeySet: new Set(values.map((value) => String(value.value))),
          range: tagType === 'NUMBER' ? getNumberRange(valueConfig) : undefined,
          ...getTagProgressSummary(progressIndex),
          searchText: [
            rawTag.tagName || tagCode,
            tagCode,
            tagPath,
            categoryPathLabel
          ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase()
        }
        tagByKey.set(tagKey, tag)
        tagKeysByPath.set(tagPath, tagKey)
        const fieldKeys = tagKeysByField.get(tagCode)
        if (fieldKeys) fieldKeys.add(tagKey)
        else tagKeysByField.set(tagCode, new Set([tagKey]))
        parentKeyByKey.set(tagKey, key)
        expandableKeys.add(tagKey)
        nodeCount += 1 + values.length
        return [tag]
      })
      return node
    })

  const normalized = buildCategories(categories, [], '')
  return {
    categories: normalized,
    rootKeys: normalized.map((category) => category.key),
    index: {
      tagByKey,
      tagKeysByPath,
      tagKeysByField,
      parentKeyByKey,
      expandableKeys,
      nodeCount
    } satisfies TagTreeIndex
  }
}

export function useTagTree(options: UseTagTreeOptions) {
  const tree = shallowRef<TagTreeCategoryNode[]>([])
  const index = shallowRef<TagTreeIndex>(createEmptyIndex())
  const loading = ref(false)
  const loaded = ref(false)
  const error = ref('')
  const searchInput = ref('')
  const searchKeyword = ref('')
  const expandedKeys = ref<Set<string>>(new Set())

  const debounceMs = options.debounceMs ?? DEFAULT_DEBOUNCE_MS
  let searchTimer: ReturnType<typeof setTimeout> | undefined
  let loadToken = 0

  const totalNodeCount = computed(() => index.value.nodeCount)
  const isLargeTree = computed(() => totalNodeCount.value > TAG_TREE_LARGE_THRESHOLD)

  const resolveSelectedTagKey = (item: TagTreeSelection) => {
    const path = item.tagPath || ''
    if (path) {
      const exact = index.value.tagKeysByPath.get(path)
      if (exact) return exact
    }
    // 历史数据可能只带 field、tagPath 与 field 相同；字段唯一时按 field 兜底，
    // 字段在多个目录重复时宁可不计数，也不把值算到错误的父节点上。
    if (!item.field) return ''
    const fieldKeys = index.value.tagKeysByField.get(item.field)
    if (fieldKeys && fieldKeys.size === 1) return fieldKeys.values().next().value || ''
    return ''
  }

  /** selected 的索引：byTag 用于计数/补充自定义值，leafKeys 用于勾选态 */
  const selectedState = computed(() => {
    const byTag = new Map<string, Map<string, TagTreeSelection>>()
    const leafKeys = new Set<string>()
    options.selected().forEach((item) => {
      if (!item || item.value === null || item.value === undefined) return
      if (!item.tagPath && !item.field) return
      const tagKey = resolveSelectedTagKey(item)
      if (!tagKey) return
      const valueKey = String(item.value)
      let values = byTag.get(tagKey)
      if (!values) {
        values = new Map<string, TagTreeSelection>()
        byTag.set(tagKey, values)
      }
      values.set(valueKey, item)
      leafKeys.add(`${tagKey}\u0000${valueKey}`)
    })
    return { byTag, leafKeys }
  })

  /**
   * 父节点计数只做一次自底向上汇总：目录 = 子目录 + 标签键之和，
   * 标签键 = 该标签下去重后的已选值数量。避免在模板里对每个节点 filter 全量 selected。
   */
  const selectedCountMap = computed(() => {
    const counts = new Map<string, number>()
    const tagCounts = new Map<string, number>()
    selectedState.value.byTag.forEach((values, tagKey) => {
      tagCounts.set(tagKey, values.size)
    })

    const walk = (categories: TagTreeCategoryNode[]): number => {
      let total = 0
      categories.forEach((category) => {
        let categoryTotal = walk(category.children)
        category.tags.forEach((tag) => {
          const count = tagCounts.get(tag.key) || 0
          counts.set(tag.key, count)
          categoryTotal += count
        })
        counts.set(category.key, categoryTotal)
        total += categoryTotal
      })
      return total
    }
    walk(tree.value)
    return counts
  })

  /** selected 里不在 valueConfig 中的值（例如数值型标签）也要以复选项回显 */
  const extraValuesByTag = computed(() => {
    const extrasByTag = new Map<string, TagTreeValueNode[]>()
    selectedState.value.byTag.forEach((selectedValues, tagKey) => {
      const tag = index.value.tagByKey.get(tagKey)
      if (!tag) return
      const extras: TagTreeValueNode[] = []
      selectedValues.forEach((item, valueKey) => {
        if (tag.valueKeySet.has(valueKey)) return
        const label = formatSelectionLabel(tag, item.value)
        extras.push({
          key: `${tagKey}::${valueKey}`,
          value: normalizeNodeValue(item.value),
          label,
          searchText: `${label} ${valueKey}`.toLowerCase(),
          custom: true
        })
      })
      if (extras.length) extrasByTag.set(tagKey, extras)
    })
    return extrasByTag
  })

  const applySearch = (value: string) => {
    const next = value.trim()
    if (searchKeyword.value === next) return
    searchKeyword.value = next
    options.onSearch?.(next)
  }

  /** 输入即更新输入框，过滤和 search 事件走 200ms 防抖；清空则立即生效 */
  const setSearchInput = (value: string) => {
    searchInput.value = value
    if (searchTimer) {
      clearTimeout(searchTimer)
      searchTimer = undefined
    }
    if (!value.trim()) {
      applySearch('')
      return
    }
    searchTimer = setTimeout(() => {
      searchTimer = undefined
      applySearch(value)
    }, debounceMs)
  }

  const filterCategories = (
    categories: TagTreeCategoryNode[],
    keyword: string
  ): TagTreeCategoryNode[] => {
    const result: TagTreeCategoryNode[] = []
    categories.forEach((category) => {
      // 目录名命中时保留整棵子树，便于直接看到该目录下的标签和值。
      if (category.searchText.includes(keyword)) {
        result.push(category)
        return
      }
      const children = filterCategories(category.children, keyword)
      const tags: TagTreeTagNode[] = []
      category.tags.forEach((tag) => {
        if (tag.searchText.includes(keyword)) {
          tags.push(tag)
          return
        }
        const values = tag.values.filter((value) => value.searchText.includes(keyword))
        if (values.length) {
          tags.push(values.length === tag.values.length ? tag : { ...tag, values })
        }
      })
      if (children.length || tags.length) {
        result.push({ ...category, children, tags })
      }
    })
    return result
  }

  const isExpanded = (key: string) =>
    Boolean(searchKeyword.value.trim()) || expandedKeys.value.has(key)

  /**
   * 扁平行模型：目录/标签键按展开态生成行，值节点挂在标签行下。
   * 这样搜索时只需要一次递归过滤，不再通过 el-tree 的 filter 与父级半选态纠缠。
   */
  const rows = computed<TagTreeRow[]>(() => {
    const keyword = searchKeyword.value.trim().toLowerCase()
    const searching = Boolean(keyword)
    const filtered = keyword ? filterCategories(tree.value, keyword) : tree.value
    const result: TagTreeRow[] = []

    const walk = (categories: TagTreeCategoryNode[], depth: number) => {
      categories.forEach((category) => {
        result.push({
          kind: 'category',
          key: category.key,
          depth,
          category
        })
        if (!searching && !expandedKeys.value.has(category.key)) return
        walk(category.children, depth + 1)
        category.tags.forEach((tag) => {
          const extras = searching ? [] : extraValuesByTag.value.get(tag.key) || []
          const values = extras.length ? [...tag.values, ...extras] : tag.values
          result.push({
            kind: 'tag',
            key: tag.key,
            depth: depth + 1,
            tag,
            values
          })
        })
      })
    }
    walk(filtered, 0)
    return result
  })

  const toggleExpanded = (key: string) => {
    const next = new Set(expandedKeys.value)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    expandedKeys.value = next
  }

  const expandAll = () => {
    expandedKeys.value = new Set(index.value.expandableKeys)
  }

  const collapseAll = () => {
    expandedKeys.value = new Set()
  }

  const getCount = (key: string) => selectedCountMap.value.get(key) || 0

  const isValueSelected = (tag: TagTreeTagNode, value: string | number) =>
    selectedState.value.leafKeys.has(`${tag.key}\u0000${String(value)}`)

  const load = async () => {
    const token = ++loadToken
    loading.value = true
    error.value = ''
    try {
      const response: unknown = options.loader
        ? await options.loader()
        : await loadPublishedTagTreeForTree()
      if (token !== loadToken) return
      const treeData = Array.isArray(response)
        ? (response as CatalogCategory[])
        : ((response as { tree?: CatalogCategory[] } | null | undefined)?.tree ?? [])
      const normalized = normalizePublishedTree(treeData)
      tree.value = normalized.categories
      index.value = normalized.index
      loaded.value = true
      // 默认展开一级目录，同时展开已选条件所在路径，保证受控回显可见。
      const nextExpanded = new Set(normalized.rootKeys)
      const selectedTagKeys = new Set<string>()
      options.selected().forEach((item) => {
        const tagKey = resolveSelectedTagKey(item)
        if (tagKey) selectedTagKeys.add(tagKey)
      })
      selectedTagKeys.forEach((tagKey) => {
        nextExpanded.add(tagKey)
        let parentKey = normalized.index.parentKeyByKey.get(tagKey)
        while (parentKey) {
          nextExpanded.add(parentKey)
          parentKey = normalized.index.parentKeyByKey.get(parentKey)
        }
      })
      expandedKeys.value = nextExpanded
    } catch {
      if (token !== loadToken) return
      tree.value = []
      index.value = createEmptyIndex()
      expandedKeys.value = new Set()
      loaded.value = true
      error.value = '标签树加载失败，请稍后重试'
    } finally {
      if (token === loadToken) loading.value = false
    }
  }

  onBeforeUnmount(() => {
    loadToken += 1
    if (searchTimer) {
      clearTimeout(searchTimer)
      searchTimer = undefined
    }
  })

  return {
    tree,
    index,
    loading,
    loaded,
    error,
    searchInput,
    searchKeyword,
    expandedKeys,
    rows,
    totalNodeCount,
    isLargeTree,
    load,
    setSearchInput,
    isExpanded,
    toggleExpanded,
    expandAll,
    collapseAll,
    getCount,
    isValueSelected
  }
}
