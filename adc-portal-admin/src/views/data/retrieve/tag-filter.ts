import type {
  ClipCondition,
  ClipConditionGroup,
  ClipOperator,
  ClipValueType
} from '@/api/data/slice'
import type { ValueType } from '@/types/label/catalog'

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

export interface TagConditionDraft {
  id: string
  categoryCode: string
  categoryName: string
  field: string
  fieldName: string
  tagPath: string
  operator: ClipOperator
  value: string | number | boolean | Array<string | number | undefined> | undefined
  valueType: ClipValueType
  tagOptions: TagOptionDraft[]
  valueOptions: TagValueOption[]
  valueUnit?: string
}

export interface TagGroupDraft {
  id: string
  relationToPrevious: 'AND' | 'OR'
  conditions: TagConditionDraft[]
}

export interface TagChip {
  id: string
  label: string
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
      value: Array.isArray(condition.value) ? [...condition.value] : condition.value
    }))
  }))

const hasValue = (condition: TagConditionDraft) => {
  if (condition.operator === 'EXISTS') return true
  if (Array.isArray(condition.value)) {
    if (condition.operator === 'BETWEEN') {
      return (
        condition.value.length === 2 &&
        condition.value.every((item) => item !== '' && item !== null && item !== undefined)
      )
    }
    return condition.value.some((item) => item !== '' && item !== null && item !== undefined)
  }
  return condition.value !== '' && condition.value !== null && condition.value !== undefined
}

const toCondition = (condition: TagConditionDraft): ClipCondition | undefined => {
  if (!condition.categoryCode || !condition.field || !hasValue(condition)) return undefined
  const operator =
    Array.isArray(condition.value) && condition.value.length > 1 ? 'IN' : condition.operator
  const value = operator === 'EXISTS' ? true : condition.value
  return {
    categoryCode: condition.categoryCode,
    tagPath: condition.tagPath || condition.field,
    field: condition.field,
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
  return {
    logic: groupIndex === 0 ? 'AND' : group.relationToPrevious,
    conditions,
    children: []
  }
}

export const serializeTagGroups = (groups: TagGroupDraft[]): ClipConditionGroup[] =>
  groups
    .map((group) => ({ group, conditions: getValidConditions(group) }))
    .filter((item) => item.conditions.length > 0)
    .map((item, groupIndex) => toRequestGroup(item.group, item.conditions, groupIndex))

const operatorLabel: Record<ClipOperator, string> = {
  EQ: '=',
  IN: '属于',
  IN_ALL: '全部属于',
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

const formatValue = (value: unknown) => {
  if (Array.isArray(value)) return value.join(' ~ ')
  if (value === true) return ''
  return String(value ?? '')
}

export const buildTagChips = (groups: TagGroupDraft[]): TagChip[] => {
  const chips: TagChip[] = []
  groups.forEach((group, groupIndex) => {
    group.conditions.forEach((condition, conditionIndex) => {
      if (!toCondition(condition)) return
      const prefix = groupIndex > 0 && conditionIndex === 0 ? `${group.relationToPrevious} ` : ''
      const value = formatValue(condition.value)
      chips.push({
        id: condition.id,
        label: `${prefix}${condition.fieldName || condition.field} ${operatorLabel[condition.operator]}${value ? ` ${value}` : ''}`
      })
    })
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
