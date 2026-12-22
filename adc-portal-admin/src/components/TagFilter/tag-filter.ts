import type {
  ClipCondition,
  ClipConditionGroup,
  ClipOperator,
  ClipValueType
} from '@/api/data/slice'
import { getMiningPublishedTagTree, getMiningPublishedTagTreeProgress } from '@/api/data/mining/tag'
import { getCategoryChildren, getTagPage } from '@/api/label/catalog'
import type { CatalogCategory, CatalogTag, ValueType } from '@/types/label/catalog'
import {
  compileLegacyFlat,
  normalize,
  type ClipCond,
  type ClipGroup,
  type NumericRange as ExpressionNumericRange,
  type TagConditionNode,
  type TagFilterExpressionV1,
  type TagFilterNode,
  type TagFilterOperator,
  type TagFilterType,
  type TagGroupNode
} from '@/views/data/mining/search/utils/tag-expression'

/**
 * 「标签树模式」特性开关。
 *
 * 仓库当前没有统一的 feature flag 配置文件，因此按约定放在共用模型文件里导出。
 * - true：弹窗渲染 Tabs，默认进入新的「标签树模式」，旧表格保留在「条件组模式」。
 * - false：弹窗完全等价于改动前（不渲染 Tabs，直接渲染旧表格）。
 * 回滚时只需把此常量改为 false，不涉及 DataSearchPage 的 props/emits。
 */
export const TAG_FILTER_EXPRESSION_ENABLED = true

export interface TagValueOption {
  label: string
  value: string
}

export interface TagOptionDraft {
  tagCode: string
  tagName: string
  tagPath?: string
  /** 目录侧 ValueType：ENUM / NUMBER / STRING / BOOL */
  valueType: ValueType
  valueUnit?: string
  valueOptions: TagValueOption[]
}

export interface PublishedTagCategory extends CatalogCategory {
  children?: PublishedTagCategory[]
  tags?: CatalogTag[]
}

export interface NumericRangeValue {
  min: number | undefined
  max: number | undefined
  minInclusive: boolean
  maxInclusive: boolean
}

export interface TagConditionDraft {
  id: string
  categoryCode: string
  categoryName: string
  field: string
  fieldName: string
  tagPath: string
  operator: ClipOperator
  value:
    | string
    | number
    | boolean
    | Array<string | number | undefined>
    | NumericRangeValue
    | undefined
  valueType: ClipValueType
  tagOptions: TagOptionDraft[]
  valueOptions: TagValueOption[]
  valueUnit?: string
  /**
   * UI 层的标签类型（ENUM / NUMBER / BOOLEAN / STRING / TIMESTAMP）。
   * 不参与请求体：ClipValueType 没有 ENUM，枚举在请求里仍是 STRING。
   * 仅用于「应用后重新打开弹窗」时还原正确的编辑器形态，
   * 否则 ENUM 会被当成 STRING，枚举运算符与值控件全部走错分支。
   */
  tagType?: TagFilterType
}

export interface TagGroupDraft {
  id: string
  relationToPrevious: 'AND' | 'OR'
  conditions: TagConditionDraft[]
}

export interface TagChip {
  id: string
  label: string
  kind?: 'condition' | 'relation' | 'parenthesis'
  fieldLabel?: string
  expressionLabel?: string
}

let sequence = 0
const nextId = (prefix: string) => `${prefix}-${Date.now()}-${++sequence}`

export const createTagCondition = (): TagConditionDraft => ({
  id: nextId('condition'),
  categoryCode: '',
  categoryName: '',
  field: '',
  fieldName: '',
  tagPath: '',
  operator: 'EQ',
  value: '',
  valueType: 'STRING',
  tagOptions: [],
  valueOptions: []
})

export const createTagGroup = (relationToPrevious: 'AND' | 'OR' = 'OR'): TagGroupDraft => ({
  id: nextId('group'),
  relationToPrevious,
  conditions: [createTagCondition()]
})

export const cloneTagGroups = (groups: TagGroupDraft[]): TagGroupDraft[] =>
  groups.map((group) => ({
    ...group,
    conditions: group.conditions.map((condition) => ({
      ...condition,
      tagOptions: condition.tagOptions.map((item) => ({
        ...item,
        valueOptions: item.valueOptions.map((option) => ({ ...option }))
      })),
      valueOptions: condition.valueOptions.map((option) => ({ ...option })),
      value: Array.isArray(condition.value)
        ? [...condition.value]
        : condition.value && typeof condition.value === 'object'
          ? { ...condition.value }
          : condition.value
    }))
  }))

