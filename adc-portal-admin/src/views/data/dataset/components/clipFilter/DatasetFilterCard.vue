<!--
  DatasetFilterCard · 数据集查询表单（可复用通用组件）

  职责：渲染「采集时间 + filter-grid 7 字段 + 智能搜索 + 查询/重置」的查询卡片，
        自维护 9 项筛选状态，点「查询」时 emit('query', params)、点「重置」时 emit('reset')。
  不负责：接口请求、分页、圈选（由使用方监听事件自理）。

  扩展能力：
    - props.hiddenFields 按 key 隐藏任意字段
    - props.showActions   控制查询/重置按钮区显隐
    - 5 个具名 slot（before / extraFields / smartExtra / extraActions / after），
      均带 scoped props { state, patch, reset, submit }
    - CSS 变量换肤（--ds-filter-*）+ 根节点 class/style 透传

  详见同目录 DatasetFilterCard.md。
-->
<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useSlots } from 'vue'
import { useMessage } from '@/hooks/web/useMessage'
import { DICT_TYPE, getStrDictOptions } from '@/utils/dict'
import {
  CLIP_BUSINESS_SOURCE_TEXT,
  CLIP_LIFECYCLE_TEXT
} from '../../constants'
import {
  useDatasetFilter,
  type DatasetFilterParams,
  type FilterFieldKey,
  type TimeRangeQuick
} from './useDatasetFilter'
import './dataset-filter.scss'

// ── Props ──────────────────────────────────────────────
const props = withDefaults(
  defineProps<{
    /** 要隐藏的字段 key */
    hiddenFields?: FilterFieldKey[]
    /** 是否显示查询/重置按钮区，默认 true */
    showActions?: boolean
    /** 点击时间快捷按钮（今日/昨日/近7日/近30日）时是否自动触发查询，默认 true */
    autoQueryOnTimeRange?: boolean
  }>(),
  {
    hiddenFields: () => [],
    showActions: true,
    autoQueryOnTimeRange: true
  }
)

// ── Emits ──────────────────────────────────────────────
const emit = defineEmits<{
  /** 点击「查询」，携带当前完整筛选参数 */
  query: [params: DatasetFilterParams]
  /** 点击「重置」（内部已重置回默认） */
  reset: []
}>()

// ── slot scope 类型 ────────────────────────────────────
interface FilterSlotScope {
  /** 当前筛选参数（响应式快照） */
  state: DatasetFilterParams
  /** 批量更新字段 */
  patch: (partial: Partial<DatasetFilterParams>) => void
  /** 重置并触发 reset 事件 */
  reset: () => void
  /** 触发 query 事件 */
  submit: () => void
}

defineSlots<{
  before?(props: FilterSlotScope): any
  extraFields?(props: FilterSlotScope): any
  smartExtra?(props: FilterSlotScope): any
  extraActions?(props: FilterSlotScope): any
  after?(props: FilterSlotScope): any
}>()

const slots = useSlots()
const message = useMessage()

const {
  timeRange,
  timeStart,
  timeEnd,
  vehicleId,
  pingcode,
  businessSource,
  processStatus,
  lifecycleStatus,
  projects,
  smartChips,
  params,
  setTimeRange,
  setTimeStart,
  setTimeEnd,
  addSmartChip,
  removeSmartChip,
  toggleProject,
  patch,
  reset,
  BUSINESS_SOURCE_OPTIONS,
  LIFECYCLE_OPTIONS,
  PROJECT_OPTIONS
} = useDatasetFilter()

// ── 字段显隐 ───────────────────────────────────────────
const hiddenSet = computed(() => new Set(props.hiddenFields))
const isHidden = (key: FilterFieldKey) => hiddenSet.value.has(key)
const showGrid = computed(
  () =>
    !isHidden('vehicleId') ||
    !isHidden('pingcode') ||
    !isHidden('businessSource') ||
    !isHidden('processStatus') ||
    !isHidden('lifecycleStatus') ||
    !isHidden('projects') ||
    !!slots.extraFields
)

// ── 事件动作 ───────────────────────────────────────────
const submit = () => emit('query', params.value)
const onReset = () => {
  reset()
  emit('reset')
}
/** 点击时间快捷按钮：更新参数，并按需自动触发查询 */
const onTimeRangeClick = (quick: TimeRangeQuick) => {
  setTimeRange(quick)
  if (props.autoQueryOnTimeRange) submit()
}

const slotScope = computed<FilterSlotScope>(() => ({
  state: params.value,
  patch,
  reset: onReset,
  submit
}))

