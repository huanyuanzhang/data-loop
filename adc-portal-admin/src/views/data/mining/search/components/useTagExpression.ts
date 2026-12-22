import { computed, ref, type Ref } from 'vue'
import { expressionToTagGroups } from '@/components/TagFilter/tag-filter'
import type { TagGroupDraft } from '@/components/TagFilter/tag-filter'
import {
  coalesceExpression,
  compileNested,
  editableOperatorsForTagType,
  mergeValuesIntoCondition,
  normalize,
  operatorsForTagType,
  removeValueFromCondition,
  subtreeConditions,
  toChips,
  validate,
  type ChipToken,
  type NumericRange,
  type TagConditionNode,
  type TagFilterExpressionV1,
  type TagFilterNode,
  type TagFilterOperator,
  type TagFilterType,
  type TagGroupNode
} from '../utils/tag-expression'

/**
 * 「标签树模式」的交互状态与纯数据操作。
 *
 * 复杂度阈值（与 docs/features/data-mining-search/tag-filter-explore.md §3.7.1 对齐）：
 * - 单次查询最多 200 个条件、20 个顶层组、5 层括号；超过时新增入口会被拦截。
 * - chips 默认全量渲染；单组超过 50 个 chip 时由 TagConditionChips.vue 折叠为「显示前 50 个」，
 *   计数与校验仍走完整 AST，避免虚拟滚动破坏括号成对关系。
 * - 树节点量级由 TagTreePanel/useTagTree 自行处理（>1500 节点分批渲染值域），本文件不做全树扫描。
 */
export const TAG_EXPRESSION_MAX_GROUPS = 20
export const TAG_EXPRESSION_MAX_CONDITIONS = 200
export const TAG_EXPRESSION_MAX_DEPTH = 5
export const TAG_EXPRESSION_CHIP_COLLAPSE_THRESHOLD = 50

let sequence = 0
const nextId = (prefix: string) => `${prefix}-ui-${Date.now()}-${++sequence}`

const isGroup = (node: TagFilterNode | null | undefined): node is TagGroupNode =>
  !!node && node.type === 'group'
const isCondition = (node: TagFilterNode | null | undefined): node is TagConditionNode =>
  !!node && node.type === 'condition'

export interface GroupLocation {
  group: TagGroupNode
  parent?: TagGroupNode
  index: number
  depth: number
}

export interface ConditionLocation {
  condition: TagConditionNode
  group: TagGroupNode
  index: number
  depth: number
}

export interface TagMetaEntry {
  tagPath?: string
  field?: string
  fieldName?: string
  tagType?: TagFilterType
  valueUnit?: string
  options?: Array<{ label: string; value: string }>
}

export type TagMetaMap = Record<string, TagMetaEntry>

export interface TagTreePickPayload {
  categoryCode: string
  categoryName?: string
  tagPath: string
  field: string
  fieldName: string
  tagType: TagFilterType
  value: string | number
}

export interface TagTreeUnpickPayload {
  tagPath: string
  field: string
  value: string | number
}

export interface TagTreeSelectionItem {
  tagPath: string
  field: string
  value: string | number | boolean
}

export const TAG_OPERATOR_LABELS: Record<TagFilterOperator, string> = {
  EQ: '= 等于',
  NE: '≠ 不等于',
  IN: 'in 属于任一',
  NOT_IN: 'not in 不属于',
  IN_ALL: '包含全部',
  GT: '> 大于',
  GTE: '≥ 大于等于',
  LT: '< 小于',
  LTE: '≤ 小于等于',
  BETWEEN: 'between 介于区间',
  NOT_BETWEEN: 'not between 不在区间',
  LIKE: '包含文本',
  EXISTS: '存在'
}

const COLLECTION_OPERATORS: TagFilterOperator[] = ['IN', 'NOT_IN', 'IN_ALL']
const RANGE_OPERATORS: TagFilterOperator[] = ['BETWEEN', 'NOT_BETWEEN']

export const createEmptyGroup = (): TagGroupNode => ({
  type: 'group',
  id: nextId('g'),
  op: 'AND',
  children: []
})

export const createEmptyExpression = (): TagFilterExpressionV1 => ({
  version: 1,
  groups: [createEmptyGroup()]
})

/** 只保留可 JSON 化的业务字段；tree/value options 等运行时数据不进 AST。 */
export const cloneExpression = (ast: TagFilterExpressionV1): TagFilterExpressionV1 =>
  JSON.parse(JSON.stringify(ast || { version: 1, groups: [] })) as TagFilterExpressionV1

export const cloneTagGroupNode = (group: TagGroupNode): TagGroupNode =>
  JSON.parse(JSON.stringify(group)) as TagGroupNode