const hasValue = (condition: TagConditionDraft) => {
  if (condition.operator === 'EXISTS') return true
  if (condition.operator === 'BETWEEN') {
    const range = condition.value as Partial<NumericRangeValue> | undefined
    return range?.min !== undefined && range?.max !== undefined
  }
  if (Array.isArray(condition.value)) {
    return condition.value.some((item) => item !== '' && item !== null && item !== undefined)
  }
  return condition.value !== '' && condition.value !== null && condition.value !== undefined
}

/**
 * 请求中的 field 始终传标签编码，完整路径只通过 tagPath 传递。
 * 同时兼容历史上 BETWEEN 条件曾把 tagPath 错存进 field 的数据。
 */
const resolveFieldCode = (condition: TagConditionDraft) => {
  const matchedTag = condition.tagOptions.find(
    (tag) =>
      tag.tagCode === condition.field ||
      (!!condition.tagPath && !!tag.tagPath && tag.tagPath === condition.tagPath)
  )
  if (matchedTag?.tagCode) return matchedTag.tagCode
  if (condition.field === condition.tagPath && condition.field.includes('.')) {
    return condition.field.split('.').filter(Boolean).at(-1) || condition.field
  }
  return condition.field
}

const toCondition = (condition: TagConditionDraft): ClipCondition | undefined => {
  const field = resolveFieldCode(condition)
  if (!condition.categoryCode || !field || !hasValue(condition)) return undefined
  const arrayValues = Array.isArray(condition.value)
    ? condition.value.filter((item) => item !== '' && item !== null && item !== undefined)
    : []
  const operator =
    arrayValues.length > 1
      ? condition.operator === 'IN_ALL'
        ? 'IN_ALL'
        : 'IN'
      : arrayValues.length === 1
        ? 'EQ'
        : condition.operator
  const value =
    operator === 'EXISTS' ? true : arrayValues.length === 1 ? arrayValues[0] : condition.value
  return {
    categoryCode: condition.categoryCode,
    tagPath: condition.tagPath || field,
    field,
    operator,
    value,
    valueType: condition.valueType
  }
}

const getValidConditions = (group: TagGroupDraft) =>
  group.conditions.map(toCondition).filter(Boolean) as ClipCondition[]

const toRequestGroup = (
  group: TagGroupDraft,
  conditions: ClipCondition[],
  groupIndex: number
): ClipConditionGroup => {
  const result: ClipConditionGroup = {
    logic: 'AND',
    conditions,
    children: []
  }
  if (groupIndex > 0) {
    result.joiner = group.relationToPrevious
  }
  return result
}

export const serializeTagGroups = (groups: TagGroupDraft[]): ClipConditionGroup[] =>
  groups
    .map((group) => ({ group, conditions: getValidConditions(group) }))
    .filter((item) => item.conditions.length > 0)
    .map((item, groupIndex) => toRequestGroup(item.group, item.conditions, groupIndex))

const operatorLabel: Record<ClipOperator, string> = {
  EQ: '=',
  IN: '或',
  IN_ALL: '且',
  NOT_IN: '不属于',
  GT: '>',
  LT: '<',
  GTE: '≥',
  LTE: '≤',
  LIKE: '包含',
  BETWEEN: '介于',
  EXISTS: '存在',
  CONTAINS: '包含'
}

const formatValue = (value: unknown, operator?: ClipOperator) => {
  if (Array.isArray(value)) return value.join(operator === 'IN_ALL' ? ' 且 ' : ' 或 ')
  if (value && typeof value === 'object' && 'min' in value && 'max' in value) {
    const range = value as NumericRangeValue
    return `${range.min} ${range.minInclusive ? '≤' : '<'} x ${range.maxInclusive ? '≤' : '<'} ${range.max}`
  }
  if (value === true) return ''
  return String(value ?? '')
}