// ── 采集时间快捷选项 ───────────────────────────────────
const TIME_RANGE_QUICK_OPTIONS: ReadonlyArray<{ key: TimeRangeQuick; label: string }> =
  [
    { key: 'today', label: '今日' },
    { key: 'yesterday', label: '昨日' },
    { key: '7days', label: '近 7 日' },
    { key: '30days', label: '近 30 天' },
    { key: '3months', label: '近 3 个月' },
    { key: '6months', label: '近 6 个月' }
  ]

// ── 标注项目多选下拉 ───────────────────────────────────
const projDdOpen = ref(false)
const projDdRef = ref<HTMLElement | null>(null)
const toggleProjDd = () => {
  projDdOpen.value = !projDdOpen.value
}
const closeProjDd = () => {
  projDdOpen.value = false
}
const projDdText = computed(() => {
  if (!projects.value.length) return '全部'
  if (projects.value.length <= 2) return projects.value.join('、')
  return `已选 ${projects.value.length} 个项目`
})
const projDdTextClass = computed(() => ({
  'has-val': projects.value.length > 0
}))
const onDocClick = (e: MouseEvent) => {
  if (!projDdRef.value) return
  if (!projDdRef.value.contains(e.target as Node)) closeProjDd()
}
onMounted(() => document.addEventListener('click', onDocClick))
onBeforeUnmount(() => document.removeEventListener('click', onDocClick))

// ── 智能搜索 chip 添加表单 ─────────────────────────────
const ssbAddOpen = ref(false)
const ssbField = ref<string>('车辆ID')
const ssbValue = ref<string>('')
const SSB_FIELDS = ['车辆ID', 'PingCode', '业务来源', '质量状态', '处理状态', '生命周期', '标签'] as const
const openSsbAdd = () => {
  ssbAddOpen.value = true
  ssbField.value = '车辆ID'
  ssbValue.value = ''
}
const closeSsbAdd = () => {
  ssbAddOpen.value = false
}
const confirmSsbAdd = () => {
  const v = ssbValue.value.trim()
  if (!v) {
    message.warning('请输入筛选值')
    return
  }
  addSmartChip({ field: ssbField.value, op: '=', value: v })
  ssbAddOpen.value = false
  ssbValue.value = ''
}
</script>

