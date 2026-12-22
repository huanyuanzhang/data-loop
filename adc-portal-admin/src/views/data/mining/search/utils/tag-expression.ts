/**
 * 标签筛选表达式（Tag Filter Expression）AST 与编译器。
 *
 * 设计约束（与 docs/features/data-mining-search/tag-filter-explore.md §3.3 / §3.5 / §3.7 对齐）：
 * - 组是 n 叉、同层同运算符；括号只由 TagGroupNode 的嵌套结构生成，不保存括号字符串。
 * - 本文件是纯 TS 模块，零内部依赖，可直接用 `node xxx.ts` 执行（Node 22 类型擦除）。
 * - 不修改 src/components/TagFilter/tag-filter.ts，也不依赖其运行时。
 *
 * 与旧序列化行为的对齐：
 * - 旧 `serializeTagGroups` 把 `BETWEEN` 的 NumericRange 对象直接放进 `ClipCondition.value`，
 *   因为 `src/api/data/slice/index.ts` 的 `ClipCondition` 只有 `value: unknown`，没有独立的
 *   min/max/value2 字段。本文件沿用这个既有约定，保证 `compileLegacyFlat` 的请求形状与旧数据
 *   一致，并完整保留 minInclusive / maxInclusive。`ClipCond` 预留了可选 `value2`，但当前不写入，
 *   避免同一区间出现两份互相矛盾的来源。
 */

export type TagFilterOperator =
  | 'EQ'
  | 'NE'
  | 'IN'
  | 'NOT_IN'
  | 'IN_ALL'
  | 'GT'
  | 'GTE'
  | 'LT'
  | 'LTE'
  | 'BETWEEN'
  | 'NOT_BETWEEN'
  | 'LIKE'
  | 'EXISTS'

export type TagFilterType = 'ENUM' | 'NUMBER' | 'BOOLEAN' | 'STRING' | 'TIMESTAMP'

export interface NumericRange {
  min: number
  max: number
  minInclusive: boolean
  maxInclusive: boolean
}

export interface TagGroupNode {
  type: 'group'
  id: string
  op: 'AND' | 'OR'
  /**
   * 仅顶层组使用：与前一组的关系；第一组不填。
   * 嵌套组的关系由父组 op 决定，子组上的该字段会被 normalize 清除。
   */
  relationToPrevious?: 'AND' | 'OR'
  /** 预留给未来组级取反；v1 不暴露，validate 只给 warning。 */
  not?: boolean
  children: TagFilterNode[]
}

export interface TagConditionNode {
  type: 'condition'
  id: string
  categoryCode: string
  categoryName?: string
  tagPath: string
  field: string
  fieldName: string
  tagType: TagFilterType
  operator: TagFilterOperator
  value: string | number | boolean | string[] | number[] | NumericRange | null
  valueUnit?: string
  source?: 'TREE' | 'MANUAL' | 'LEGACY'
}

export type TagFilterNode = TagGroupNode | TagConditionNode

export interface TagFilterExpressionV1 {
  version: 1
  groups: TagGroupNode[]
}

/* -------------------------------------------------------------------------- */
/* 后端请求结构等价类型（与 src/api/data/slice/index.ts 字段同名、类型兼容）      */
/* -------------------------------------------------------------------------- */

/** 与 ClipOperator 等价；额外保留 NE / NOT_BETWEEN 以表达 nested 模式下的叶子运算符。 */
export type ClipOperator =
  | 'EQ'
  | 'IN'
  | 'IN_ALL'
  | 'NOT_IN'
  | 'GT'
  | 'LT'
  | 'GTE'
  | 'LTE'
  | 'LIKE'
  | 'BETWEEN'
  | 'EXISTS'
  | 'CONTAINS'

export type ClipValueType = 'STRING' | 'INT' | 'NUMBER' | 'BOOLEAN' | 'TIMESTAMP'

export interface ClipCond {
  categoryCode?: string
  tagPath?: string
  field?: string
  /** ClipCondition 没有 NE / NOT_BETWEEN，nested 模式按 AST 原样输出，legacy 模式会映射或拒绝。 */
  operator?: ClipOperator | 'NE' | 'NOT_BETWEEN'
  /** BETWEEN / NOT_BETWEEN 时放 NumericRange 对象，与旧 serializeTagGroups 保持一致。 */
  value?: unknown
  /** 预留给后端未来按 value + value2 读取区间；当前不写入，权威区间在 value。 */
  value2?: unknown
  valueType?: ClipValueType
}

export interface ClipGroup {
  logic: 'AND' | 'OR'
  joiner?: 'AND' | 'OR'
  conditions: ClipCond[]
  children: ClipGroup[]
}

/* -------------------------------------------------------------------------- */
/* 运算符矩阵                                                                  */
/* -------------------------------------------------------------------------- */

export const OPERATORS_BY_TYPE: Record<TagFilterType, TagFilterOperator[]> = {
  ENUM: ['EQ', 'NE', 'IN', 'NOT_IN', 'IN_ALL', 'EXISTS'],
  NUMBER: ['EQ', 'NE', 'GT', 'GTE', 'LT', 'LTE', 'BETWEEN', 'NOT_BETWEEN', 'EXISTS'],
  BOOLEAN: ['EQ', 'NE', 'EXISTS'],
  STRING: ['EQ', 'NE', 'LIKE', 'IN', 'NOT_IN', 'EXISTS'],
  TIMESTAMP: ['EQ', 'GT', 'GTE', 'LT', 'LTE', 'BETWEEN', 'EXISTS']
}

export function operatorsForTagType(t: TagFilterType): TagFilterOperator[] {
  return [...(OPERATORS_BY_TYPE[t] || [])]
}

/**
 * 编辑条件浮层的运算符矩阵：
 * - ENUM（枚举值）只保留「或 / 且」两态，映射 IN（属于任一）/ IN_ALL（包含全部），
 *   也就是原版条件组弹窗的 或/且；EQ / NE / NOT_IN / EXISTS 不再提供编辑入口。
 * - 其余类型（NUMBER / TIMESTAMP / BOOLEAN / STRING）保持 operatorsForTagType 原样，
 *   数值比较、区间、文本包含等编辑器不动。
 *
 * 注意：validate 与 compile 始终使用完整的 OPERATORS_BY_TYPE。旧任务回填的 ENUM
 * 旧运算符必须能够被校验、编译和原样渲染（chip 文案、提示行保留可读），
 * 不能因为编辑器收窄选项就把旧数据判成非法或静默改写。
 */