export const buildTagChips = (groups: TagGroupDraft[]): TagChip[] => {
  const chips: TagChip[] = []
  const validGroups = groups
    .map((group) => ({
      group,
      conditions: group.conditions.filter((condition) => toCondition(condition))
    }))
    .filter((item) => item.conditions.length > 0)
  const showGroupParentheses = validGroups.length > 1

  validGroups.forEach(({ group, conditions: validConditions }, groupIndex) => {
    if (groupIndex > 0) {
      const relation = group.relationToPrevious === 'AND' ? '且' : '或'
      chips.push({
        id: `relation-${group.id}`,
        label: relation,
        kind: 'relation'
      })
    }
    if (showGroupParentheses) {
      chips.push({ id: `parenthesis-open-${group.id}`, label: '（', kind: 'parenthesis' })
    }
    validConditions.forEach((condition, conditionIndex) => {
      if (conditionIndex > 0) {
        chips.push({
          id: `relation-${group.id}-${condition.id}`,
          label: '且',
          kind: 'relation'
        })
      }
      const value = formatValue(condition.value, condition.operator)
      const fieldLabel = condition.fieldName || condition.field
      const conditionOperatorLabel =
        condition.operator === 'EQ' && condition.valueType !== 'NUMBER'
          ? '=='
          : operatorLabel[condition.operator]
      const expressionLabel = `${conditionOperatorLabel}${value ? ` ${value}` : ''}`
      chips.push({
        id: condition.id,
        label: `${fieldLabel} ${expressionLabel}`,
        kind: 'condition',
        fieldLabel,
        expressionLabel
      })
    })
    if (showGroupParentheses) {
      chips.push({ id: `parenthesis-close-${group.id}`, label: '）', kind: 'parenthesis' })
    }
  })
  return chips
}

export const removeTagCondition = (groups: TagGroupDraft[], conditionId: string) => {
  const next = cloneTagGroups(groups)
  next.forEach((group) => {
    group.conditions = group.conditions.filter((condition) => condition.id !== conditionId)
  })
  return next.filter((group) => group.conditions.length > 0)
}

/** 目录子节点查询缓存：同一父编码只请求一次 */
const createCategoryChildrenLoader = () => {
  const cache = new Map<string, Promise<CatalogCategory[]>>()
  return (parentCategoryCode: string): Promise<CatalogCategory[]> => {
    if (!cache.has(parentCategoryCode)) {
      cache.set(
        parentCategoryCode,
        getCategoryChildren(parentCategoryCode, 'ACTIVE').catch(() => [])
      )
    }
    return cache.get(parentCategoryCode)!
  }
}

const normalizeValueOptions = (valueConfig: CatalogTag['valueConfig']): TagValueOption[] => {
  if (Array.isArray(valueConfig)) {
    return valueConfig.map((value) => ({ label: String(value), value: String(value) }))
  }
  if (typeof valueConfig === 'string') {
    try {
      const parsed = JSON.parse(valueConfig)
      if (Array.isArray(parsed)) {
        return parsed.map((value) => ({ label: String(value), value: String(value) }))
      }
    } catch {
      return []
    }
  }
  return []
}

interface PublishedTagHit {
  tag: CatalogTag
  category: PublishedTagCategory
}

export interface PublishedTreeIndex {
  tree: PublishedTagCategory[]
  categories: Map<string, PublishedTagCategory>
  tagsByPath: Map<string, PublishedTagHit>
  tagsByCategoryPath: Map<string, CatalogTag[]>
}

const indexPublishedTreeForFilter = (tree: PublishedTagCategory[]): PublishedTreeIndex => {
  const categories = new Map<string, PublishedTagCategory>()
  const tagsByPath = new Map<string, PublishedTagHit>()
  const tagsByCategoryPath = new Map<string, CatalogTag[]>()
  const walk = (nodes: PublishedTagCategory[], parentCodes: string[]) => {
    nodes.forEach((category) => {
      const categoryPath = [...parentCodes, category.categoryCode].filter(Boolean).join('.')
      if (!categoryPath) return
      categories.set(categoryPath, category)
      const tags = (category.tags || []).filter((tag) => !!tag.tagCode)
      tagsByCategoryPath.set(categoryPath, tags)
      tags.forEach((tag) => {
        tagsByPath.set(tag.tagPath || `${categoryPath}.${tag.tagCode}`, { tag, category })
      })
      if (category.children?.length) {
        walk(category.children, [...parentCodes, category.categoryCode])
      }
    })
  }
  walk(tree, [])
  return { tree, categories, tagsByPath, tagsByCategoryPath }
}

let publishedTreePromise: Promise<PublishedTreeIndex | null> | null = null
let publishedTreeCache: PublishedTreeIndex | null = null

