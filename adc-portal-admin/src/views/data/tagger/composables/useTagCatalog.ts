import { getMiningPublishedTagTree } from '@/api/data/mining/tag'
import type { TaggerTagItemReqVO } from '@/api/data/tagger'
import type { CatalogCategory, CatalogTag, PublishedTagTreeResponse } from '@/types/label/catalog'

/** 发布树标签索引：名称、目录路径、值类型与枚举域，供筛选/表格/弹窗共用。 */
export interface TagCatalogEntry {
  tagCode: string
  tagName: string
  categoryCode: string
  categoryPathCodes: string[]
  categoryPathNames: string[]
  categoryPath: string
  valueType: string
  valueUnit?: string
  enumValues: string[]
  numberRange?: { min?: number; max?: number }
}

export interface TagCatalog {
  versionCode: string
  entries: TagCatalogEntry[]
  byCode: Map<string, TagCatalogEntry>
  tree: CatalogCategory[]
}

/** 绑定/新建弹窗中的一条标签草稿：同标签的多个值合并成一行。 */
export interface TaggerTagDraft {
  // 动态表单字段：每行独立维护目录级联状态
  c1Code: string
  c2Code: string
  tagCode: string
  tagName: string
  categoryPath: string
  valueType: string
  values: string[]
  remark: string
}

const parseValueConfig = (valueConfig: CatalogTag['valueConfig']): unknown => {
  if (typeof valueConfig !== 'string') return valueConfig
  try {
    return JSON.parse(valueConfig)
  } catch {
    return valueConfig
  }
}

// ENUM 的枚举域可能是数组，也可能是写入侧 stringify 后的 JSON 字符串
const toEnumValues = (tag: CatalogTag): string[] => {
  if (tag.valueType !== 'ENUM') return []
  const config = parseValueConfig(tag.valueConfig)
  return Array.isArray(config) ? config.map((item) => String(item)) : []
}

const toNumberRange = (tag: CatalogTag): { min?: number; max?: number } | undefined => {
  if (tag.valueType !== 'NUMBER') return undefined
  const config = parseValueConfig(tag.valueConfig)
  if (!config || Array.isArray(config) || typeof config !== 'object') return undefined
  const range = config as { min?: number; max?: number }
  return { min: range.min, max: range.max }
}

const buildCatalog = (data: PublishedTagTreeResponse): TagCatalog => {
  const entries: TagCatalogEntry[] = []
  const walk = (nodes: CatalogCategory[], parentCodes: string[], parentNames: string[]) => {
    nodes.forEach((category) => {
      const categoryCodes = [...parentCodes, category.categoryCode]
      const categoryNames = [...parentNames, category.categoryName]
      ;(category.tags || []).forEach((tag) => {
        if (!tag.tagCode) return
        entries.push({
          tagCode: tag.tagCode,
          tagName: tag.tagName || tag.tagCode,
          categoryCode: category.categoryCode,
          categoryPathCodes: categoryCodes,
          categoryPathNames: categoryNames,
          categoryPath: categoryNames.filter(Boolean).join(' / '),
          valueType: tag.valueType || '',
          valueUnit: tag.valueUnit,
          enumValues: toEnumValues(tag),
          numberRange: toNumberRange(tag)
        })
      })
      if (category.children?.length) walk(category.children, categoryCodes, categoryNames)
    })
  }
  walk(data.tree || [], [], [])

  const byCode = new Map(entries.map((entry) => [entry.tagCode, entry]))
  return {
    versionCode: data.versionCode || '',
    entries,
    byCode,
    tree: data.tree || []
  }
}

let catalogPromise: Promise<TagCatalog> | null = null

/** 发布树只拉一次；失败后清空缓存，下次可重试。 */
export const loadTagCatalog = (force = false): Promise<TagCatalog> => {
  if (force) catalogPromise = null
  if (!catalogPromise) {
    catalogPromise = getMiningPublishedTagTree()
      .then((data) => buildCatalog(data))
      .catch((error) => {
        catalogPromise = null
        throw error
      })
  }
  return catalogPromise
}

export const findCategory = (
  nodes: CatalogCategory[] | undefined,
  categoryCode: string
): CatalogCategory | undefined => {
  for (const node of nodes || []) {
    if (node.categoryCode === categoryCode) return node
    const found = findCategory(node.children, categoryCode)
    if (found) return found
  }
  return undefined
}

export const childCategories = (
  catalog: TagCatalog | undefined,
  categoryCode?: string
): CatalogCategory[] => {
  if (!categoryCode) return catalog?.tree || []
  return findCategory(catalog?.tree, categoryCode)?.children || []
}

/**
 * 取某级目录下的标签。
 * 只选一级目录时返回该一级目录下全部标签；再选二级目录则只取该二级目录子树。
 */
export const tagEntriesUnder = (
  catalog: TagCatalog | undefined,
  c1Code?: string,
  c2Code?: string
): TagCatalogEntry[] => {
  if (!catalog) return []
  return catalog.entries.filter((entry) => {
    if (c1Code && entry.categoryPathCodes[0] !== c1Code) return false
    if (c2Code && entry.categoryPathCodes[1] !== c2Code) return false
    return true
  })
}

/** 新建一条空标签字段（动态表单默认行）。 */
export const createEmptyTagDraft = (): TaggerTagDraft => ({
  c1Code: '',
  c2Code: '',
  tagCode: '',
  tagName: '',
  categoryPath: '',
  valueType: '',
  values: [],
  remark: ''
})

/** 用户已经开始选目录但没选标签的未完成行；完全空白的默认行忽略。 */
export const hasIncompleteTagDraft = (drafts: TaggerTagDraft[]): boolean =>
  drafts.some((draft) => !draft.tagCode && Boolean(draft.c1Code || draft.c2Code))

/** ENUM 标签尚未选值时不能提交（接口会返回 31014）。 */
export const hasEmptyEnumDraft = (drafts: TaggerTagDraft[]): boolean =>
  drafts.some((draft) => draft.tagCode && draft.valueType === 'ENUM' && !draft.values.length)

/** 草稿展开成接口 items：ENUM 按值逐行，NUMBER / STRING 固定一行空串；未选标签的行忽略。 */
export const expandTagDrafts = (drafts: TaggerTagDraft[]): TaggerTagItemReqVO[] =>
  drafts
    .filter((draft) => draft.tagCode)
    .flatMap((draft) => {
      const values = draft.valueType === 'ENUM' ? draft.values : ['']
      return values.map((value) => ({
        tagCode: draft.tagCode,
        tagValue: value ?? '',
        remark: draft.remark.trim()
      }))
    })