export const ENUM_TOGGLE_OPERATORS: TagFilterOperator[] = ['IN', 'IN_ALL']

export function editableOperatorsForTagType(t: TagFilterType): TagFilterOperator[] {
  if (t === 'ENUM') return [...ENUM_TOGGLE_OPERATORS]
  return operatorsForTagType(t)
}

/* -------------------------------------------------------------------------- */
/* 内部工具                                                                    */
/* -------------------------------------------------------------------------- */

let sequence = 0
const nextId = (prefix: 'g' | 'c') => `${prefix}-auto-${++sequence}`

const isGroup = (node: TagFilterNode | null | undefined): node is TagGroupNode =>
  !!node && node.type === 'group'

const isCondition = (node: TagFilterNode | null | undefined): node is TagConditionNode =>
  !!node && node.type === 'condition'

function cloneValue(value: TagConditionNode['value']): TagConditionNode['value'] {
  if (Array.isArray(value)) return [...value] as string[] | number[]
  if (value && typeof value === 'object') return { ...(value as NumericRange) }
  return value
}

function cloneUnknown<T>(value: T): T {
  if (Array.isArray(value)) return value.map((item) => cloneUnknown(item)) as unknown as T
  if (value && typeof value === 'object') return { ...(value as Record<string, unknown>) } as T
  return value
}

const relationLabel = (relation: 'AND' | 'OR') => (relation === 'AND' ? '且' : '或')

const mapValueType = (tagType: TagFilterType): ClipValueType => {
  if (tagType === 'NUMBER') return 'NUMBER'
  if (tagType === 'BOOLEAN') return 'BOOLEAN'
  if (tagType === 'TIMESTAMP') return 'TIMESTAMP'
  return 'STRING'
}

/* -------------------------------------------------------------------------- */
/* normalize                                                                   */
/* -------------------------------------------------------------------------- */

function normalizeCondition(condition: TagConditionNode): TagConditionNode {
  const node: TagConditionNode = {
    type: 'condition',
    id: typeof condition.id === 'string' && condition.id ? condition.id : nextId('c'),
    categoryCode: typeof condition.categoryCode === 'string' ? condition.categoryCode : '',
    tagPath: typeof condition.tagPath === 'string' ? condition.tagPath : '',
    field: typeof condition.field === 'string' ? condition.field : '',
    fieldName:
      typeof condition.fieldName === 'string' && condition.fieldName
        ? condition.fieldName
        : typeof condition.field === 'string'
          ? condition.field
          : '',
    // 保留原始 tagType / operator：normalize 不静默修复非法值，交给 validate 报告。
    tagType: condition.tagType,
    operator: condition.operator,
    value: cloneValue(condition.value)
  }
  if (typeof condition.categoryName === 'string' && condition.categoryName) {
    node.categoryName = condition.categoryName
  }
  if (typeof condition.valueUnit === 'string' && condition.valueUnit) {
    node.valueUnit = condition.valueUnit
  }
  if (
    condition.source === 'TREE' ||
    condition.source === 'MANUAL' ||
    condition.source === 'LEGACY'
  ) {
    node.source = condition.source
  }
  return node
}

/**
 * 递归规范化一个组。
 * - 非顶层组：空组返回 null；只含 1 个 child 时直接返回该 child（单子组 / 单条件组塌陷）。
 * - 顶层组：保留组卡；单子组在 normalize() 里再做一次提升。
 * - 嵌套组不使用 relationToPrevious（父组 op 决定），这里不复制该字段。
 */
function normalizeGroup(group: TagGroupNode, isTop: boolean): TagFilterNode | null {
  const node: TagGroupNode = {
    type: 'group',
    id: typeof group.id === 'string' && group.id ? group.id : nextId('g'),
    op: group.op === 'OR' ? 'OR' : 'AND',
    children: []
  }
  if (group.not === true) node.not = true
  if (isTop && (group.relationToPrevious === 'AND' || group.relationToPrevious === 'OR')) {
    node.relationToPrevious = group.relationToPrevious
  }

  const children = Array.isArray(group.children) ? group.children : []
  for (const child of children) {
    if (isCondition(child)) {
      node.children.push(normalizeCondition(child))
      continue
    }
    if (!isGroup(child)) continue
    const next = normalizeGroup(child, false)
    if (!next) continue
    node.children.push(next)
  }

  if (!isTop) {
    if (node.children.length === 0) return null
    if (node.children.length === 1) return node.children[0]
  }
  return node
}

/**
 * 去空组、塌陷只含单个子组的组、单条件组塌陷成条件、补齐 id、清理未使用的 relationToPrevious。
 * 不修改入参，返回可安全序列化的新 AST。
 */
export function normalize(ast: TagFilterExpressionV1): TagFilterExpressionV1 {
  const source: TagFilterExpressionV1 =
    ast && Array.isArray(ast.groups) ? ast : { version: 1, groups: [] }
  const groups: TagGroupNode[] = []

  for (const raw of source.groups) {
    if (!isGroup(raw)) continue
    const next = normalizeGroup(raw, true)
    if (!next || !isGroup(next) || next.children.length === 0) continue

    // 顶层只含单个子组：把子组提升为顶层组，并承接原组的组间关系。
    if (next.children.length === 1 && isGroup(next.children[0])) {
      const only = next.children[0]
      if (next.relationToPrevious) only.relationToPrevious = next.relationToPrevious
      else delete only.relationToPrevious
      groups.push(only)
      continue
    }
    groups.push(next)
  }

  // 第一个顶层组不允许带 relationToPrevious。
  groups.forEach((group, index) => {
    if (index === 0) delete group.relationToPrevious
  })

  return { version: 1, groups }
}

/* -------------------------------------------------------------------------- */
/* coalesce：OR 组内同标签多值条件合并                                          */
/* -------------------------------------------------------------------------- */

/**
 * 允许参与同标签合并的运算符。
 *
 * 只有 EQ / IN 在 OR 组内与合并后的 IN 等价：
 * `A = 1 或 A = 2` ≡ `A IN [1, 2]`。
 * NE / NOT_IN / IN_ALL / BETWEEN 都不满足该等价关系，一律不参与。
 */
const COALESCE_OPERATORS: TagFilterOperator[] = ['EQ', 'IN']

