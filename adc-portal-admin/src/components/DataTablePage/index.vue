<script setup lang="ts">
import { useResizeObserver, useWindowSize } from '@vueuse/core'
import { useRoute } from 'vue-router'
import { getTableContentHeight } from './contentHeight'
import { useResponsiveFilters } from './useResponsiveFilters'

defineOptions({ name: 'DataTablePage' })
const props = withDefaults(
  defineProps<{
    title?: string
    description?: string
    embedded?: boolean
    autoHeight?: boolean
    contentHeight?: number | string
    responsiveFilters?: boolean
    activeFilterCount?: number
    minRows?: number
  }>(),
  { responsiveFilters: true, minRows: 5 }
)
const route = useRoute()
const slots = useSlots()
const { t } = useI18n()
const panel = ref<HTMLElement>()
const header = ref<HTMLElement>()
const { height: windowHeight, width: windowWidth } = useWindowSize()
const filter = ref<HTMLElement>()
const toolbar = ref<HTMLElement>()
const footer = ref<HTMLElement>()
const filterId = `table-filters-${useId()}`
const {
  expanded: filtersExpanded,
  overflowCount,
  toggleTarget,
  refresh: refreshFilters
} = useResponsiveFilters(filter, () => props.responsiveFilters !== false)
const panelHeight = ref<number>()
const inDialog = ref(false)
const minBodyHeight = computed(() => getTableContentHeight(Math.max(1, props.minRows)))
const chromeHeight = ref(0)
const chromeSelectors = [
  '.data-panel__header',
  '.data-panel__filter',
  '.data-panel__toolbar',
  '.data-panel__footer'
]
const measureChrome = () => {
  if (!panel.value) return
  const style = getComputedStyle(panel.value)
  const chrome = chromeSelectors.reduce((height, selector) => {
    const element = panel.value!.querySelector<HTMLElement>(`:scope > ${selector}`)
    if (!element) return height
    const elementStyle = getComputedStyle(element)
    return (
      height +
      element.offsetHeight +
      Number.parseFloat(elementStyle.marginTop) +
      Number.parseFloat(elementStyle.marginBottom)
    )
  }, 0)
  chromeHeight.value =
    chrome +
    Number.parseFloat(style.paddingTop) +
    Number.parseFloat(style.paddingBottom) +
    Number.parseFloat(style.borderTopWidth) +
    Number.parseFloat(style.borderBottomWidth)
}
const updateHeight = () => {
  if (!panel.value) return
  inDialog.value = !!panel.value.closest('.el-dialog')
  const scroll = panel.value.closest('.v-layout-content-scrollbar .el-scrollbar__wrap')
  const top = panel.value.getBoundingClientRect().top + (scroll?.scrollTop || 0)
  const padding =
    Number.parseFloat(
      getComputedStyle(document.documentElement).getPropertyValue('--app-content-padding')
    ) || 16
  measureChrome()
  panelHeight.value = Math.max(
    360,
    windowHeight.value - top - padding,
    chromeHeight.value + minBodyHeight.value
  )
}
const refreshLayout = async () => {
  await nextTick()
  updateHeight()
  refreshFilters()
  await nextTick()
  measureTable()
}
onMounted(() => {
  void refreshLayout()
})
onActivated(() => {
  void refreshLayout()
})
watch([windowHeight, windowWidth], () => void refreshLayout())
useResizeObserver(panel, updateHeight)
// 前置统计区收紧后面板顶部会改变，即使面板自身尺寸暂时没变也要重算剩余高度。
useResizeObserver(
  () => panel.value?.previousElementSibling as HTMLElement | undefined,
  updateHeight
)
// 页头、筛选、工具栏、分页的高度变化不会改变面板自身尺寸，需单独观察后重算表体下限。
useResizeObserver([header, filter, toolbar, footer], updateHeight)
const panelStyle = computed(() => {
  if (props.autoHeight || props.contentHeight) return { height: 'auto', minHeight: '0' }
  return props.embedded || inDialog.value
    ? { height: 'min(420px, calc(100dvh - 280px))', minHeight: '240px' }
    : panelHeight.value
      ? { height: `${panelHeight.value}px` }
      : undefined
})
const bodyStyle = computed(() => {
  if (!props.contentHeight) return undefined
  return {
    flex: '0 0 auto',
    height:
      typeof props.contentHeight === 'number' ? `${props.contentHeight}px` : props.contentHeight
  }
})
const tableHeight = computed(() => (props.autoHeight && !props.contentHeight ? undefined : '100%'))
// 页面级操作按钮需要与标题同行；未显式传 title 时用当前路由的菜单标题补位，
// 避免只有右侧按钮、左侧留白的空头。弹窗内嵌列表不带标题。
const headerTitle = computed(() => {
  if (props.title) return props.title
  if (props.embedded || inDialog.value) return ''
  if (!slots.actions) return ''
  const title = route.meta?.title
  return typeof title === 'string' ? t(title) : ''
})
const body = ref<HTMLElement>()
// 普通表格使用容器百分比高度，避免缓存/热更新期间依赖一次数字测量。
// 虚拟表格要求数字；隐藏时保留上次有效尺寸，激活后重新测量。
const tablePixelHeight = ref(0)
const measureTable = () => {
  if (!body.value?.getClientRects().length) return
  const height = body.value.clientHeight
  if (height > 0) tablePixelHeight.value = height
}
useResizeObserver(body, measureTable)
</script>