const walkConditions = (
  ast: TagFilterExpressionV1,
  visitor: (condition: TagConditionNode, group: TagGroupNode, depth: number) => void
) => {
  const visit = (group: TagGroupNode, depth: number) => {
    group.children.forEach((child) => {
      if (isCondition(child)) visitor(child, group, depth)
      else if (isGroup(child)) visit(child, depth + 1)
    })
  }
  ast.groups.forEach((group) => visit(group, 1))
}

/**
 * 在指定组的子树内，找出所有「直属 children 里已有该 tagPath 条件」的组。
 * 只在当前顶层组内找，避免把 pick 落到其它顶层组、破坏组间隔离。
 */
const findGroupsWithDirectTag = (root: TagGroupNode, tagPath: string): TagGroupNode[] => {
  const found: TagGroupNode[] = []
  const visit = (group: TagGroupNode) => {
    if (
      group.children.some(
        (child): child is TagConditionNode => isCondition(child) && child.tagPath === tagPath
      )
    ) {
      found.push(group)
    }
    group.children.forEach((child) => {
      if (isGroup(child)) visit(child)
    })
  }
  visit(root)
  return found
}

/**
 * 组内关系固定为「且」，不再提供「或」。
 *
 * 业务约束：同一条件组里的标签条件必须同时满足。
 * 「或」的语义由两处表达：
 * - 同一个标签的多个取值 → 该条件自身的「或 / 且」（IN / IN_ALL）；
 * - 不同条件之间要或 → 拆成多个条件组，用组间的「且 / 或」。
 *
 * 组内出现 OR 只可能来自历史任务回填，validate / compile 仍要能读，
 * 但编辑器不再允许切过去，这里恒返回 false。
 */
export const canToggleGroupOp = (_group: TagGroupNode): boolean => false

export const countExpressionConditions = (ast: TagFilterExpressionV1) => {
  let count = 0
  walkConditions(ast, () => {
    count += 1
  })
  return count
}

export const maxExpressionDepth = (ast: TagFilterExpressionV1) => {
  let max = 0
  const visit = (group: TagGroupNode, depth: number) => {
    max = Math.max(max, depth)
    group.children.forEach((child) => {
      if (isGroup(child)) visit(child, depth + 1)
    })
  }
  ast.groups.forEach((group) => visit(group, 1))
  return max
}

/**
 * 校验视图：先移除空组，再交给 validate。
 * normalize() 会在应用时塌陷空组/单条件组，但空组不应在编辑过程中报错；
 * 这里只做“删空组、保留关系字段”，以便 validate 仍能识别同层且/或混用。
 */
const pruneEmptyForValidation = (ast: TagFilterExpressionV1): TagFilterExpressionV1 => {
  const clone = cloneExpression(ast)
  const cleanGroup = (group: TagGroupNode): TagGroupNode | null => {
    const children = group.children
      .map((child) => (isGroup(child) ? cleanGroup(child) : child))
      .filter((child): child is TagFilterNode => !!child)
    if (!children.length) return null
    return { ...group, children }
  }
  const groups = clone.groups
    .map((group) => cleanGroup(group))
    .filter((group): group is TagGroupNode => !!group)
  groups.forEach((group, index) => {
    if (index === 0) delete group.relationToPrevious
  })
  return { version: 1, groups }
}

const arrayify = (value: TagConditionNode['value']): Array<string | number> => {
  if (Array.isArray(value)) return value.filter((item) => item !== '' && item !== null && item !== undefined)
  if (value === null || value === undefined || value === '') return []
  if (typeof value === 'string' || typeof value === 'number') return [value]
  return []
}

const asAstArray = (values: Array<string | number>): TagConditionNode['value'] =>
  values as unknown as TagConditionNode['value']

const asRange = (value: TagConditionNode['value']): Partial<NumericRange> => {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value as Partial<NumericRange>
  if (typeof value === 'number') {
    return { min: value, max: undefined, minInclusive: true, maxInclusive: true }
  }
  return { min: undefined, max: undefined, minInclusive: true, maxInclusive: true }
}

const emptyRange = (): NumericRange =>
  ({
    min: undefined,
    max: undefined,
    minInclusive: true,
    maxInclusive: true
  }) as unknown as NumericRange

const normalizeTreeValue = (payload: TagTreePickPayload): string | number | boolean => {
  if (payload.tagType === 'BOOLEAN') {
    return String(payload.value) === 'true'
  }
  if (payload.tagType === 'NUMBER') {
    const parsed = Number(payload.value)
    return Number.isFinite(parsed) ? parsed : String(payload.value)
  }
  return payload.value
}