/**
 * 标签筛选专用的整棵已发布树缓存：并发调用共享同一个 Promise，
 * 成功后模块级复用；请求/索引失败返回 null 并允许下次重试，由调用方回退旧接口。
 */
export const loadPublishedTreeForFilter = async (): Promise<PublishedTreeIndex | null> => {
  if (publishedTreeCache) return publishedTreeCache
  if (!publishedTreePromise) {
    publishedTreePromise = (async () => {
      let tree: PublishedTagCategory[] = []
      try {
        const progressResult = await getMiningPublishedTagTreeProgress()
        tree = (progressResult?.tree || []) as PublishedTagCategory[]
        if (!tree.length) {
          console.warn('[TagFilter] published/progress 标签树为空，回退到 published 旧接口')
        }
      } catch (error) {
        console.warn('[TagFilter] published/progress 请求失败，回退到 published 旧接口', error)
      }
      if (!tree.length) {
        try {
          const fallbackResult = await getMiningPublishedTagTree(true)
          tree = (fallbackResult?.tree || []) as PublishedTagCategory[]
        } catch (error) {
          console.warn('[TagFilter] published 旧接口请求失败，标签筛选暂不可用', error)
          return null
        }
      }
      return tree.length ? indexPublishedTreeForFilter(tree) : null
    })().catch((error) => {
      console.warn('[TagFilter] 标签树内存索引构建失败', error)
      return null
    })
  }
  const index = await publishedTreePromise
  publishedTreePromise = null
  if (!index) return null
  publishedTreeCache = index
  return index
}

const splitTagPath = (tagPath: string | undefined): string[] =>
  (tagPath || '')
    .split('.')
    .map((segment) => segment.trim())
    .filter(Boolean)

/** 前 N-1 段按目录编码链匹配，最后一段先精确 tagPath，再按 tagCode / tagName 兜底。 */
const resolvePublishedTag = (
  index: PublishedTreeIndex,
  segments: string[]
): PublishedTagHit | null => {
  if (segments.length < 2) return null
  const categoryPath = segments.slice(0, -1).join('.')
  const category = index.categories.get(categoryPath)
  if (!category) return null
  const exact = index.tagsByPath.get(segments.join('.'))
  if (exact) return exact
  const lastSegment = segments[segments.length - 1]
  const tags = index.tagsByCategoryPath.get(categoryPath) || []
  const tag =
    tags.find((item) => item.tagCode === lastSegment) ||
    tags.find((item) => item.tagName === lastSegment)
  return tag ? { tag, category } : null
}

const toTagOptionDraft = (tag: CatalogTag): TagOptionDraft => ({
  tagCode: tag.tagCode || '',
  tagName: tag.tagName || tag.tagCode || '-',
  tagPath: tag.tagPath,
  valueType: tag.valueType ?? 'ENUM',
  valueUnit: tag.valueUnit,
  valueOptions: normalizeValueOptions(tag.valueConfig)
})

const applyPublishedTag = (
  condition: TagConditionDraft,
  index: PublishedTreeIndex,
  hit: PublishedTagHit,
  segments: string[]
) => {
  const categoryPath = segments.slice(0, -1).join('.')
  const lastSegment = segments[segments.length - 1]
  condition.categoryCode = hit.category.categoryCode
  condition.categoryName = hit.category.categoryName || hit.category.categoryCode
  condition.tagOptions = (index.tagsByCategoryPath.get(categoryPath) || [hit.tag]).map(
    toTagOptionDraft
  )
  condition.field = hit.tag.tagCode || lastSegment
  condition.tagPath = hit.tag.tagPath || condition.tagPath
  condition.fieldName = hit.tag.tagName || hit.tag.tagCode || lastSegment
  condition.valueType = hit.tag.valueType === 'NUMBER' ? 'NUMBER' : 'STRING'
  condition.tagType = hit.tag.valueType === 'NUMBER' ? 'NUMBER' : 'ENUM'
  condition.valueOptions = normalizeValueOptions(hit.tag.valueConfig)
  condition.valueUnit = hit.tag.valueUnit
}