const isCoalescibleCondition = (node: TagFilterNode): node is TagConditionNode =>
  isCondition(node) && COALESCE_OPERATORS.includes(node.operator)

const sameCoalesceValue = (left: unknown, right: unknown) => String(left) === String(right)

/** 合并后的值数组：按兄弟条件出现顺序去重，保留首次出现的类型与值。 */
function collectCoalesceValues(conditions: TagConditionNode[]): Array<string | number | boolean> {
  const values: Array<string | number | boolean> = []
  for (const condition of conditions) {
    for (const value of arrayify(condition.value)) {
      if (!values.some((existing) => sameCoalesceValue(existing, value))) values.push(value)
    }
  }
  return values
}

/**
 * 在**同一 children 列表**内合并同标签的 OR 兄弟条件（纯函数，不修改入参）。
 *
 * 规则：
 * - 仅当自身 `op === 'OR'` 时合并；AND 组内 `A=1 且 A=2` 与 `A IN [1,2]` 不等价，必须保持原样；
 * - 只合并 `tagPath` 相同且 operator ∈ {EQ, IN} 的直属兄弟条件；
 * - 值去重并保持出现顺序，合并结果放在第一个兄弟条件的位置，operator 固定为 IN；
 * - 子组递归处理，但只在各自 children 列表内合并，不跨层。
 */
export function coalesceGroup(group: TagGroupNode): TagGroupNode {
  if (!isGroup(group)) return group

  const sourceChildren = Array.isArray(group.children) ? group.children : []
  const children: TagFilterNode[] = sourceChildren.map((child) =>
    isGroup(child) ? coalesceGroup(child) : child
  )

  if (group.op !== 'OR') {
    return { ...group, children }
  }

  const siblingsByTagPath = new Map<string, TagConditionNode[]>()
  for (const child of children) {
    if (!isCoalescibleCondition(child)) continue
    const bucket = siblingsByTagPath.get(child.tagPath)
    if (bucket) bucket.push(child)
    else siblingsByTagPath.set(child.tagPath, [child])
  }

  // 用节点引用而不是 id 做身份：历史数据可能带重复 id，不能因此丢掉合并结果。
  const replacements = new Map<TagConditionNode, TagConditionNode>()
  const removed = new Set<TagConditionNode>()
  for (const siblings of siblingsByTagPath.values()) {
    if (siblings.length < 2) continue
    const values = collectCoalesceValues(siblings)
    // 空值属于非法数据，交给 validate 报告，不在这里制造一个空 IN。
    if (values.length === 0) continue
    const base = siblings[0]
    replacements.set(base, {
      ...base,
      operator: 'IN',
      value: asConditionValue(values)
    })
    siblings.slice(1).forEach((sibling) => removed.add(sibling))
  }

  if (replacements.size === 0) return { ...group, children }

  return {
    ...group,
    children: children.flatMap((child) => {
      if (isCondition(child) && removed.has(child)) return []
      const replacement = isCondition(child) ? replacements.get(child) : undefined
      return [replacement || child]
    })
  }
}

/**
 * 对整个表达式做载入期合并：逐组递归调用 coalesceGroup。
 *
 * 纯函数：不修改入参；空 groups / 非组节点按原样过滤，不做结构 normalize，
 * 因此不会删除空组或塌陷单子组，避免影响编辑态。
 */
export function coalesceExpression(ast: TagFilterExpressionV1): TagFilterExpressionV1 {
  const source: TagFilterExpressionV1 =
    ast && Array.isArray(ast.groups) ? ast : { version: 1, groups: [] }
  return {
    version: 1,
    groups: source.groups.filter(isGroup).map((group) => coalesceGroup(group))
  }
}

/* -------------------------------------------------------------------------- */
/* subtreeConditions                                                           */
/* -------------------------------------------------------------------------- */

/**
 * 递归收集一个组子树内的全部条件（含任意深度嵌套子组），按深度优先 + children 顺序返回。
 *
 * 纯函数：不修改入参，不返回组节点本身；空组返回空数组。
 * 用于把「当前编辑组」的作用域语义集中到一个可复用、可单测的入口，
 * 避免调用方各自遍历整棵表达式而把其它组也算进来。
 */
export function subtreeConditions(group: TagGroupNode): TagConditionNode[] {
  if (!isGroup(group)) return []
  const result: TagConditionNode[] = []
  const visit = (node: TagGroupNode) => {
    const children = Array.isArray(node.children) ? node.children : []
    for (const child of children) {
      if (isCondition(child)) {
        result.push(child)
      } else if (isGroup(child)) {
        visit(child)
      }
    }
  }
  visit(group)
  return result
}

/* -------------------------------------------------------------------------- */
/* 标签树勾选：同组同标签值合并 / 移除                                          */
/* -------------------------------------------------------------------------- */

/**
 * 同一组节点内，把标签树勾选的值合并进已有条件。
 *
 * 约束：
 * - 只在 `group.children` 的直属条件里按 `tagPath` 查找，不跨组、不跨嵌套子组；
 * - 第 2 个值起 operator 变 `IN`（原 `IN_ALL` / `NOT_IN` 保持不变），值数组追加；
 * - BOOLEAN 只有互斥两态，重复勾选同一值视为 duplicate，另一值直接替换；
 * - 找不到同 `tagPath` 的条件时返回 null，由调用方决定是否新建。
 *
 * 纯数据操作：直接修改传入的 group（与 Vue 响应式 AST 的使用方式一致），
 * 返回是否发生变化以及命中的条件，便于调用方更新选中态与 dirty 标记。
 */
export interface MergeValuesResult {
  condition: TagConditionNode
  changed: boolean
  duplicate: boolean
}

const MERGEABLE_OPERATOR_SET: TagFilterOperator[] = ['EQ', 'IN', 'NOT_IN', 'IN_ALL']

const asConditionValue = (values: Array<string | number | boolean>): TagConditionNode['value'] =>
  values as unknown as TagConditionNode['value']