<template>
  <section ref="panel" class="data-panel" :style="panelStyle">
    <header
      v-if="headerTitle || description || $slots.description || $slots.actions"
      ref="header"
      class="data-panel__header"
    >
      <div>
        <h1 v-if="headerTitle">{{ headerTitle }}</h1>
        <p v-if="description || $slots.description">
          <slot name="description">{{ description }}</slot>
        </p>
      </div>
      <div v-if="$slots.actions" class="data-panel__actions"><slot name="actions"></slot></div>
    </header>
    <div v-if="$slots.filter" :id="filterId" ref="filter" class="data-panel__filter">
      <slot name="filter"></slot>
    </div>
    <Teleport v-if="overflowCount && toggleTarget" :to="toggleTarget">
      <el-button
        link
        type="primary"
        :aria-expanded="filtersExpanded"
        :aria-controls="filterId"
        :title="`其余 ${overflowCount} 项筛选；收起不会清空已填条件`"
        @click="filtersExpanded = !filtersExpanded"
      >
        {{ filtersExpanded ? '收起筛选' : '展开筛选' }}
        <span v-if="activeFilterCount">（已选 {{ activeFilterCount }} 项）</span>
        <Icon :icon="filtersExpanded ? 'ep:arrow-up' : 'ep:arrow-down'" />
      </el-button>
    </Teleport>
    <div v-if="$slots.toolbar" ref="toolbar" class="data-panel__toolbar">
      <slot name="toolbar"></slot>
    </div>
    <div ref="body" class="data-panel__body" :style="bodyStyle"
      ><slot :table-height="tableHeight" :table-pixel-height="tablePixelHeight"></slot
    ></div>
    <footer v-if="$slots.pagination" ref="footer" class="data-panel__footer">
      <slot name="pagination"></slot>
    </footer>
  </section>
</template>

<style lang="scss" scoped>
.data-panel {
  display: flex;
  flex-direction: column;
  gap: 0;
  height: calc(
    100dvh - var(--top-tool-height) - var(--tags-view-height) - 2 * var(--app-content-padding)
  );
  min-height: 360px;
  padding: var(--app-space-16);
  background: var(--app-color-bg-container);
  border: 1px solid var(--app-color-border);
  border-radius: var(--app-surface-radius);
}

.data-panel__header {
  display: flex;
  flex-shrink: 0;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--app-space-16);
  padding-bottom: var(--app-space-12);
  border-bottom: var(--app-border-width) solid var(--app-color-border-secondary);

  h1 {
    margin: 0;
    color: var(--app-color-text);
    font-size: var(--app-font-size-xl);
    line-height: var(--app-line-height-title);
    font-weight: var(--app-font-weight-strong);
  }

  p {
    margin: var(--app-space-4) 0 0;
    color: var(--app-color-text-secondary);
    font-size: var(--app-font-size-description);
    line-height: var(--app-line-height-description);
  }
}

.data-panel__actions,
.data-panel__toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--app-space-8);
}