const deserializeConditionValue = (value: unknown): TagConditionDraft['value'] => {
  if (Array.isArray(value)) {
    return value.filter(
      (item): item is string | number | undefined =>
        typeof item === 'string' || typeof item === 'number' || item === undefined
    )
  }
  if (value && typeof value === 'object') {
    const range = value as Partial<NumericRangeValue>
    return {
      min: typeof range.min === 'number' ? range.min : undefined,
      max: typeof range.max === 'number' ? range.max : undefined,
      minInclusive: range.minInclusive !== false,
      maxInclusive: range.maxInclusive !== false
    }
  }
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
    ? value
    : ''
}

/** 旧回退：逐级 /nodes + 末级 /tags/page，行为与改造前保持一致。 */
const hydrateConditionFromLegacyApi = async (
  condition: TagConditionDraft,
  segments: string[],
  loadChildren: (parentCategoryCode: string) => Promise<CatalogCategory[]>
) => {
  // 逐级匹配目录：第一段用根（parentCategoryCode=''）查询，命中后用命中节点编码查下一段
  let leaf: CatalogCategory | null = null
  let parentCode = ''
  for (const segment of segments) {
    const children = await loadChildren(parentCode)
    const node = children.find((item) => item.categoryCode === segment)
    if (!node) break
    leaf = node
    parentCode = node.categoryCode
  }
  if (!leaf) return
  condition.categoryCode = leaf.categoryCode
  condition.categoryName = leaf.categoryName
  // 查询末级目录下的标签，还原标签名 / 值类型 / 值选项
  const result = await getTagPage({
    pageNo: 1,
    pageSize: 200,
    scope: 'ACTIVE',
    categoryCode: leaf.categoryCode,
    status: 1
  }).catch(() => null)
  const tags = result?.list || []
  // 回填标签下拉选项，否则标签筛选弹窗里选中值会裸显英文 tagCode
  condition.tagOptions = tags
    .filter((item) => item.tagCode)
    .map((item) => ({
      tagCode: item.tagCode!,
      tagName: item.tagName || item.tagCode!,
      tagPath: item.tagPath,
      valueType: item.valueType ?? 'ENUM',
      valueUnit: item.valueUnit,
      valueOptions: normalizeValueOptions(item.valueConfig)
    }))
  const lastSegment = segments[segments.length - 1]
  const tag =
    tags.find((item) => !!condition.tagPath && item.tagPath === condition.tagPath) ||
    tags.find((item) => !!condition.field && item.tagCode === condition.field) ||
    tags.find((item) => item.tagCode === lastSegment || item.tagName === lastSegment)
  condition.field = tag?.tagCode || resolveFieldCode(condition)
  condition.tagPath = tag?.tagPath || condition.tagPath
  condition.fieldName = tag?.tagName || lastSegment || condition.field
  condition.valueType = tag?.valueType === 'NUMBER' ? 'NUMBER' : 'STRING'
  condition.tagType = tag ? (tag.valueType === 'NUMBER' ? 'NUMBER' : 'ENUM') : undefined
  condition.valueOptions = normalizeValueOptions(tag?.valueConfig)
  condition.valueUnit = tag?.valueUnit
}

/**
 * 从挖掘任务条件快照还原标签条件草稿。
 * 快照不含展示名：优先用整棵 published/progress 树的内存索引，按 tagPath 的点号分段
 * 匹配目录链与标签（最后一段按 tagCode，tagName 兜底）；索引未命中或整树不可用时，
 * 回退旧的逐级 /nodes + /tags/page 查询，保持原行为。
 */
export const deserializeTagGroups = async (
  groups?: ClipConditionGroup[]
): Promise<TagGroupDraft[]> => {
  const loadChildren = createCategoryChildrenLoader()
  const drafts: TagGroupDraft[] = (groups || []).map((group, groupIndex) => ({
    id: nextId('group'),
    relationToPrevious:
      groupIndex === 0 ? ('AND' as const) : (group.joiner as 'AND' | 'OR') || 'OR',
    conditions: (group.conditions || []).map((condition) => ({
      id: nextId('condition'),
      categoryCode: condition.categoryCode || '',
      categoryName: condition.categoryCode || '',
      field: condition.field || '',
      fieldName: condition.field || '',
      tagPath: condition.tagPath || condition.field || '',
      operator: condition.operator || 'EQ',
      value: deserializeConditionValue(condition.value),
      valueType: condition.valueType || 'STRING',
      tagOptions: [],
      valueOptions: []
    }))
  }))

  const needsPublishedTree = drafts.some((group) =>
    group.conditions.some((condition) => splitTagPath(condition.tagPath).length >= 2)
  )
  const publishedIndex = needsPublishedTree
    ? await loadPublishedTreeForFilter().catch(() => null)
    : null

  await Promise.all(
    drafts.flatMap((group) =>
      group.conditions.map(async (condition) => {
        const segments = splitTagPath(condition.tagPath)
        if (!segments.length) return
        if (publishedIndex) {
          const hit = resolvePublishedTag(publishedIndex, segments)
          if (hit) {
            applyPublishedTag(condition, publishedIndex, hit, segments)
            return
          }
        }
        await hydrateConditionFromLegacyApi(condition, segments, loadChildren)
      })
    )
  )
  return drafts.filter((group) => group.conditions.length > 0)
}