export function mergeValuesIntoCondition(
  group: TagGroupNode,
  tagPath: string,
  value: string | number | boolean
): MergeValuesResult | null {
  if (!isGroup(group) || !tagPath) return null

  // OR 组：同标签可能已经有多条兄弟条件（历史数据/从 AND 切过来）。
  // 此时必须把它们和新值一起收敛成一条 IN；AND 组仍沿用下面的单条合并逻辑。
  if (group.op === 'OR') {
    const siblings = group.children.filter(
      (child): child is TagConditionNode =>
        isCondition(child) && child.tagPath === tagPath && COALESCE_OPERATORS.includes(child.operator)
    )
    if (siblings.length > 1) {
      const values = collectCoalesceValues(siblings)
      const duplicate = values.some((existing) => sameCoalesceValue(existing, value))
      if (!duplicate) values.push(value)
      const merged = siblings[0]
      merged.operator = 'IN'
      merged.value = asConditionValue(values)
      for (const sibling of siblings.slice(1)) {
        const index = group.children.indexOf(sibling)
        if (index >= 0) group.children.splice(index, 1)
      }
      // 即便新值已存在，多条兄弟条件也被收敛成一条，结构确实发生了变化。
      return { condition: merged, changed: true, duplicate }
    }
  }

  const condition = group.children.find(
    (child): child is TagConditionNode => isCondition(child) && child.tagPath === tagPath
  )
  if (!condition) return null

  if (condition.operator === 'EXISTS') {
    condition.operator = 'EQ'
    condition.value = value
    return { condition, changed: true, duplicate: false }
  }

  // BOOLEAN 只有是/否两个互斥取值，重复勾选另一项时直接替换，不组成多值数组。
  if (condition.tagType === 'BOOLEAN') {
    if (condition.value === value) return { condition, changed: false, duplicate: true }
    condition.operator = 'EQ'
    condition.value = value
    return { condition, changed: true, duplicate: false }
  }

  const values = arrayify(condition.value)
  if (values.some((item) => String(item) === String(value))) {
    return { condition, changed: false, duplicate: true }
  }

  if (MERGEABLE_OPERATOR_SET.includes(condition.operator)) {
    values.push(value)
    condition.value =
      values.length > 1 ? asConditionValue(values) : (values[0] as TagConditionNode['value'])
    condition.operator =
      values.length > 1
        ? condition.operator === 'IN_ALL'
          ? 'IN_ALL'
          : condition.operator === 'NOT_IN'
            ? 'NOT_IN'
            : 'IN'
        : condition.operator === 'NOT_IN'
          ? 'NOT_IN'
          : 'EQ'
    return { condition, changed: true, duplicate: false }
  }

  condition.operator = 'EQ'
  condition.value = value
  return { condition, changed: true, duplicate: false }
}

export interface RemoveValueResult {
  changed: boolean
  removed: boolean
  deleted: boolean
}

/**
 * 从组子树里移除某个标签值。
 *
 * 与合并不同，取消勾选沿用左树既有语义：作用域是当前编辑组的整个子树，
 * 这样括号里的条件也能被取消；调用方只传 activeGroup，因此不会误删其它组。
 *
 * - 数组：移除后为空 → 删除条件；只剩 1 个且非 NOT_IN → 降级为 `EQ` 单值；
 * - 标量 / BETWEEN 边界：命中即删除整个条件；
 * - 返回 changed 供调用方更新 dirty，deleted 便于测试与后续清理空组。
 */
export function removeValueFromCondition(
  group: TagGroupNode,
  tagPath: string,
  value: string | number,
  field?: string
): RemoveValueResult {
  const result: RemoveValueResult = { changed: false, removed: false, deleted: false }
  if (!isGroup(group)) return result

  const visit = (target: TagGroupNode) => {
    target.children = target.children.filter((child) => {
      if (isGroup(child)) {
        visit(child)
        return true
      }
      if (!isCondition(child)) return true
      const matches = (!!tagPath && child.tagPath === tagPath) || (!!field && child.field === field)
      if (!matches) return true

      if (child.operator === 'BETWEEN' || child.operator === 'NOT_BETWEEN') {
        const range = (child.value || {}) as Partial<NumericRange>
        if (String(range.min) === String(value) || String(range.max) === String(value)) {
          result.changed = true
          result.removed = true
          result.deleted = true
          return false
        }
        return true
      }

      if (Array.isArray(child.value)) {
        const nextValues = child.value.filter((item) => String(item) !== String(value))
        if (nextValues.length === child.value.length) return true
        result.changed = true
        result.removed = true
        if (nextValues.length === 0) {
          result.deleted = true
          return false
        }
        if (nextValues.length === 1 && child.operator !== 'NOT_IN') {
          child.value = nextValues[0]
          child.operator = 'EQ'
        } else {
          child.value = asConditionValue(nextValues)
        }
        return true
      }

      if (String(child.value) === String(value)) {
        result.changed = true
        result.removed = true
        result.deleted = true
        return false
      }
      return true
    })
  }

  visit(group)
  return result
}

/* -------------------------------------------------------------------------- */
/* validate                                                                    */
/* -------------------------------------------------------------------------- */

function numericCollectionOk(value: unknown): boolean {
  const values = Array.isArray(value) ? value : [value]
  return (
    values.length > 0 && values.every((item) => typeof item === 'number' && Number.isFinite(item))
  )
}

