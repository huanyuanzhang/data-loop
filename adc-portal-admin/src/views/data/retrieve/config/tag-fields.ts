import type { TagFieldOption, TagOperatorOption } from '@/types/data/retrieve'

export const TAG_FIELDS: TagFieldOption[] = [
  {
    field: 'scene.road_type',
    label: '道路类型',
    valueType: 'ENUM',
    options: [
      { label: '高速 highway', value: 'highway' },
      { label: '城市 urban', value: 'urban' },
      { label: '乡村 rural', value: 'rural' },
      { label: '隧道 tunnel', value: 'tunnel' },
      { label: '匝道 ramp', value: 'ramp' }
    ]
  },
  {
    field: 'scene.weather',
    label: '天气',
    valueType: 'ENUM',
    options: [
      { label: '晴 sunny', value: 'sunny' },
      { label: '雨 rain', value: 'rain' },
      { label: '雪 snow', value: 'snow' },
      { label: '雾 fog', value: 'fog' },
      { label: '阴 cloudy', value: 'cloudy' }
    ]
  },
  {
    field: 'scene.time_period',
    label: '时段',
    valueType: 'ENUM',
    options: [
      { label: '白天 day', value: 'day' },
      { label: '夜晚 night', value: 'night' },
      { label: '黎明 dawn', value: 'dawn' },
      { label: '黄昏 dusk', value: 'dusk' }
    ]
  },
  {
    field: 'scene.speed',
    label: '车速',
    valueType: 'NUMBER',
    unit: 'km/h'
  },
  {
    field: 'scene.traffic_density',
    label: '交通密度',
    valueType: 'ENUM',
    options: [
      { label: '稀疏 sparse', value: 'sparse' },
      { label: '中等 medium', value: 'medium' },
      { label: '拥堵 congested', value: 'congested' }
    ]
  },
  {
    field: 'behavior.cut_in',
    label: 'Cut-in 行为',
    valueType: 'BOOLEAN'
  },
  {
    field: 'behavior.brake',
    label: '急刹车行为',
    valueType: 'BOOLEAN'
  },
  {
    field: 'behavior.lane_change',
    label: '变道行为',
    valueType: 'BOOLEAN'
  },
  {
    field: 'object.num_vehicles',
    label: '车辆数量',
    valueType: 'NUMBER'
  },
  {
    field: 'object.num_pedestrians',
    label: '行人数量',
    valueType: 'NUMBER'
  },
  {
    field: 'quality.confidence',
    label: '置信度',
    valueType: 'NUMBER',
    unit: ''
  },
  {
    field: 'custom.tag',
    label: '自定义标签',
    valueType: 'STRING'
  }
]

export const TAG_OPERATORS: TagOperatorOption[] = [
  { value: 'EQ', label: '等于', symbol: '=', applicableTypes: ['STRING', 'NUMBER', 'BOOLEAN', 'ENUM'], needsValue: true },
  { value: 'NE', label: '不等于', symbol: '≠', applicableTypes: ['STRING', 'NUMBER', 'BOOLEAN', 'ENUM'], needsValue: true },
  { value: 'GT', label: '大于', symbol: '>', applicableTypes: ['NUMBER'], needsValue: true },
  { value: 'LT', label: '小于', symbol: '<', applicableTypes: ['NUMBER'], needsValue: true },
  { value: 'GTE', label: '大于等于', symbol: '≥', applicableTypes: ['NUMBER'], needsValue: true },
  { value: 'LTE', label: '小于等于', symbol: '≤', applicableTypes: ['NUMBER'], needsValue: true },
  { value: 'IN', label: '包含于', symbol: '∈', applicableTypes: ['STRING', 'ENUM'], needsValue: true },
  { value: 'NOT_IN', label: '不包含于', symbol: '∉', applicableTypes: ['STRING', 'ENUM'], needsValue: true },
  { value: 'LIKE', label: '模糊匹配', symbol: '~', applicableTypes: ['STRING'], needsValue: true },
  { value: 'IS_NULL', label: '为空', symbol: '∅', applicableTypes: ['STRING', 'NUMBER', 'BOOLEAN', 'ENUM'], needsValue: false },
  { value: 'IS_NOT_NULL', label: '不为空', symbol: '¬∅', applicableTypes: ['STRING', 'NUMBER', 'BOOLEAN', 'ENUM'], needsValue: false }
]

export function getFieldByCode(fieldCode: string): TagFieldOption | undefined {
  return TAG_FIELDS.find((f) => f.field === fieldCode)
}

export function getOperatorsForType(valueType: string): TagOperatorOption[] {
  return TAG_OPERATORS.filter((op) => op.applicableTypes.includes(valueType as TagFieldOption['valueType']))
}

export function createEmptyCondition(): import('@/types/data/retrieve').TagCondition {
  return { field: '', operator: 'EQ', value: null, valueType: 'STRING' }
}

export function createEmptyGroup(): import('@/types/data/retrieve').TagConditionGroup {
  return { logic: 'AND', conditions: [createEmptyCondition()], children: [] }
}