/* -------------------------------------------------------------------------- */
/* 旧 TagGroupDraft[] ⇄ TagFilterExpressionV1 适配器（只增不改）                 */
/* -------------------------------------------------------------------------- */

const LEGACY_VALUE_TYPE_BY_EXPRESSION: Record<TagFilterType, ClipValueType> = {
  ENUM: 'STRING',
  STRING: 'STRING',
  NUMBER: 'NUMBER',
  BOOLEAN: 'BOOLEAN',
  TIMESTAMP: 'TIMESTAMP'
}

const toExpressionTagType = (condition: TagConditionDraft): TagFilterType => {
  // 应用后回填时 valueOptions 已被清空，只有 tagType 能保住 ENUM 语义。
  if (condition.tagType) return condition.tagType
  if (condition.valueType === 'NUMBER' || condition.valueType === 'INT') return 'NUMBER'
  if (condition.valueType === 'BOOLEAN') return 'BOOLEAN'
  if (condition.valueType === 'TIMESTAMP') return 'TIMESTAMP'
  const tag = condition.tagOptions.find(
    (item) =>
      (!!condition.tagPath && item.tagPath === condition.tagPath) ||
      (!!condition.field && item.tagCode === condition.field)
  )
  if (tag?.valueType === 'NUMBER') return 'NUMBER'
  // 目录侧 BOOL 与表达式 BOOLEAN 等价。
  if (tag?.valueType === 'BOOL') return 'BOOLEAN'
  // 旧模型的 ENUM 统一存成 STRING（ClipValueType 没有 ENUM）；
  // 有值选项或标签声明为 ENUM 时还原成 ENUM，才能使用枚举运算符与值控件。
  if (condition.valueOptions.length || tag?.valueOptions.length || tag?.valueType === 'ENUM') {
    return 'ENUM'
  }
  return 'STRING'
}

const toExpressionOperator = (operator: ClipOperator): TagFilterOperator =>
  operator === 'CONTAINS' ? 'LIKE' : (operator as TagFilterOperator)

const toExpressionScalar = (
  value: unknown,
  type: ClipValueType
): string | number | boolean | null => {
  if (type === 'BOOLEAN') {
    if (typeof value === 'boolean') return value
    if (value === 'true') return true
    if (value === 'false') return false
    return null
  }
  if (type === 'NUMBER' || type === 'INT') {
    if (typeof value === 'number') return Number.isFinite(value) ? value : null
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : null
  }
  if (typeof value === 'boolean') return String(value)
  if (value === null || value === undefined) return ''
  return String(value)
}

const toExpressionValue = (condition: TagConditionDraft): TagConditionNode['value'] => {
  const type = condition.valueType
  if (condition.operator === 'EXISTS') return true
  if (condition.operator === 'BETWEEN') {
    const range = condition.value as Partial<NumericRangeValue> | undefined
    if (typeof range?.min !== 'number' || typeof range?.max !== 'number') return null
    const value: ExpressionNumericRange = {
      min: range.min,
      max: range.max,
      minInclusive: range.minInclusive !== false,
      maxInclusive: range.maxInclusive !== false
    }
    return value
  }
  const raw = condition.value
  const isCollection =
    condition.operator === 'IN' ||
    condition.operator === 'NOT_IN' ||
    condition.operator === 'IN_ALL'
  if (Array.isArray(raw)) {
    const values = raw
      .filter((item) => item !== '' && item !== null && item !== undefined)
      .map((item) => toExpressionScalar(item, type))
      .filter((item) => item !== null && item !== '')
    return values as unknown as TagConditionNode['value']
  }
  if (isCollection) {
    if (raw === '' || raw === null || raw === undefined) return []
    const scalar = toExpressionScalar(raw, type)
    return scalar === null || scalar === '' ? [] : ([scalar] as TagConditionNode['value'])
  }
  return toExpressionScalar(raw, type)
}

