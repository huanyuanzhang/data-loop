import { useMediaQuery, useMutationObserver, useResizeObserver } from '@vueuse/core'
import {
  nextTick,
  onActivated,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
  watch,
  type Ref
} from 'vue'

const overflowClass = 'data-panel-filter-overflow'

/** 只收起标准 inline 表单的后续字段；表单项保持挂载，查询与 resetFields 不受影响。 */
export function useResponsiveFilters(host: Ref<HTMLElement | undefined>, enabled: () => boolean) {
  const compact = useMediaQuery('(max-width: 1536px), (max-height: 900px)')
  const expanded = ref(false)
  const overflowCount = ref(0)
  const toggleTarget = shallowRef<HTMLElement>()
  let actionsItem: HTMLElement | undefined
  let markedItems: HTMLElement[] = []
  let frame: number | undefined

  const update = () => {
    const container = host.value
    if (!container?.getClientRects().length) return
    const forms = container.querySelectorAll<HTMLElement>('.el-form--inline')
    const overflow: HTMLElement[] = []
    let nextActions: HTMLElement | undefined

    // 多表单或自定义工作区保留原结构，不推测其布局。
    if (enabled() && compact.value && forms.length === 1) {
      const form = forms[0]
      const layout = getComputedStyle(form)
      const columns = layout.gridTemplateColumns.split(/\s+/).length
      const items = Array.from(form.children).filter(
        (item): item is HTMLElement => item instanceof HTMLElement && item.matches('.el-form-item')
      )
      const actions = items.filter((item) => item.matches('.portal-filter-actions'))
      if (
        layout.display === 'grid' &&
        columns >= 2 &&
        actions.length === 1 &&
        items.at(-1) === actions[0]
      ) {
        const fields: { item: HTMLElement; end: number }[] = []
        let cursor = 0
        for (const item of items) {
          if (item === actions[0] || item.hidden || item.style.display === 'none') continue
          const style = getComputedStyle(item)
          if (style.display === 'none' && !item.classList.contains(overflowClass)) continue
          const spanText = `${style.gridColumnStart} ${style.gridColumnEnd}`.match(/span\s+(\d+)/)
          const span = Math.min(columns, Number(spanText?.[1] || 1))
          if ((cursor % columns) + span > columns) cursor += columns - (cursor % columns)
          cursor += span
          fields.push({ item, end: cursor })
        }
        if (cursor > columns * 2 - 1) {
          // 有溢出时预留两列给展开、查询、重置，日期范围等按实际跨度计算。
          overflow.push(
            ...fields.filter(({ end }) => end > columns * 2 - 2).map(({ item }) => item)
          )
          nextActions = actions[0]
        }
      }
    }

    overflowCount.value = overflow.length
    const hidden = new Set(expanded.value ? [] : overflow)
    for (const item of new Set([...markedItems, ...overflow])) {
      item.classList.toggle(overflowClass, hidden.has(item))
    }
    markedItems = overflow

    if (actionsItem !== nextActions) {
      actionsItem?.classList.remove('data-panel-filter-actions-wide')
      toggleTarget.value?.remove()
      toggleTarget.value = undefined
      actionsItem = nextActions
    }
    if (actionsItem) {
      actionsItem.classList.add('data-panel-filter-actions-wide')
      const content = actionsItem.querySelector<HTMLElement>('.el-form-item__content')
      if (content && !toggleTarget.value) {
        // 插入一个专用 Teleport 挂载点，视觉顺序和键盘顺序都在查询之前。
        const target = document.createElement('span')
        target.className = 'data-panel__filter-toggle'
        const queryButton = content.querySelector(':scope > .el-button--primary')
        content.insertBefore(target, queryButton || content.firstChild)
        toggleTarget.value = target
      }
    }
  }

  const refresh = () => {
    if (frame !== undefined) cancelAnimationFrame(frame)
    frame = requestAnimationFrame(() => {
      frame = undefined
      update()
    })
  }
  watch([compact, expanded, enabled], refresh)
  useResizeObserver(host, refresh)
  // 支持组合筛选组件和异步/v-if 字段；不观察 class，避免自身隐藏样式触发循环。
  useMutationObserver(host, refresh, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['style', 'hidden']
  })
  onMounted(refresh)
  onActivated(async () => {
    await nextTick()
    refresh()
  })
  onBeforeUnmount(() => {
    if (frame !== undefined) cancelAnimationFrame(frame)
    for (const item of markedItems) item.classList.remove(overflowClass)
    actionsItem?.classList.remove('data-panel-filter-actions-wide')
    toggleTarget.value?.remove()
  })

  return { expanded, overflowCount, toggleTarget, refresh }
}