function canonicalValue(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value
      .map((item) => canonicalValue(item))
      .sort()
      .join(',')}]`
  }
  if (value && typeof value === 'object') {
    const range = value as Partial<NumericRange>
    return JSON.stringify({
      min: range.min,
      max: range.max,
      minInclusive: !!range.minInclusive,
      maxInclusive: !!range.maxInclusive
    })
  }
  return JSON.stringify(value === undefined ? null : value)
}

const conditionSignature = (condition: TagConditionNode) =>
  `${condition.tagPath}|${condition.operator}|${canonicalValue(condition.value)}`

function validateCondition(condition: TagConditionNode): { errors: string[]; warnings: string[] } {
  const errors: string[] = []
  const warnings: string[] = []
  const type = condition.tagType
  if (!Object.prototype.hasOwnProperty.call(OPERATORS_BY_TYPE, type)) {
    errors.push(`未知标签类型 ${String(type)}`)
    return { errors, warnings }
  }
  const operator = condition.operator
  const allowed = OPERATORS_BY_TYPE[type]
  const isCollection = operator === 'IN' || operator === 'NOT_IN' || operator === 'IN_ALL'

  if (!allowed.includes(operator)) {
    // NUMBER 用 IN/NOT_IN/IN_ALL 且值都是数字：按 warning 接受，避免历史数据直接不可用。
    if (type === 'NUMBER' && isCollection && numericCollectionOk(condition.value)) {
      warnings.push(
        `NUMBER 条件使用 ${operator} 不属于推荐运算符，已按多值数字条件接受；建议改用比较运算符`
      )
    } else {
      errors.push(`运算符 ${operator} 不适用于 ${type}`)
      return { errors, warnings }
    }
  }

  if (operator === 'EXISTS') return { errors, warnings }

  if (operator === 'BETWEEN' || operator === 'NOT_BETWEEN') {
    const value = condition.value
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      errors.push('区间条件缺少 min/max')
      return { errors, warnings }
    }
    const range = value as Partial<NumericRange>
    const minOk = typeof range.min === 'number' && Number.isFinite(range.min)
    const maxOk = typeof range.max === 'number' && Number.isFinite(range.max)
    if (!minOk || !maxOk) {
      errors.push('区间条件缺少 min/max 或上下限不是数字')
      return { errors, warnings }
    }
    if ((range.min as number) > (range.max as number)) {
      errors.push('区间下限不能大于上限')
    } else if (
      range.min === range.max &&
      !(range.minInclusive === true && range.maxInclusive === true)
    ) {
      errors.push('区间下限等于上限时，两端必须同时包含')
    }
    return { errors, warnings }
  }

  if (isCollection) {
    const values = Array.isArray(condition.value) ? condition.value : [condition.value]
    if (
      values.length === 0 ||
      values.some((item) => item === '' || item === null || item === undefined)
    ) {
      errors.push('多值条件至少需要 1 个非空值')
      return { errors, warnings }
    }
    if (
      (type === 'NUMBER' || type === 'TIMESTAMP') &&
      values.some((item) => typeof item !== 'number' || !Number.isFinite(item))
    ) {
      errors.push('多值条件必须全部是数字')
      return { errors, warnings }
    }
    if (type === 'ENUM' || type === 'STRING') {
      if (values.some((item) => typeof item !== 'string' || item.trim() === '')) {
        errors.push('多值条件必须全部是非空字符串')
      }
    }
    return { errors, warnings }
  }

  switch (type) {
    case 'NUMBER':
    case 'TIMESTAMP':
      if (typeof condition.value !== 'number' || !Number.isFinite(condition.value)) {
        errors.push('请输入数值')
      }
      break
    case 'BOOLEAN':
      if (typeof condition.value !== 'boolean') {
        errors.push('请选择布尔值')
      }
      break
    case 'ENUM':
    case 'STRING':
      if (Array.isArray(condition.value)) {
        errors.push('该运算符不接受多值数组')
      } else if (
        condition.value === null ||
        condition.value === undefined ||
        (typeof condition.value === 'string' && condition.value.trim() === '')
      ) {
        errors.push(type === 'ENUM' ? '请选择标签值' : '请输入文本值')
      }
      break
  }

  return { errors, warnings }
}

/** 兼容原型/外部 JSON 可能携带的 mixed + relations 扩展；冻结 AST 本身不声明这两个字段。 */
interface LegacyMixedShape {
  mixed?: boolean
  relations?: unknown[]
}

/**
 * 校验原始 AST。
 * 注意：应在 normalize 之前调用；normalize 会按父组 op 清理嵌套组的 relationToPrevious，
 * 之后就无法再从“子组关系与父组 op 冲突”识别同层混用了。
 */
/**
 * 空白条件：还没选目录、没选标签键、也没有值。
 *
 * 条件组模式的「添加条件」会先塞进一条 createTagCondition()，默认
 * categoryCode / field / value 都是空串、valueType 是 STRING。用户在切 tab
 * 前没填完时，这类条件不应该是校验错误——它会被 compileLegacyFlat 丢弃。
 */
export function isBlankCondition(condition: TagConditionNode): boolean {
  const noTarget = !condition.categoryCode && !condition.field && !condition.tagPath
  if (!noTarget) return false
  const value = condition.value
  if (value === null || value === undefined || value === '') return true
  if (Array.isArray(value)) return value.every((item) => item === '' || item === null || item === undefined)
  return false
}

export function validate(ast: TagFilterExpressionV1): {
  ok: boolean
  errors: string[]
  warnings: string[]
  mixedGroups: string[]
} {
  const errors: string[] = []
  const warnings: string[] = []
  const mixedGroups: string[] = []
  const source: TagFilterExpressionV1 =
    ast && Array.isArray(ast.groups) ? ast : { version: 1, groups: [] }

  const markMixed = (groupId: string, message: string) => {
    if (!mixedGroups.includes(groupId)) mixedGroups.push(groupId)
    errors.push(message)
  }

  if (source.groups.length === 0) {
    warnings.push('表达式为空，没有可应用的条件组')
    return { ok: true, errors, warnings, mixedGroups }
  }

  // 顶层组间关系必须统一；混用说明用户需要先加括号包成父组。
  // 空组不参与校验：条件组模式里用户可能先建了多个组还没选条件，
  // 此时组间关系尚未生效，不能因为空组的 relationToPrevious 不同就判混用。
  const topRelations = source.groups
    .filter(
      (group): group is TagGroupNode =>
        isGroup(group) &&
        (group.relationToPrevious === 'AND' || group.relationToPrevious === 'OR') &&
        group.children.length > 0
    )
    .map((group) => ({ group, relation: group.relationToPrevious as 'AND' | 'OR' }))
  if (topRelations.length > 1) {
    const firstRelation = topRelations[0].relation
    for (const item of topRelations.slice(1)) {
      if (item.relation !== firstRelation) {
        markMixed(
          item.group.id,
          `顶层组 ${item.group.id} 的组间关系 ${item.relation} 与前面的 ${firstRelation} 混用，请加括号明确优先级`
        )
      }
    }
  }
  if (source.groups[0]?.relationToPrevious) {
    warnings.push(`第一个顶层组 ${source.groups[0].id} 不应带 relationToPrevious，normalize 会清除`)
  }

  const visit = (group: TagGroupNode, depth: number) => {
    if (depth > 5) {
      errors.push(`组 ${group.id} 的嵌套深度为第 ${depth} 层，最多允许 5 层`)
    }
    if (group.not) {
      warnings.push(`组 ${group.id} 使用了组级 not，v1 编译器不会下发该字段`)
    }

    const children = Array.isArray(group.children) ? group.children : []
    if (children.length === 0) {
      errors.push(`条件组 ${group.id} 为空，请添加条件或删除该组`)
      return
    }

    // 原型扩展：mixed / relations 表达同层混用。
    const legacy = group as TagGroupNode & LegacyMixedShape
    if (legacy.mixed === true) {
      markMixed(group.id, `条件组 ${group.id} 内同时存在且/或，请加括号明确优先级`)
    }
    if (
      Array.isArray(legacy.relations) &&
      legacy.relations.some(
        (relation) => (relation === 'AND' || relation === 'OR') && relation !== group.op
      )
    ) {
      markMixed(group.id, `条件组 ${group.id} 内同时存在且/或，请加括号明确优先级`)
    }

    // 冻结 AST 的混用信号：子组上的 relationToPrevious 与父组 op 不一致。
    children.forEach((child, index) => {
      if (!isGroup(child)) return
      if (
        index > 0 &&
        (child.relationToPrevious === 'AND' || child.relationToPrevious === 'OR') &&
        child.relationToPrevious !== group.op
      ) {
        markMixed(
          group.id,
          `条件组 ${group.id} 内第 ${index + 1} 个子组使用 ${child.relationToPrevious}，与组内 ${group.op} 混用，请加括号`
        )
      }
    })

    const seen = new Map<string, string>()
    for (const child of children) {
      if (isGroup(child)) {
        visit(child, depth + 1)
        continue
      }
      if (!isCondition(child)) continue
      // 条件组模式里用户可能点了「添加条件」但还没选目录/标签/值。
      // 这种空白条件不参与校验：它既不会被 chip 展示，也不会进请求，
      // 报「请输入文本值」只会让从条件组模式切到标签树模式时红屏。
      if (isBlankCondition(child)) continue
      const conditionResult = validateCondition(child)
      const conditionLabel =
        child.id || child.fieldName || child.field || child.tagPath || '未命名条件'
      conditionResult.errors.forEach((message) => errors.push(`条件 ${conditionLabel}：${message}`))
      conditionResult.warnings.forEach((message) =>
        warnings.push(`条件 ${conditionLabel}：${message}`)
      )

      const signature = conditionSignature(child)
      if (seen.has(signature)) {
        errors.push(
          `条件组 ${group.id} 内存在重复条件：${child.fieldName || child.field || child.tagPath}`
        )
      } else {
        seen.set(signature, child.id)
      }
    }
  }

  for (const group of source.groups) {
    if (isGroup(group)) visit(group, 1)
  }

  return { ok: errors.length === 0, errors, warnings, mixedGroups }
}

/* -------------------------------------------------------------------------- */
/* compileNested                                                               */
/* -------------------------------------------------------------------------- */

function compileCondition(condition: TagConditionNode): ClipCond {
  return {
    categoryCode: condition.categoryCode,
    tagPath: condition.tagPath,
    field: condition.field,
    operator: condition.operator,
    // EXISTS 不需要值；固定 true，避免历史数据把 value 留空。
    value: condition.operator === 'EXISTS' ? true : cloneUnknown(condition.value),
    valueType: mapValueType(condition.tagType)
  }
}

function compileGroupBody(group: TagGroupNode): ClipGroup {
  const conditions: ClipCond[] = []
  for (const child of group.children) {
    if (isCondition(child)) conditions.push(compileCondition(child))
  }
  const childGroups = group.children.filter(isGroup)
  const children: ClipGroup[] = childGroups.map((child, index) => {
    const body = compileGroupBody(child)
    // 父组 op 决定兄弟组之间的连接关系；第一个子组不需要 joiner。
    if (index > 0) body.joiner = group.op
    return body
  })
  return { logic: group.op, conditions, children }
}

/**
 * 严格按 AST 嵌套输出。
 *
 * 返回值是一个“表达式根组”：logic 固定 AND、conditions 为空、children 为顶层条件组。
 * 这样既能用单个 ClipGroup 表达 `groups: TagGroupNode[]`（冻结签名要求），又能让每个顶层组
 * 的 relationToPrevious 落到该子组的 joiner 上。单顶层组时，真正的业务组是 result.children[0]。
 * 组级 not 不会写入（ClipConditionGroup 没有 not 字段），调用方应先 validate。
 */
export function compileNested(ast: TagFilterExpressionV1): ClipGroup {
  const expression = normalize(ast)
  return {
    logic: 'AND',
    conditions: [],
    children: expression.groups.map((group, index) => {
      const body = compileGroupBody(group)
      if (index > 0) body.joiner = group.relationToPrevious || 'OR'
      return body
    })
  }
}

/* -------------------------------------------------------------------------- */
/* compileLegacyFlat                                                           */
/* -------------------------------------------------------------------------- */

function arrayify(value: unknown): Array<string | number | boolean> {
  if (Array.isArray(value)) {
    return value.filter(
      (item): item is string | number | boolean =>
        item !== '' && item !== null && item !== undefined
    )
  }
  if (value === '' || value === null || value === undefined) return []
  return [value as string | number | boolean]
}

/**
 * 把一个 OR 组压成若干条件：
 * - 组内只能是叶子条件，不能还有子组；
 * - 只有 EQ / IN 可以合并；同 tagPath 的多个值合并成一个 IN；
 * - 不同 tagPath 会返回多个条件，调用方据此判断能否安全扁平化。
 */
function mergeOrToConditions(group: TagGroupNode): TagConditionNode[] {
  if (group.children.some(isGroup)) {
    throw new Error(`legacy-flat 不支持嵌套：或组 ${group.id} 内还有子组，需要 nested 编译`)
  }
  const conditions = group.children.filter(isCondition)
  if (conditions.length === 0) return []

  const canMerge = conditions.every(
    (condition) => condition.operator === 'EQ' || condition.operator === 'IN'
  )
  if (!canMerge) {
    if (conditions.length === 1) return [conditions[0]]
    throw new Error(`legacy-flat 无法扁平化或组 ${group.id}：仅同标签的 EQ/IN 条件可以合并为 IN`)
  }

  const order: string[] = []
  const valueMap = new Map<string, Array<string | number | boolean>>()
  const baseMap = new Map<string, TagConditionNode>()
  for (const condition of conditions) {
    if (!valueMap.has(condition.tagPath)) {
      valueMap.set(condition.tagPath, [])
      baseMap.set(condition.tagPath, condition)
      order.push(condition.tagPath)
    }
    const bucket = valueMap.get(condition.tagPath) as Array<string | number | boolean>
    for (const value of arrayify(condition.value)) {
      if (!bucket.some((existing) => existing === value)) bucket.push(value)
    }
  }

  return order.map((tagPath) => {
    const base = baseMap.get(tagPath) as TagConditionNode
    const values = valueMap.get(tagPath) as Array<string | number | boolean>
    if (values.length === 0) {
      throw new Error(`legacy-flat 无法扁平化或组 ${group.id}：标签 ${tagPath} 没有有效值`)
    }
    const merged: TagConditionNode = {
      ...base,
      operator: values.length > 1 ? 'IN' : 'EQ',
      // 同一 tagPath 的值类型一致；这里收窄成 AST 允许的 string[] | number[]。
      value: (values.length > 1 ? values : values[0]) as TagConditionNode['value']
    }
    return merged
  })
}

/** 把 AND 组（可递归 AND 子组）摊平成一个 AND 子句；遇到 OR 子组时必须能压成单条件。 */
function flattenAndToClause(group: TagGroupNode): TagConditionNode[] {
  const out: TagConditionNode[] = []
  for (const child of group.children) {
    if (isCondition(child)) {
      out.push(child)
      continue
    }
    if (child.op === 'AND') {
      out.push(...flattenAndToClause(child))
      continue
    }
    const merged = mergeOrToConditions(child)
    if (merged.length !== 1) {
      throw new Error(
        `legacy-flat 无法表达 (A 或 B) 且 C：或组 ${child.id} 合并后仍有 ${merged.length} 个条件，需要 nested 编译`
      )
    }
    out.push(merged[0])
  }
  return out
}

/**
 * 顶层 OR 的降级：OR 可结合，所以可以把嵌套的 OR 组逐层摊成多个 AND 子句。
 * 对没有子组的 OR 组仍优先走 mergeOrToConditions，保留“同 tagPath 合并成 IN”的优化。
 */
function flattenOrToClauses(group: TagGroupNode): TagConditionNode[][] {
  const clauses: TagConditionNode[][] = []
  for (const child of group.children) {
    if (isCondition(child)) {
      clauses.push([child])
      continue
    }
    if (child.op === 'AND') {
      clauses.push(flattenAndToClause(child))
      continue
    }
    const hasNestedGroup = child.children.some(isGroup)
    const leaves = child.children.filter(isCondition)
    const canMerge =
      leaves.length > 0 &&
      leaves.every((condition) => condition.operator === 'EQ' || condition.operator === 'IN')
    if (!hasNestedGroup && canMerge) {
      for (const merged of mergeOrToConditions(child)) clauses.push([merged])
    } else {
      clauses.push(...flattenOrToClauses(child))
    }
  }
  return clauses
}

/** 一个顶层组能安全降级成哪些 AND 子句；子句之间用该顶层组的 op 连接。 */
function legacyClausesForTop(group: TagGroupNode): TagConditionNode[][] {
  const clauses: TagConditionNode[][] = []

  if (group.op === 'AND') {
    let direct: TagConditionNode[] = []
    const flush = () => {
      if (direct.length > 0) {
        clauses.push(direct)
        direct = []
      }
    }
    for (const child of group.children) {
      if (isCondition(child)) {
        direct.push(child)
        continue
      }
      flush()
      if (child.op === 'AND') {
        clauses.push(flattenAndToClause(child))
      } else {
        const merged = mergeOrToConditions(child)
        if (merged.length !== 1) {
          throw new Error(`legacy-flat 无法表达 (A 或 B) 且 C：或组 ${child.id} 需要 nested 编译`)
        }
        clauses.push([merged[0]])
      }
    }
    flush()
    return clauses
  }

  // 顶层 OR：OR 可结合，嵌套 OR 也摊成子句；子句之间用 OR 连接。
  return flattenOrToClauses(group)
}

function compileLegacyCondition(condition: TagConditionNode): ClipCond {
  if (
    condition.tagType === 'NUMBER' &&
    (condition.operator === 'NE' || condition.operator === 'NOT_BETWEEN')
  ) {
    throw new Error(
      `legacy-flat 无法安全表达 NUMBER 的 ${condition.operator}（条件 ${condition.id}），需要 nested 编译或后端支持`
    )
  }
  const compiled = compileCondition(condition)
  if (
    condition.operator === 'NE' &&
    (condition.tagType === 'ENUM' ||
      condition.tagType === 'STRING' ||
      condition.tagType === 'BOOLEAN')
  ) {
    compiled.operator = 'NOT_IN'
    compiled.value = [condition.value]
  }
  if (condition.operator === 'NOT_BETWEEN') {
    throw new Error(
      `legacy-flat 无法安全表达 NOT_BETWEEN（条件 ${condition.id}），需要 nested 编译或后端支持`
    )
  }
  return compiled
}

function containsGroupNot(group: TagGroupNode): boolean {
  if (group.not === true) return true
  return group.children.some((child) => isGroup(child) && containsGroupNot(child))
}

/**
 * 兼容旧后端的单层平铺编译：
 * - 输出组内 logic 固定 AND；
 * - 同组同 tagPath 的 OR 值合并成一个 IN；
 * - 子句之间、顶层组之间用 joiner 表达；
 * - 无法安全扁平化时返回 { ok:false, reason }，不静默改语义。
 */
export function compileLegacyFlat(
  ast: TagFilterExpressionV1
): { ok: true; groups: ClipGroup[] } | { ok: false; reason: string } {
  try {
    // 同层混用且/或、组级 not 都是结构性问题：normalize 会按父组 op 清理，
    // 直接编译等于静默改语义，因此必须在 normalize 之前拒绝。
    const validation = validate(ast)
    if (validation.mixedGroups.length > 0) {
      return {
        ok: false,
        reason: `legacy-flat 无法扁平化同层且/或混用：${validation.mixedGroups.join('、')}，请先加括号`
      }
    }
    const source: TagFilterExpressionV1 =
      ast && Array.isArray(ast.groups) ? ast : { version: 1, groups: [] }
    if (source.groups.some((group) => isGroup(group) && containsGroupNot(group))) {
      return {
        ok: false,
        reason: 'legacy-flat 不支持组级 not（现有 ClipConditionGroup 没有 not 字段），请先改写条件'
      }
    }

    const expression = normalize(ast)
    const groups: ClipGroup[] = []

    for (const topGroup of expression.groups) {
      const clauses = legacyClausesForTop(topGroup)
      clauses.forEach((clause, clauseIndex) => {
        // 空白条件（没选目录/标签/值）不进编译：条件组模式下刚点「添加条件」
        // 还没填完就切 tab 时，它会和 serializeTagGroups 的丢弃行为对齐。
        const filled = clause.filter((item) => !isBlankCondition(item))
        if (filled.length === 0) return
        const compiled: ClipGroup = {
          logic: 'AND',
          conditions: filled.map(compileLegacyCondition),
          children: []
        }
        if (groups.length > 0) {
          // 同一个顶层组拆出的后续子句用组内 op；每个顶层组的第一个子句承接 relationToPrevious。
          compiled.joiner = clauseIndex === 0 ? topGroup.relationToPrevious || 'OR' : topGroup.op
        }
        groups.push(compiled)
      })
    }

    return { ok: true, groups }
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : String(error) }
  }
}

/* -------------------------------------------------------------------------- */
/* toChips                                                                     */
/* -------------------------------------------------------------------------- */

export interface ChipToken {
  kind: 'paren-open' | 'paren-close' | 'logic' | 'condition'
  /**
   * chip 的渲染身份：同一次 toChips() 输出内必须唯一。
   *
   * 同一组内 N 个 child 会产生 N-1 个关系 chip，它们不能再共用 groupId 之类的
   * 字段作为 v-for key，否则 patch 阶段会因重复 key 留下上一次渲染的旧 chip。
   * 组件必须直接消费这个 key，保证“一个 token 对应一个 DOM 节点”。
   */
  key: string
  groupId?: string
  nodeId?: string
  depth?: number
  label?: string
  relation?: 'AND' | 'OR'
  pairId?: string
  /** 顶层组之间的 relationToPrevious token；不属于任何组卡内部的关系。 */
  topRelation?: boolean
}

function formatValue(value: TagConditionNode['value'], operator: TagFilterOperator): string {
  if (operator === 'BETWEEN' || operator === 'NOT_BETWEEN') {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return '未设置区间'
    const range = value as Partial<NumericRange>
    const left = range.minInclusive === false ? '<' : '≤'
    const right = range.maxInclusive === false ? '<' : '≤'
    return `${range.min ?? '?'} ${left} x ${right} ${range.max ?? '?'}`
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return '未选择值'
    return value.join(operator === 'IN_ALL' ? ' 且 ' : ' 或 ')
  }
  if (value === true) return ''
  if (value === null || value === undefined || value === '') return '未设置'
  return String(value)
}

function formatConditionLabel(condition: TagConditionNode): string {
  const field = condition.fieldName || condition.field || condition.tagPath || '未知标签'
  const value = formatValue(condition.value, condition.operator)
  switch (condition.operator) {
    case 'EQ':
      return condition.tagType === 'NUMBER' || condition.tagType === 'TIMESTAMP'
        ? `${field} = ${value}`
        : `${field} ${value}`.trim()
    case 'NE':
      return `${field} ≠ ${value}`.trim()
    case 'IN':
      // ENUM 的 IN 在 UI 上就是「或」：多值由 formatValue 用「 或 」连接，
      // 单值只保留「标签名 + 值」，不再出现 in / 属于任一 等运算符词。
      return `${field} ${value}`.trim()
    case 'NOT_IN':
      // 旧数据保留可读文案；编辑器已不再为 ENUM 提供 NOT_IN 选项。
      return `${field} not in ${value}`
    case 'IN_ALL':
      // IN_ALL 在 UI 上就是「且」：多值由 formatValue 用「 且 」连接。
      return `${field} ${value}`.trim()
    case 'GT':
      return `${field} > ${value}`
    case 'GTE':
      return `${field} ≥ ${value}`
    case 'LT':
      return `${field} < ${value}`
    case 'LTE':
      return `${field} ≤ ${value}`
    case 'BETWEEN':
      return `${field} ${value}`
    case 'NOT_BETWEEN':
      return `${field} not between ${value}`
    case 'LIKE':
      return `${field} 包含 ${value}`
    case 'EXISTS':
      return `${field} 存在`
    default:
      return `${field} ${condition.operator} ${value}`.trim()
  }
}

function emitGroupChips(
  group: TagGroupNode,
  depth: number,
  tokens: ChipToken[],
  nextPairId: () => string
): void {
  group.children.forEach((child, index) => {
    if (index > 0) {
      tokens.push({
        kind: 'logic',
        key: `logic-${group.id}-${index}`,
        groupId: group.id,
        depth,
        relation: group.op,
        label: relationLabel(group.op)
      })
    }

    if (isCondition(child)) {
      tokens.push({
        kind: 'condition',
        key: `condition-${child.id}`,
        groupId: group.id,
        nodeId: child.id,
        depth,
        label: formatConditionLabel(child)
      })
      return
    }

    // 单条件子组不显示括号（normalize 也会把它塌陷掉）；多子组才由嵌套生成括号。
    const showParens = child.children.length > 1
    const pairId = nextPairId()
    if (showParens) {
      tokens.push({
        kind: 'paren-open',
        key: `paren-open-${pairId}`,
        groupId: child.id,
        depth: depth + 1,
        pairId,
        label: '('
      })
    }
    emitGroupChips(child, depth + 1, tokens, nextPairId)
    if (showParens) {
      tokens.push({
        kind: 'paren-close',
        key: `paren-close-${pairId}`,
        groupId: child.id,
        depth: depth + 1,
        pairId,
        label: ')'
      })
    }
  })
}

/**
 * 把 AST 展平成 chips token 流。
 * 括号只由嵌套组生成，每个 paren-open 与 paren-close 共享 pairId；depth 从顶层组 1 开始，
 * 子组括号 depth 递增，闭合后回到同一 depth。顶层组之间用 logic token 承接 relationToPrevious。
 */
export function toChips(ast: TagFilterExpressionV1): ChipToken[] {
  const expression = normalize(ast)
  const tokens: ChipToken[] = []
  let pairSequence = 0
  const nextPairId = () => `pair-${++pairSequence}`

  expression.groups.forEach((group, index) => {
    if (index > 0) {
      const relation = group.relationToPrevious || 'OR'
      tokens.push({
        kind: 'logic',
        key: `logic-top-${group.id}`,
        groupId: group.id,
        depth: 1,
        relation,
        label: relationLabel(relation),
        topRelation: true
      })
    }
    emitGroupChips(group, 1, tokens, nextPairId)
  })

  return tokens
}