/** 旧扁平组 → AST：旧组内条件视为 AND，组间关系落到顶层 relationToPrevious。 */
export function tagGroupsToExpression(groups: TagGroupDraft[]): TagFilterExpressionV1 {
  return {
    version: 1,
    groups: (groups || []).map((group, groupIndex) => {
      const node: TagGroupNode = {
        type: 'group',
        id: `legacy-group-${group.id || groupIndex}`,
        op: 'AND',
        children: (group.conditions || []).map((condition) => {
          const tagType = toExpressionTagType(condition)
          const rawValues = Array.isArray(condition.value)
            ? condition.value.filter((item) => item !== '' && item !== null && item !== undefined)
            : []
          let operator = toExpressionOperator(condition.operator)
          let value = toExpressionValue(condition)
          // 历史草稿偶尔把多值存在 EQ/IN 里：还原成集合运算符，避免回填即校验失败。
          if (rawValues.length > 1 && (operator === 'EQ' || operator === 'IN' || operator === 'IN_ALL')) {
            operator = 'IN'
            value = rawValues as unknown as TagConditionNode['value']
          } else if (rawValues.length === 1 && !Array.isArray(value)) {
            value = toExpressionScalar(rawValues[0], condition.valueType)
          }
          const expressionCondition: TagConditionNode = {
            type: 'condition',
            id: `legacy-condition-${condition.id}`,
            categoryCode: condition.categoryCode || '',
            tagPath: condition.tagPath || condition.field || '',
            field: condition.field || '',
            fieldName: condition.fieldName || condition.field || '',
            tagType,
            operator,
            value,
            source: 'LEGACY'
          }
          if (condition.categoryName) expressionCondition.categoryName = condition.categoryName
          if (condition.valueUnit) expressionCondition.valueUnit = condition.valueUnit
          return expressionCondition
        })
      }
      if (groupIndex > 0 && group.relationToPrevious) {
        node.relationToPrevious = group.relationToPrevious
      }
      return node
    })
  }
}

const expressionConditionKey = (field?: string, tagPath?: string) =>
  `${field || ''}\u0000${tagPath || ''}`

const indexExpressionConditions = (ast: TagFilterExpressionV1) => {
  const byExactKey = new Map<string, TagConditionNode>()
  const byField = new Map<string, TagConditionNode>()
  const visit = (node: TagFilterNode) => {
    if (node.type === 'condition') {
      const exactKey = expressionConditionKey(node.field, node.tagPath)
      if (!byExactKey.has(exactKey)) byExactKey.set(exactKey, node)
      if (node.field && !byField.has(node.field)) byField.set(node.field, node)
      return
    }
    node.children.forEach(visit)
  }
  normalize(ast).groups.forEach(visit)
  return { byExactKey, byField }
}

const findExpressionCondition = (
  index: ReturnType<typeof indexExpressionConditions>,
  condition: ClipCond
) => {
  const exactKey = expressionConditionKey(condition.field, condition.tagPath)
  return index.byExactKey.get(exactKey) || index.byField.get(condition.field || '')
}

