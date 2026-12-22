import type { CatalogCategory } from '@/types/label/catalog'
import type { TagCatalog } from './useTagCatalog'

/**
 * 筛选用的「目录 → 标签 → 标签值」单棵树。
 *
 * 目录、标签、标签值都能直接选中：
 * - 标签节点 → tagger/page 的 tagCode
 * - 标签值节点 → tagCode + tagValue
 * - 目录节点 → 目录下全部标签的并集（接口只支持单个 tagCode，由调用方逐个反查后合并）
 */
export type TagFilterNodeType = 'category' | 'tag' | 'value'

export interface TagFilterNode {
  /** 树节点唯一键，同时作为 el-tree-select 的选中值与 URL 参数值 */
  value: string
  label: string
  nodeType: TagFilterNodeType
  categoryCode?: string
  tagCode?: string
  tagValue?: string
  valueType?: string
  /** 目录节点下（含子目录）的标签总数，随树一起算好，避免每次渲染递归统计 */
  tagCount?: number
  children?: TagFilterNode[]
}

const CATEGORY_PREFIX = 'cat:'
const TAG_PREFIX = 'tag:'
const VALUE_PREFIX = 'val:'
// tagCode 是业务码，不含 '|'，所以第一个 '|' 之后整段都是标签值（可以含 '|'）
const VALUE_SEPARATOR = '|'


export interface TagFilterSelection {
  tagCode: string
  tagValue: string
}

/**
 * 标签节点用 `tag:<tagCode>`，标签值节点用 `val:<tagCode>|<tagValue>`。
 * 标签值不再二次编码，URL 里只由路由编码一次，回读时也更可读。
 */
export const encodeTagNodeValue = (tagCode: string, tagValue?: string): string =>
  tagValue === undefined
    ? `${TAG_PREFIX}${tagCode}`
    : `${VALUE_PREFIX}${tagCode}${VALUE_SEPARATOR}${tagValue}`

/** 把树的选中值还原成后端入参；目录节点或非法值一律视为未筛选。 */
export const parseTagNodeValue = (value?: string): TagFilterSelection => {
  if (!value) return { tagCode: '', tagValue: '' }
  if (value.startsWith(TAG_PREFIX)) {
    return { tagCode: value.slice(TAG_PREFIX.length), tagValue: '' }
  }
  if (value.startsWith(VALUE_PREFIX)) {
    const rest = value.slice(VALUE_PREFIX.length)
    const at = rest.indexOf(VALUE_SEPARATOR)
    if (at < 0) return { tagCode: rest, tagValue: '' }
    return { tagCode: rest.slice(0, at), tagValue: rest.slice(at + 1) }
  }
  return { tagCode: '', tagValue: '' }
}

const buildTagNode = (catalog: TagCatalog, categoryTag: NonNullable<CatalogCategory['tags']>[number]): TagFilterNode | undefined => {
  const tagCode = categoryTag.tagCode
  if (!tagCode) return undefined
  const entry = catalog.byCode.get(tagCode)
  const enumValues = entry?.enumValues || []
  const children: TagFilterNode[] = enumValues.map((tagValue) => ({
    value: encodeTagNodeValue(tagCode, tagValue),
    label: tagValue || '（空值）',
    nodeType: 'value',
    tagCode,
    tagValue
  }))
  return {
    value: encodeTagNodeValue(tagCode),
    label: entry?.tagName || categoryTag.tagName || tagCode,
    nodeType: 'tag',
    tagCode,
    valueType: entry?.valueType || categoryTag.valueType || '',
    children: children.length ? children : undefined
  }
}

const countTags = (node: TagFilterNode): number =>
  node.nodeType === 'tag' ? 1 : (node.children || []).reduce((sum, child) => sum + countTags(child), 0)

const walkCategories = (catalog: TagCatalog, nodes: CatalogCategory[]): TagFilterNode[] =>
  nodes.map((category) => {
    // 子目录在前、本目录标签在后，展开后先看到层级再看到标签
    const children = [
      ...walkCategories(catalog, category.children || []),
      ...(category.tags || [])
        .map((tag) => buildTagNode(catalog, tag))
        .filter((node): node is TagFilterNode => Boolean(node))
    ]
    return {
      value: `${CATEGORY_PREFIX}${category.categoryCode}`,
      label: category.categoryName,
      nodeType: 'category' as const,
      categoryCode: category.categoryCode,
      tagCount: children.reduce((sum, child) => sum + countTags(child), 0),
      children: children.length ? children : undefined
    }
  })

/** 用已发布的目录树构造筛选树；目录层级按发布树原样保留，不写死两级。 */
export const buildTagFilterTree = (catalog?: TagCatalog): TagFilterNode[] =>
  catalog ? walkCategories(catalog, catalog.tree || []) : []

/** 默认展开全部目录节点，打开下拉即可看到标签；标签值保持折叠，展开才渲染。 */
export const expandableCategoryKeys = (nodes: TagFilterNode[]): string[] => {
  const keys: string[] = []
  const walk = (list: TagFilterNode[]) => {
    list.forEach((node) => {
      if (!node.children?.length) return
      if (node.nodeType === 'category') keys.push(node.value)
      walk(node.children)
    })
  }
  walk(nodes)
  return keys
}

/** 支持按目录名、标签名、标签 Code、标签值模糊搜索。 */
export const filterTagFilterNode = (query: string, node: TagFilterNode): boolean => {
  const keyword = query.trim().toLowerCase()
  if (!keyword) return true
  if (node.nodeType === 'value') return (node.tagValue || '').toLowerCase().includes(keyword)
  if (node.nodeType === 'tag') {
    return `${node.label} ${node.tagCode || ''}`.toLowerCase().includes(keyword)
  }
  return node.label.toLowerCase().includes(keyword)
}

/** el-tree-select 的字段映射。 */
export const TAG_FILTER_TREE_PROPS = {
  label: 'label',
  children: 'children'
}

/** 选中的是目录节点（按目录筛，而不是按单个标签）。 */
export const isCategoryNodeValue = (value?: string): boolean =>
  Boolean(value && value.startsWith(CATEGORY_PREFIX))

/** 取某目录节点（含其所有子目录）下的全部 tagCode；标签/标签值节点返回空。 */
export const collectTagCodesUnder = (nodes: TagFilterNode[], value: string): string[] => {
  const findNode = (list: TagFilterNode[]): TagFilterNode | undefined => {
    for (const node of list) {
      if (node.value === value) return node
      const hit = node.children ? findNode(node.children) : undefined
      if (hit) return hit
    }
    return undefined
  }
  const target = findNode(nodes)
  if (!target) return []
  const codes: string[] = []
  const walk = (node: TagFilterNode) => {
    if (node.nodeType === 'tag' && node.tagCode) codes.push(node.tagCode)
    node.children?.forEach(walk)
  }
  walk(target)
  return codes
}