<template>
  <div class="ds-filter-card">
    <slot name="before" v-bind="slotScope"></slot>

    <!-- 采集时间（快捷 + 日期范围） -->
    <div v-if="!isHidden('timeRange')" class="ds-filter-row">
      <span class="ds-filter-row-label">采集时间</span>
      <div class="ds-filter-row-content">
        <button
          v-for="opt in TIME_RANGE_QUICK_OPTIONS"
          :key="opt.key"
          type="button"
          class="ds-quick-btn"
          :class="{ active: timeRange === opt.key }"
          @click="onTimeRangeClick(opt.key)"
        >
          {{ opt.label }}
        </button>
        <svg
          class="ds-clock-icon"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
        >
          <circle cx="12" cy="12" r="10" />
          <path d="M12 6v6l4 2" />
        </svg>
        <div class="ds-date-range-wrap">
          <input
            type="date"
            :value="timeStart"
            @change="setTimeStart(($event.target as HTMLInputElement).value)"
          />
          <span class="ds-sep">-</span>
          <input
            type="date"
            :value="timeEnd"
            @change="setTimeEnd(($event.target as HTMLInputElement).value)"
          />
        </div>
      </div>
    </div>

    <!-- filter-grid：6 个标准字段 + 标注项目 + 自定义字段 slot -->
    <div v-if="showGrid" class="ds-filter-grid">
      <div v-if="!isHidden('vehicleId')" class="ds-filter-item">
        <label>车辆 ID</label>
        <input v-model="vehicleId" class="ds-input" placeholder="请输入车辆 ID" />
      </div>
      <div v-if="!isHidden('pingcode')" class="ds-filter-item">
        <label>PingCode 编号</label>
        <input v-model="pingcode" class="ds-input" placeholder="请输入 PingCode 编号" />
      </div>
      <div v-if="!isHidden('businessSource')" class="ds-filter-item">
        <label>业务来源</label>
        <select v-model="businessSource" class="ds-select">
          <option value="">全部来源</option>
          <option v-for="s in BUSINESS_SOURCE_OPTIONS" :key="s" :value="s">
            {{ CLIP_BUSINESS_SOURCE_TEXT[s] || s }}
          </option>
        </select>
      </div>
      <div v-if="!isHidden('processStatus')" class="ds-filter-item">
        <label>处理状态</label>
        <select v-model="processStatus" class="ds-select">
          <option
            v-for="item in getStrDictOptions(DICT_TYPE.CLIP_PROCESS_STATUS)"
            :key="item.value"
            :value="item.value"
            :disabled="item.value !== 'STANDARDIZED'"
          >
            {{ item.label }}
          </option>
        </select>
      </div>
      <div v-if="!isHidden('lifecycleStatus')" class="ds-filter-item">
        <label>生命周期</label>
        <select v-model="lifecycleStatus" class="ds-select">
          <option value="">全部</option>
          <option v-for="s in LIFECYCLE_OPTIONS" :key="s" :value="s">
            {{ CLIP_LIFECYCLE_TEXT[s] || s }}
          </option>
        </select>
      </div>
      <div
        v-if="!isHidden('projects')"
        ref="projDdRef"
        class="ds-filter-item"
        style="grid-column: 1 / -1"
      >
        <label>标注项目</label>
        <div class="ds-proj-dd" :class="{ open: projDdOpen }">
          <div class="ds-proj-dd-box" @click.stop="toggleProjDd">
            <span class="ds-proj-dd-text" :class="projDdTextClass">{{ projDdText }}</span>
            <span class="ds-proj-dd-caret">▼</span>
          </div>
          <div class="ds-proj-dd-panel" @click.stop>
            <label v-for="p in PROJECT_OPTIONS" :key="p" class="ds-proj-opt">
              <input
                type="checkbox"
                :checked="projects.includes(p)"
                @change="toggleProject(p)"
              />
              {{ p }}
            </label>
          </div>
        </div>
      </div>

      <!-- 自定义字段 slot（自动跨整行） -->
      <div v-if="$slots.extraFields" class="ds-filter-item" style="grid-column: 1 / -1">
        <slot name="extraFields" v-bind="slotScope"></slot>
      </div>
    </div>

    <!-- 智能搜索 -->
    <div v-if="!isHidden('smartSearch')" class="ds-smart-search-area">
      <div class="ds-smart-tabs">
        <button type="button" class="ds-smart-tab active">
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
          >
            <path d="M20.59 13.41l-7.17 7.17a2 2 0 01-2.83 0L2 12V2h10l8.59 8.59a2 2 0 010 2.82z" />
            <line x1="7" y1="7" x2="7.01" y2="7" />
          </svg>
          标签查询
          <span class="ds-tab-badge">{{ smartChips.length }}</span>
        </button>
        <button type="button" class="ds-smart-tab disabled" title="即将上线">
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
          >
            <path d="M12 2a7 7 0 017 7c0 3-2 5.5-4 7.5L13 19h-2l-2-2.5C7 14.5 5 12 5 9a7 7 0 017-7z" />
            <circle cx="12" cy="9" r="2.5" />
          </svg>
          AI 语义查询
          <span style="margin-left: var(--app-space-2); font-size: var(--app-font-size-sm); color: var(--app-color-text-quaternary)">即将上线</span>
        </button>
      </div>
      <div class="ds-smart-search-bar">
        <button
          v-if="!ssbAddOpen"
          type="button"
          class="ds-ssb-plus"
          title="添加筛选条件"
          @click="openSsbAdd"
        >
          +
        </button>
        <div v-else class="ds-ssb-add-form" @click.stop>
          <select v-model="ssbField">
            <option v-for="f in SSB_FIELDS" :key="f" :value="f">{{ f }}</option>
          </select>
          <span style="font-size: var(--app-font-size-sm); color: var(--app-color-text-tertiary)">=</span>
          <input v-model="ssbValue" placeholder="请输入值" @keyup.enter="confirmSsbAdd" />
          <button type="button" class="ds-ssb-add-ok primary" @click="confirmSsbAdd">确定</button>
          <button type="button" class="ds-ssb-add-cancel" @click="closeSsbAdd">取消</button>
        </div>
        <div class="ds-ssb-chips">
          <template v-if="smartChips.length">
            <span v-for="(chip, idx) in smartChips" :key="chip.id" class="ds-ssb-chip">
              <span v-if="idx > 0" class="ds-chip-rel">{{ chip.relation }}</span>
              <span class="ds-chip-label">{{ chip.field }}</span>
              <span style="color: var(--app-color-text-tertiary)">=</span>
              <span class="ds-chip-value">{{ chip.value }}</span>
              <button
                type="button"
                class="ds-chip-remove"
                title="删除"
                @click="removeSmartChip(chip.id)"
              >
                ×
              </button>
            </span>
          </template>
          <span v-else class="ds-ssb-placeholder">点击左侧 + 添加标签筛选条件（如：标签 = cut-in）</span>
        </div>
      </div>

      <!-- 智能搜索扩展 slot -->
      <slot name="smartExtra" v-bind="slotScope"></slot>
    </div>

    <!-- 按钮区 -->
    <div v-if="showActions" class="ds-filter-actions">
      <slot name="extraActions" v-bind="slotScope"></slot>
      <button type="button" class="ds-btn primary" @click="submit">查询</button>
      <button type="button" class="ds-btn default" @click="onReset">重置</button>
    </div>

    <slot name="after" v-bind="slotScope"></slot>
  </div>
</template>