const clipGroupToTagGroup = (
  group: ClipGroup,
  groupIndex: number,
  index: ReturnType<typeof indexExpressionConditions>
): { ok: true; group: TagGroupDraft } | { ok: false; reason: string } => {
  const conditions: TagConditionDraft[] = []
  for (const compiled of group.conditions) {
    const operator = compiled.operator
    if (!operator) return { ok: false, reason: '编译结果缺少运算符，无法回填旧条件结构' }
    if (operator === 'NE' || operator === 'NOT_IN' || operator === 'NOT_BETWEEN') {
      return {
        ok: false,
        reason: `当前旧版提交结构（TagGroupDraft[] → serializeTagGroups）不支持「${operator}」这类否定运算符，请改用肯定条件或联系管理员扩展接口`
      }
    }
    const source = findExpressionCondition(index, compiled)
    const tagType = source?.tagType || 'STRING'
    const isCollection = operator === 'IN' || operator === 'IN_ALL'
    let value = compiled.value
    if (isCollection) {
      const values = Array.isArray(value) ? value : [value]
      const cleaned = values.filter((item) => item !== '' && item !== null && item !== undefined)
      if (!cleaned.length) {
        return { ok: false, reason: '多值条件没有有效值，无法应用' }
      }
      // 旧序列化器会把单元素数组压成 EQ，把多元素数组压成 IN/IN_ALL；
      // 这里提前按同样的形状还原，保证最终请求与 compileLegacyFlat 完全一致。
      value = cleaned.length === 1 ? cleaned[0] : cleaned
    }
    const draft: TagConditionDraft = {
      id: nextId('condition'),
      categoryCode: compiled.categoryCode || source?.categoryCode || '',
      categoryName: source?.categoryName || source?.categoryCode || '',
      field: compiled.field || source?.field || '',
      fieldName: source?.fieldName || compiled.field || '',
      tagPath: compiled.tagPath || source?.tagPath || '',
      operator:
        isCollection && Array.isArray(value) && value.length > 1
          ? operator === 'IN_ALL'
            ? 'IN_ALL'
            : 'IN'
          : 'EQ',
      value: value as TagConditionDraft['value'],
      valueType: LEGACY_VALUE_TYPE_BY_EXPRESSION[tagType],
      tagOptions: [],
      valueOptions: [],
      // 保住 UI 语义，否则应用后重新打开会把 ENUM 当成 STRING。
      tagType
    }
    if (source?.valueUnit) draft.valueUnit = source.valueUnit
    if (operator === 'EXISTS') {
      draft.operator = 'EXISTS'
      draft.value = true
    } else if (operator === 'BETWEEN') {
      draft.operator = 'BETWEEN'
    } else if (!isCollection) {
      draft.operator = operator as ClipOperator
    }
    conditions.push(draft)
  }
  return {
    ok: true,
    group: {
      id: nextId('group'),
      relationToPrevious:
        groupIndex === 0 ? 'AND' : group.joiner === 'AND' ? 'AND' : (group.joiner || 'OR'),
      conditions
    }
  }
}

/**
 * AST → 旧扁平组。
 *
 * 现有弹窗对外 emit 的是 `TagGroupDraft[]`，父组件 DataSearchPage 再用
 * `serializeTagGroups` 编译成 `ClipConditionGroup[]`。为了不改父组件、也不静默改变请求语义：
 * 1. 先用 `compileLegacyFlat` 做安全扁平化；无法扁平化时返回 ok:false 和明确原因。
 * 2. 把扁平结果逐组还原成 TagGroupDraft，并反向调用 `serializeTagGroups` 做形状校验；
 *    两者不一致时同样拒绝应用，而不是悄悄丢条件。
 */
export function expressionToTagGroups(
  ast: TagFilterExpressionV1
): { ok: true; groups: TagGroupDraft[] } | { ok: false; reason: string } {
  const compiled = compileLegacyFlat(ast)
  if (!compiled.ok) return { ok: false, reason: compiled.reason }
  const index = indexExpressionConditions(ast)
  const groups: TagGroupDraft[] = []
  for (let groupIndex = 0; groupIndex < compiled.groups.length; groupIndex += 1) {
    const converted = clipGroupToTagGroup(compiled.groups[groupIndex], groupIndex, index)
    if (!converted.ok) return converted
    groups.push(converted.group)
  }
  // 旧序列化器会把单元素 IN/IN_ALL 压成 EQ，这是等价且无法避免的归一化；
  // 校验前先按同样规则归一化期望值，避免把安全等价误判成“无法无损还原”。
  const expectedGroups = compiled.groups.map((group) => ({
    ...group,
    conditions: group.conditions.map((condition) => {
      if (
        (condition.operator === 'IN' || condition.operator === 'IN_ALL') &&
        Array.isArray(condition.value) &&
        condition.value.length === 1
      ) {
        return { ...condition, operator: 'EQ' as const, value: condition.value[0] }
      }
      return condition
    })
  }))
  const expected = JSON.stringify(expectedGroups)
  const actual = JSON.stringify(serializeTagGroups(groups))
  if (expected !== actual) {
    return {
      ok: false,
      reason:
        '当前条件无法无损还原成旧版提交结构（编译结果与旧序列化器不一致），请简化嵌套或改用标签树模式支持的条件'
    }
  }
  return { ok: true, groups }
}