.data-panel__filter {
  flex-shrink: 0;
  padding: var(--app-space-12) 0;
  border-bottom: 1px solid var(--app-color-border-secondary);

  :deep(.el-form--inline > .el-form-item.data-panel-filter-overflow) {
    display: none !important;
  }

  :deep(.el-form) {
    /* 筛选留白由容器负责；负 margin 会在业务表单项 margin 为 0 时吃掉底部 padding。*/
    margin-bottom: 0 !important;
  }

  /* 筛选字段统一栅格：默认 4 列，宽屏 5 列，窄屏 3/2 列，保证行内列起点对齐 */
  :deep(.el-form--inline) {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: var(--app-space-12) var(--app-space-24);
    align-items: start;
  }

  @media (min-width: 1920px) {
    :deep(.el-form--inline) {
      grid-template-columns: repeat(5, minmax(0, 1fr));
    }
  }

  @media (max-width: 1280px) {
    :deep(.el-form--inline) {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }

  @media (max-width: 1024px) {
    :deep(.el-form--inline) {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  :deep(.el-form--inline > .el-form-item) {
    display: flex;
    align-items: center;
    width: 100%;
    min-width: 0;
    max-width: 100%;
    margin: 0;
  }

  :deep(.el-form--inline > .el-form-item > .el-form-item__content),
  :deep(.el-form-item__content) {
    flex: 1;
    width: auto;
    min-width: 0;
  }

  /* 控件撑满单元格；业务页的 !w-240px 等固定宽度在这里被统一覆盖，避免长短不一 */
  :deep(.el-form--inline > .el-form-item .el-input),
  :deep(.el-form--inline > .el-form-item .el-select),
  :deep(.el-form--inline > .el-form-item .el-date-editor),
  :deep(.el-form--inline > .el-form-item .el-input-number),
  :deep(.el-form--inline > .el-form-item .el-cascader),
  :deep(.el-form--inline > .el-form-item .el-tree-select) {
    width: 100% !important;
    min-width: 0;
  }

  /* 日期范围类占两列 */
  :deep(.el-form--inline > .el-form-item:has(.el-date-editor--daterange)),
  :deep(.el-form--inline > .el-form-item:has(.el-date-editor--datetimerange)),
  :deep(.el-form--inline > .el-form-item:has(.el-date-editor--monthrange)) {
    grid-column: span 2;
  }

  /* 操作区：末行有空位时落在行尾，否则自动另起一行落在行尾 */
  :deep(.el-form-item.portal-filter-actions) {
    display: flex;
    grid-column: -2 / -1;
    width: auto;
    margin: 0;
  }

  :deep(.el-form-item.portal-filter-actions.data-panel-filter-actions-wide) {
    grid-column: -3 / -1;
  }

  :deep(.data-panel__filter-toggle) {
    display: inline-flex;
    align-items: center;
    flex: 0 0 auto;
  }

  :deep(.portal-filter-actions > .el-form-item__content) {
    display: flex;
    flex: 1;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: var(--app-space-8);
    margin-left: 0 !important;
  }

  :deep(.portal-filter-actions .el-button + .el-button) {
    margin-left: 0;
  }
}

.data-panel__toolbar {
  flex-shrink: 0;
  padding: var(--app-space-12) 0 var(--app-space-4);

  /* 表格相关操作：整行右对齐，贴近表格 */
  :deep(.table-actions) {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: var(--app-space-8);
    width: 100%;

    .el-button + .el-button {
      margin-left: 0;
    }
  }
}

.data-panel__body {
  flex: 1;
  min-width: 0;
  min-height: 0;
}

.data-panel__footer {
  flex-shrink: 0;
  margin-top: var(--app-space-8);
  padding-top: var(--app-space-12);
  border-top: 1px solid var(--app-color-border-secondary);

  :deep(.v-pagination) {
    margin: 0;
  }
}

@media (max-width: 768px) {
  .data-panel {
    padding: var(--app-space-12);
  }

  .data-panel__header {
    align-items: flex-start;
    flex-direction: column;
  }

  .data-panel__filter :deep(.el-form-item) {
    display: flex;
    margin-right: 0;
  }

  .data-panel__filter :deep(.el-form-item__content) {
    min-width: 0;
    flex: 1;
  }
}

/* 窗口高度不足时收紧纵向留白，给表体留出至少 5 行。 */
@media (max-height: 560px) {
  .data-panel {
    padding: var(--app-space-12);
  }

  .data-panel__header {
    padding-bottom: var(--app-space-4);
  }

  .data-panel__filter {
    padding: var(--app-space-4) 0;
  }

  .data-panel__toolbar {
    padding: var(--app-space-4) 0 0;
  }

  .data-panel__footer {
    margin-top: var(--app-space-4);
    padding-top: var(--app-space-8);
  }
}
</style>