export function useTagExpression(source: Ref<TagFilterExpressionV1>) {
  const ast = source

  // 载入期（含初始 model / 历史回填）：先按 OR 组语义合并同标签多值条件，
  // 再初始化依赖 AST 的 UI 状态，保证 chips / 条件数 / 树勾选态从一开始就是合并后的结果。
  if (ast.value) ast.value = coalesceExpression(ast.value)

  const selectedIds = ref<Set<string>>(new Set())
  const initialActiveGroup = ast.value.groups.find((group) => group.children.length) || ast.value.groups[0]
  const activeGroupId = ref(initialActiveGroup?.id || '')
  const activePairId = ref('')
  const bracketMenuPairId = ref('')
  const bracketMenuGroupId = ref('')
  const editorConditionId = ref('')
  const lastSelectedConditionId = ref('')
  const dirty = ref(false)
  const lastMessage = ref('')

  const markDirty = () => {
    dirty.value = true
  }

  const reset = (next?: TagFilterExpressionV1) => {
    // 先归一化到局部变量再写入 model：defineModel 的 props 回写是异步的，
    // 若设置后立刻读 ast.value，可能仍是旧值，导致 activeGroupId 停留在已失效的组 id。
    const cloned = cloneExpression(next || createEmptyExpression())
    if (!cloned.groups.length) cloned.groups.push(createEmptyGroup())
    const source = coalesceExpression(cloned)
    ast.value = source
    selectedIds.value = new Set()
    activeGroupId.value =
      (source.groups.find((group) => group.children.length) || source.groups[0])?.id || ''
    activePairId.value = ''
    bracketMenuPairId.value = ''
    bracketMenuGroupId.value = ''
    editorConditionId.value = ''
    lastSelectedConditionId.value = ''
    dirty.value = false
    lastMessage.value = ''
  }

  const locateGroup = (groupId: string): GroupLocation | undefined => {
    let found: GroupLocation | undefined
    const visit = (
      group: TagGroupNode,
      parent: TagGroupNode | undefined,
      index: number,
      depth: number
    ) => {
      if (found) return
      if (group.id === groupId) {
        found = { group, parent, index, depth }
        return
      }
      group.children.forEach((child, childIndex) => {
        if (isGroup(child)) visit(child, group, childIndex, depth + 1)
      })
    }
    ast.value.groups.forEach((group, index) => visit(group, undefined, index, 1))
    return found
  }

  const locateCondition = (conditionId: string): ConditionLocation | undefined => {
    let found: ConditionLocation | undefined
    const visit = (group: TagGroupNode, depth: number) => {
      if (found) return
      for (let index = 0; index < group.children.length; index += 1) {
        const child = group.children[index]
        if (isCondition(child) && child.id === conditionId) {
          found = { condition: child, group, index, depth }
          return
        }
        if (isGroup(child)) visit(child, depth + 1)
      }
    }
    ast.value.groups.forEach((group) => visit(group, 1))
    return found
  }

  const allConditions = computed<TagConditionNode[]>(() => {
    const result: TagConditionNode[] = []
    walkConditions(ast.value, (condition) => result.push(condition))
    return result
  })

  const conditionCount = computed(() => allConditions.value.length)
  const groupCount = computed(() => ast.value.groups.length)
  const hasContent = computed(() => conditionCount.value > 0)

  const chips = computed(() => toChips(ast.value))

  /**
   * 原始 AST 中每个 group id 归属的顶层组 id。
   * normalize 会把单子组提升成顶层组，token.groupId 可能是被提升的子组 id；
   * 这里沿原始树回溯，保证 chip 仍落到它对应的组卡上。
   */
  const topGroupByGroupId = computed<Map<string, string>>(() => {
    const map = new Map<string, string>()
    const visit = (group: TagGroupNode, topGroupId: string) => {
      map.set(group.id, topGroupId)
      group.children.forEach((child) => {
        if (child.type === 'group') visit(child, topGroupId)
      })
    }
    ast.value.groups.forEach((group) => visit(group, group.id))
    return map
  })

  /**
   * 按顶层组分段；组间 logic token 由组间 chip 单独渲染，不进组内 chip 行。
   * 这里只认 toChips 显式标记的 topRelation，不再用 depth/groupId 猜边界。
   */
  const chipsByTopGroup = computed<Map<string, ChipToken[]>>(() => {
    const map = new Map<string, ChipToken[]>()
    ast.value.groups.forEach((group) => map.set(group.id, []))
    const fallbackTopGroupId = ast.value.groups[0]?.id || ''
    chips.value.forEach((token) => {
      if (token.kind === 'logic' && token.topRelation) return
      const owner =
        (token.groupId && topGroupByGroupId.value.get(token.groupId)) || fallbackTopGroupId
      map.get(owner)?.push(token)
    })
    return map
  })

  const pairNumbers = computed(() => {
    const map = new Map<string, number>()
    let index = 0
    chips.value.forEach((token) => {
      if (token.kind === 'paren-open' && token.pairId && !map.has(token.pairId)) {
        index += 1
        map.set(token.pairId, index)
      }
    })
    return map
  })

  const validation = computed(() => validate(pruneEmptyForValidation(ast.value)))

  const groupValidation = computed(() => {
    const map = new Map<string, { errors: string[]; warnings: string[] }>()
    const clone = pruneEmptyForValidation(ast.value)
    clone.groups.forEach((group) => {
      const single = cloneExpression({ version: 1, groups: [group] })
      if (single.groups[0]) delete single.groups[0].relationToPrevious
      const result = validate(single)
      map.set(group.id, { errors: result.errors, warnings: result.warnings })
    })
    ast.value.groups.forEach((group) => {
      if (!map.has(group.id)) map.set(group.id, { errors: [], warnings: [] })
    })
    return map
  })

  const groupErrors = (groupId: string) => groupValidation.value.get(groupId)?.errors || []

  /**
   * 当前编辑组：activeGroupId 指向的组（可能是嵌套子组）；失效/为空时回退第一个顶层组。
   * 左树勾选态与取消勾选都只以该组子树为作用域，不再反映全量 AST。
   */
  const activeGroup = computed<TagGroupNode | undefined>(() => {
    if (activeGroupId.value) {
      const located = locateGroup(activeGroupId.value)
      if (located) return located.group
    }
    return ast.value.groups[0]
  })

  const treeSelection = computed<TagTreeSelectionItem[]>(() => {
    const result: TagTreeSelectionItem[] = []
    const group = activeGroup.value
    if (!group) return result
    subtreeConditions(group).forEach((condition) => {
      if (!condition.tagPath && !condition.field) return
      if (condition.operator === 'EXISTS' || condition.value === null) return
      const push = (value: string | number | boolean) => {
        result.push({
          tagPath: condition.tagPath,
          field: condition.field,
          value
        })
      }
      if (condition.operator === 'BETWEEN' || condition.operator === 'NOT_BETWEEN') {
        const range = asRange(condition.value)
        if (typeof range.min === 'number') push(range.min)
        if (typeof range.max === 'number') push(range.max)
        return
      }
      if (Array.isArray(condition.value)) {
        condition.value.forEach((value) => {
          if (value !== '' && value !== null && value !== undefined) push(value)
        })
        return
      }
      if (
        typeof condition.value === 'string' ||
        typeof condition.value === 'number' ||
        typeof condition.value === 'boolean'
      ) {
        push(condition.value)
      }
    })
    return result
  })

  const setActiveGroup = (groupId: string) => {
    activeGroupId.value = groupId
  }

  const openEditor = (conditionId: string) => {
    const location = locateCondition(conditionId)
    if (!location) return
    editorConditionId.value = conditionId
    activeGroupId.value = location.group.id
    bracketMenuPairId.value = ''
    bracketMenuGroupId.value = ''
  }

  const closeEditor = () => {
    editorConditionId.value = ''
  }

  const toggleSelection = (
    conditionId: string,
    modifiers?: { shiftKey?: boolean }
  ) => {
    const location = locateCondition(conditionId)
    if (!location) return
    const next = new Set(selectedIds.value)
    if (modifiers?.shiftKey && lastSelectedConditionId.value) {
      const anchor = locateCondition(lastSelectedConditionId.value)
      if (anchor && anchor.group === location.group) {
        const start = Math.min(anchor.index, location.index)
        const end = Math.max(anchor.index, location.index)
        for (let index = start; index <= end; index += 1) {
          const child = location.group.children[index]
          if (isCondition(child)) next.add(child.id)
        }
        selectedIds.value = next
        return
      }
    }
    if (next.has(conditionId)) next.delete(conditionId)
    else next.add(conditionId)
    selectedIds.value = next
    lastSelectedConditionId.value = conditionId
  }

  const clearSelection = () => {
    selectedIds.value = new Set()
    lastSelectedConditionId.value = ''
  }

  /** 合并会移除被并掉的兄弟条件，勾选态必须同步剔除失效 id（「已选 N」不能虚高）。 */
  const pruneSelection = () => {
    if (!selectedIds.value.size) return
    const next = new Set<string>()
    selectedIds.value.forEach((id) => {
      if (locateCondition(id)) next.add(id)
    })
    if (next.size !== selectedIds.value.size) selectedIds.value = next
  }

  const isSelected = (conditionId: string) => selectedIds.value.has(conditionId)

  const clearMixedFlag = (group: TagGroupNode) => {
    const legacy = group as TagGroupNode & { mixed?: boolean; relations?: unknown[] }
    delete legacy.mixed
    delete legacy.relations
  }

  const setGroupOp = (groupId: string, op: 'AND' | 'OR') => {
    const location = locateGroup(groupId)
    if (!location) return
    // 组内关系固定为「且」；历史数据里的 OR 组也在这里被收敛回 AND。
    if (op !== 'AND') return
    if (location.group.op === 'AND') return
    location.group.op = 'AND'
    clearMixedFlag(location.group)
    markDirty()
  }

  const toggleGroupOp = (groupId: string) => {
    const location = locateGroup(groupId)
    if (!location) return false
    if (!canToggleGroupOp(location.group)) return false
    setGroupOp(groupId, location.group.op === 'AND' ? 'OR' : 'AND')
    return true
  }

  const setTopRelation = (groupId: string, relation: 'AND' | 'OR') => {
    const index = ast.value.groups.findIndex((group) => group.id === groupId)
    if (index <= 0) return
    ast.value.groups[index].relationToPrevious = relation
    markDirty()
  }

  const addGroup = () => {
    if (ast.value.groups.length >= TAG_EXPRESSION_MAX_GROUPS) {
      lastMessage.value = `最多 ${TAG_EXPRESSION_MAX_GROUPS} 个条件组`
      return lastMessage.value
    }
    const last = ast.value.groups[ast.value.groups.length - 1]
    const group = createEmptyGroup()
    group.relationToPrevious = last?.relationToPrevious || 'OR'
    ast.value.groups.push(group)
    activeGroupId.value = group.id
    markDirty()
    return ''
  }

  const reidGroup = (group: TagGroupNode): TagGroupNode => ({
    ...group,
    id: nextId('g'),
    children: group.children.map((child) =>
      isGroup(child)
        ? reidGroup(child)
        : { ...(JSON.parse(JSON.stringify(child)) as TagConditionNode), id: nextId('c') }
    )
  })

  const copyGroup = (groupId: string) => {
    if (ast.value.groups.length >= TAG_EXPRESSION_MAX_GROUPS) {
      lastMessage.value = `最多 ${TAG_EXPRESSION_MAX_GROUPS} 个条件组`
      return lastMessage.value
    }
    const index = ast.value.groups.findIndex((group) => group.id === groupId)
    if (index < 0) return ''
    const source = ast.value.groups[index]
    const copy = reidGroup(source)
    copy.relationToPrevious = source.relationToPrevious || 'OR'
    ast.value.groups.splice(index + 1, 0, copy)
    activeGroupId.value = copy.id
    closeEditor()
    markDirty()
    return ''
  }

  const deleteGroup = (groupId: string) => {
    if (ast.value.groups.length <= 1) {
      lastMessage.value = '至少保留一个条件组'
      return lastMessage.value
    }
    const index = ast.value.groups.findIndex((group) => group.id === groupId)
    if (index < 0) return ''
    ast.value.groups.splice(index, 1)
    if (activeGroupId.value === groupId) {
      activeGroupId.value = ast.value.groups[Math.max(0, index - 1)]?.id || ''
    }
    closeEditor()
    activePairId.value = ''
    bracketMenuPairId.value = ''
    bracketMenuGroupId.value = ''
    markDirty()
    return ''
  }

  const removeCondition = (conditionId: string) => {
    const location = locateCondition(conditionId)
    if (!location) return
    location.group.children.splice(location.index, 1)
    const next = new Set(selectedIds.value)
    next.delete(conditionId)
    selectedIds.value = next
    if (editorConditionId.value === conditionId) closeEditor()
    markDirty()
  }

  const moveCondition = (conditionId: string, delta: number) => {
    const location = locateCondition(conditionId)
    if (!location) return
    const targetIndex = location.index + delta
    if (targetIndex < 0 || targetIndex >= location.group.children.length) return
    const target = location.group.children[targetIndex]
    if (!isCondition(target)) return
    location.group.children[targetIndex] = location.condition
    location.group.children[location.index] = target
    markDirty()
  }

  const addConditionFromTree = (payload: TagTreePickPayload) => {
    let group = locateGroup(activeGroupId.value)?.group || ast.value.groups[0]
    if (!group) {
      group = createEmptyGroup()
      ast.value.groups.push(group)
    }

    // 当前组是顶层汇总组且自身没有该标签时，若该标签只存在于一个子组，
    // 就落到那个子组去合并，避免在顶层另起一条同名条件、破坏已有的 IN。
    const active = group
    const hasDirect = active.children.some(
      (child) => isCondition(child) && child.tagPath === payload.tagPath
    )
    if (!hasDirect && ast.value.groups.some((item) => item.id === active.id)) {
      const candidates = findGroupsWithDirectTag(active, payload.tagPath)
      if (candidates.length === 1) group = candidates[0]
    }
    activeGroupId.value = group.id
    const value = normalizeTreeValue(payload)
    // 同组同 tagPath 的第 2 个值起合并进同一条条件（IN / IN_ALL），不新增条件。
    const merged = mergeValuesIntoCondition(group, payload.tagPath, value)
    if (merged) {
      if (merged.duplicate) {
        if (merged.changed) {
          pruneSelection()
          if (editorConditionId.value && !locateCondition(editorConditionId.value)) closeEditor()
          markDirty()
        }
        selectedIds.value = new Set([merged.condition.id])
        return { conditionId: merged.condition.id, duplicate: true }
      }
      if (merged.changed) {
        pruneSelection()
        if (editorConditionId.value && !locateCondition(editorConditionId.value)) closeEditor()
        markDirty()
      }
      return { conditionId: merged.condition.id, duplicate: false }
    }
    if (conditionCount.value >= TAG_EXPRESSION_MAX_CONDITIONS) {
      lastMessage.value = `单个查询最多 ${TAG_EXPRESSION_MAX_CONDITIONS} 个标签条件`
      return { conditionId: '', duplicate: false, blocked: true }
    }
    const condition: TagConditionNode = {
      type: 'condition',
      id: nextId('c'),
      categoryCode: payload.categoryCode,
      tagPath: payload.tagPath,
      field: payload.field,
      fieldName: payload.fieldName,
      tagType: payload.tagType,
      operator: 'EQ',
      value,
      source: 'TREE'
    }
    if (payload.categoryName) condition.categoryName = payload.categoryName
    group.children.push(condition)
    markDirty()
    return { conditionId: condition.id, duplicate: false }
  }

  const unpickFromTree = (payload: TagTreeUnpickPayload) => {
    const group = activeGroup.value
    if (!group) return false
    // 只收敛到当前编辑组子树：其它组里的同名条件必须保持原样。
    const result = removeValueFromCondition(group, payload.tagPath, payload.value, payload.field)
    if (result.changed) markDirty()
    return result.changed
  }

  const operatorOptions = (condition?: TagConditionNode | null) =>
    condition
      ? editableOperatorsForTagType(condition.tagType).map((operator) => ({
          value: operator,
          label: TAG_OPERATOR_LABELS[operator]
        }))
      : []

  const operatorText = (operator: TagFilterOperator) =>
    TAG_OPERATOR_LABELS[operator] || operator

  const isCollectionOperator = (operator: TagFilterOperator) =>
    COLLECTION_OPERATORS.includes(operator)

  const isRangeOperator = (operator: TagFilterOperator) =>
    RANGE_OPERATORS.includes(operator)

  const getScalarValue = (condition: TagConditionNode): string | number | undefined => {
    if (typeof condition.value === 'string' || typeof condition.value === 'number') {
      return condition.value
    }
    if (Array.isArray(condition.value)) return condition.value[0]
    return undefined
  }

  const getCollectionValue = (condition: TagConditionNode): Array<string | number> =>
    arrayify(condition.value)

  const setScalarValue = (condition: TagConditionNode, value: string | number | undefined) => {
    condition.value = value === undefined || value === '' ? null : value
    markDirty()
  }

  const setCollectionValue = (condition: TagConditionNode, value: Array<string | number>) => {
    condition.value = asAstArray(value)
    markDirty()
  }

  const getRangeValue = (condition: TagConditionNode) => asRange(condition.value)

  const setRangeBoundary = (
    condition: TagConditionNode,
    key: 'min' | 'max',
    value: number | undefined
  ) => {
    const range = asRange(condition.value)
    condition.value = {
      ...emptyRange(),
      ...range,
      [key]: value
    } as NumericRange
    markDirty()
  }

  const setRangeInclusive = (
    condition: TagConditionNode,
    key: 'minInclusive' | 'maxInclusive',
    value: boolean
  ) => {
    const range = asRange(condition.value)
    condition.value = {
      ...emptyRange(),
      ...range,
      [key]: value
    } as NumericRange
    markDirty()
  }

  const changeOperator = (condition: TagConditionNode, next: TagFilterOperator) => {
    if (!operatorsForTagType(condition.tagType).includes(next)) return
    const previous = condition.operator
    condition.operator = next
    if (isRangeOperator(next)) {
      if (!isRangeOperator(previous)) {
        const raw = condition.value
        const scalar =
          typeof raw === 'number'
            ? raw
            : Array.isArray(raw) && typeof raw[0] === 'number'
              ? raw[0]
              : undefined
        condition.value = {
          ...emptyRange(),
          min: scalar
        } as NumericRange
      }
      markDirty()
      return
    }
    if (isRangeOperator(previous)) {
      const range = asRange(condition.value)
      condition.value =
        typeof range.min === 'number' ? range.min : typeof range.max === 'number' ? range.max : null
    }
    if (condition.tagType === 'ENUM' || condition.tagType === 'STRING') {
      if (isCollectionOperator(next)) {
        condition.value = asAstArray(arrayify(condition.value))
      } else {
        condition.value = arrayify(condition.value)[0] ?? ''
      }
    } else if (condition.tagType === 'NUMBER' || condition.tagType === 'TIMESTAMP') {
      if (isCollectionOperator(next)) {
        condition.value = arrayify(condition.value).map((item) => Number(item)).filter(Number.isFinite)
      } else if (typeof condition.value !== 'number') {
        const values = arrayify(condition.value)
        condition.value = values.length ? Number(values[0]) : null
      }
    } else if (condition.tagType === 'BOOLEAN') {
      if (typeof condition.value !== 'boolean') condition.value = false
    }
    markDirty()
  }

  const depthOfGroup = (groupId: string) => locateGroup(groupId)?.depth || 1

  const deepestChildDepth = (group: TagGroupNode, depth = 1): number => {
    let max = depth
    group.children.forEach((child) => {
      if (isGroup(child)) max = Math.max(max, deepestChildDepth(child, depth + 1))
    })
    return max
  }

  const wrapChildren = (group: TagGroupNode, children: TagFilterNode[]) => {
    const nested: TagGroupNode = {
      type: 'group',
      id: nextId('g'),
      op: group.op,
      children
    }
    return nested
  }

  const addBracket = () => {
    const selectedLocations = [...selectedIds.value]
      .map((id) => locateCondition(id))
      .filter((location): location is ConditionLocation => !!location)
    if (selectedLocations.length) {
      const group = selectedLocations[0].group
      const legacyGroup = group as TagGroupNode & { mixed?: boolean; relations?: unknown[] }
      if (legacyGroup.mixed || Array.isArray(legacyGroup.relations)) {
        return '当前组同层关系已混用，请先一键加括号修复'
      }
      if (selectedLocations.some((location) => location.group.id !== group.id)) {
        return '请选择同一组内的相邻条件'
      }
      const indexes = selectedLocations.map((location) => location.index).sort((a, b) => a - b)
      for (let index = 1; index < indexes.length; index += 1) {
        if (indexes[index] !== indexes[index - 1] + 1) {
          return '请选择同一组内连续的条件'
        }
      }
      const depth = depthOfGroup(group.id) + 1
      if (depth > TAG_EXPRESSION_MAX_DEPTH) {
        return `最多 ${TAG_EXPRESSION_MAX_DEPTH} 层括号，当前已到上限`
      }
      const removed = group.children.splice(indexes[0], indexes.length)
      group.children.splice(indexes[0], 0, wrapChildren(group, removed))
      clearSelection()
      markDirty()
      return ''
    }

    const target = locateGroup(activeGroupId.value)?.group || ast.value.groups[0]
    if (!target) return '当前没有可加括号的条件组'
    if (!target.children.length) return '当前组还没有条件，无法加括号'
    const legacyTarget = target as TagGroupNode & { mixed?: boolean; relations?: unknown[] }
    if (legacyTarget.mixed || Array.isArray(legacyTarget.relations)) {
      return '当前组同层关系已混用，请先一键加括号修复'
    }
    const groupDepth = depthOfGroup(target.id)
    const resultingDepth = groupDepth + 1 + (deepestChildDepth(target) - 1)
    if (groupDepth + 1 > TAG_EXPRESSION_MAX_DEPTH || resultingDepth > TAG_EXPRESSION_MAX_DEPTH) {
      return `最多 ${TAG_EXPRESSION_MAX_DEPTH} 层括号，再加会超过上限`
    }
    const children = target.children
    target.children = [wrapChildren(target, children)]
    closeEditor()
    markDirty()
    return ''
  }

  const unwrapGroup = (groupId: string) => {
    const location = locateGroup(groupId)
    if (!location || !location.parent) return '顶层条件组没有可解开的括号'
    const parent = location.parent
    const promoted = location.group.children
    parent.children.splice(location.index, 1, ...promoted)
    if (location.group.op !== parent.op && promoted.length > 1) {
      const relations: Array<'AND' | 'OR'> = []
      for (let index = 1; index < parent.children.length; index += 1) {
        const insidePromoted =
          index > location.index && index < location.index + promoted.length
        relations.push(insidePromoted ? location.group.op : parent.op)
      }
      const legacy = parent as TagGroupNode & { mixed?: boolean; relations?: Array<'AND' | 'OR'> }
      legacy.mixed = true
      legacy.relations = relations
    }
    activePairId.value = ''
    bracketMenuPairId.value = ''
    bracketMenuGroupId.value = ''
    closeEditor()
    markDirty()
    return ''
  }

  const deleteNestedGroup = (groupId: string) => {
    const location = locateGroup(groupId)
    if (!location || !location.parent) return '请使用组卡上的「删除此组」'
    location.parent.children.splice(location.index, 1)
    activePairId.value = ''
    bracketMenuPairId.value = ''
    bracketMenuGroupId.value = ''
    markDirty()
    return ''
  }

  const getGroupRelations = (group: TagGroupNode): Array<'AND' | 'OR'> => {
    const legacy = group as TagGroupNode & { relations?: Array<'AND' | 'OR'> }
    if (Array.isArray(legacy.relations)) return legacy.relations
    const relations: Array<'AND' | 'OR'> = []
    for (let index = 1; index < group.children.length; index += 1) {
      const child = group.children[index]
      relations.push(isGroup(child) && child.relationToPrevious ? child.relationToPrevious : group.op)
    }
    return relations
  }

  /** 一键加括号：按当前同层关系做左结合嵌套，修复混用。 */
  const fixMixed = (groupId?: string) => {
    // 顶层组间混用：把顶层组按 relationToPrevious 左结合包成一个表达式，
    // 这样 (A 且 B) 或 C 通过括号明确，而不是只改某一组内部关系。
    const topRelations = ast.value.groups
      .slice(1)
      .map((group) => group.relationToPrevious || 'OR')
    if (new Set(topRelations).size > 1) {
      const existingDepth = maxExpressionDepth({ version: 1, groups: ast.value.groups })
      const resultingDepth = topRelations.length + existingDepth
      if (resultingDepth > TAG_EXPRESSION_MAX_DEPTH) {
        return `按原关系拆分会超过 ${TAG_EXPRESSION_MAX_DEPTH} 层，请手动分组`
      }
      let node: TagFilterNode = ast.value.groups[0]
      for (let index = 1; index < ast.value.groups.length; index += 1) {
        node = {
          type: 'group',
          id: nextId('g'),
          op: topRelations[index - 1],
          children: [node, ast.value.groups[index]]
        }
      }
      ast.value.groups = [node]
      markDirty()
      return ''
    }

    const id = groupId || validation.value.mixedGroups[0]
    if (!id) return ''
    const location = locateGroup(id)
    if (!location) return ''
    const group = location.group
    const relations = getGroupRelations(group)
    if (group.children.length < 2) {
      clearMixedFlag(group)
      markDirty()
      return ''
    }
    if (location.depth + group.children.length - 1 > TAG_EXPRESSION_MAX_DEPTH) {
      return `按原关系拆分会超过 ${TAG_EXPRESSION_MAX_DEPTH} 层，请手动分组`
    }
    let node: TagFilterNode = group.children[0]
    for (let index = 1; index < group.children.length; index += 1) {
      node = {
        type: 'group',
        id: nextId('g'),
        op: relations[index - 1] || group.op,
        children: [node, group.children[index]]
      }
    }
    group.children = [node]
    clearMixedFlag(group)
    markDirty()
    return ''
  }

  const clear = () => {
    reset(createEmptyExpression())
    dirty.value = true
  }

  const buildApplyPayload = ():
    | { ok: true; groups: TagGroupDraft[]; empty: boolean }
    | { ok: false; reason: string } => {
    const result = validation.value
    if (!result.ok) {
      return { ok: false, reason: result.errors[0] || '条件校验未通过' }
    }
    const normalized = normalize(ast.value)
    if (!countExpressionConditions(normalized)) return { ok: true, groups: [], empty: true }
    // 先执行 nested 编译确认 AST 可安全编译；但旧版弹窗对外 emit 的仍是 TagGroupDraft[]，
    // 父组件 DataSearchPage 会用 serializeTagGroups 生成单层 ClipConditionGroup[]。
    // 因此实际下发走 legacy-flat 适配器；无法扁平化/无法无损还原时明确返回原因，不静默丢条件。
    compileNested(normalized)
    const adapted = expressionToTagGroups(normalized)
    if (!adapted.ok) return { ok: false, reason: adapted.reason }
    return { ok: true, groups: adapted.groups, empty: false }
  }

  return {
    ast,
    selectedIds,
    activeGroupId,
    activePairId,
    bracketMenuPairId,
    bracketMenuGroupId,
    editorConditionId,
    dirty,
    lastMessage,
    allConditions,
    conditionCount,
    groupCount,
    hasContent,
    chips,
    chipsByTopGroup,
    pairNumbers,
    validation,
    groupValidation,
    groupErrors,
    treeSelection,
    reset,
    markDirty,
    locateGroup,
    locateCondition,
    setActiveGroup,
    openEditor,
    closeEditor,
    toggleSelection,
    clearSelection,
    isSelected,
    setGroupOp,
    toggleGroupOp,
    setTopRelation,
    addGroup,
    copyGroup,
    deleteGroup,
    removeCondition,
    moveCondition,
    addConditionFromTree,
    unpickFromTree,
    operatorOptions,
    operatorText,
    isCollectionOperator,
    isRangeOperator,
    getScalarValue,
    getCollectionValue,
    setScalarValue,
    setCollectionValue,
    getRangeValue,
    setRangeBoundary,
    setRangeInclusive,
    changeOperator,
    addBracket,
    unwrapGroup,
    deleteNestedGroup,
    fixMixed,
    clear,
    buildApplyPayload
  }
}
