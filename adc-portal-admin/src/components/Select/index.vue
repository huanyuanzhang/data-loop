<!--
  增强版 Select：完全兼容 el-select 的入参、事件、插槽与实例方法。

  多选（multiple）时自动获得：
  1. 下拉每一项前的复选框（视觉由 popper 上的 app-select-checkbox 样式提供，选中态直接复用 Element Plus 的 is-selected）；
  2. 下拉顶部的「全选（已选/可选）/ 反选 / 清空」工具条。

  单选时渲染结果与原生 el-select 一致。页面自带 #header 时不注入工具条，避免重复。
-->
<template>
  <ElSelectBase ref="selectRef" v-bind="$attrs" :multiple="multiple" :popper-class="mergedPopperClass">
    <template v-if="hasHeader" #header>
      <div v-if="showToolbar" class="app-select-toolbar">
        <el-checkbox
          :model-value="allOptionsSelected"
          :indeterminate="selectionIndeterminate"
          @change="toggleAllOptions"
        >
          全选（{{ selectedAvailableCount }}/{{ availableOptions.length }}）
        </el-checkbox>
        <div class="app-select-toolbar__actions">
          <el-button link type="primary" @click="invertSelection">反选</el-button>
          <el-button link :disabled="selectedValues.length === 0" @click="clearSelection">
            清空
          </el-button>
        </div>
      </div>
      <slot v-if="$slots.header" name="header"></slot>
    </template>

    <template v-if="$slots.prefix" #prefix><slot name="prefix"></slot></template>
    <template v-if="$slots.empty" #empty><slot name="empty"></slot></template>
    <template v-if="$slots.loading" #loading><slot name="loading"></slot></template>
    <template v-if="$slots.tag" #tag="tagScope"><slot name="tag" v-bind="tagScope"></slot></template>
    <template v-if="$slots.footer" #footer><slot name="footer"></slot></template>

    <slot></slot>
  </ElSelectBase>
</template>

<script lang="ts" setup>
import { ElSelect as ElSelectBase } from 'element-plus'

defineOptions({ name: 'Select', inheritAttrs: false })

const props = defineProps({
  // 与 el-select 一致；声明后需显式传给内部实例
  multiple: {
    type: Boolean,
    default: false
  },
  // 逃生口：多选但不需要全选工具条时传 false；复选框不受影响
  selectAll: {
    type: Boolean,
    default: true
  }
})

const attrs = useAttrs()
const slots = useSlots()
const selectRef = ref<Record<string, any> | null>(null)

const CHECKBOX_POPPER_CLASS = 'app-select-checkbox'

type AttrBag = Record<string, any>
const attrBag = attrs as AttrBag

/** 合并页面已有的 popper-class，保证既有下拉样式不丢 */
const mergedPopperClass = computed(() => {
  const pageClass = attrBag.popperClass
  const pageClasses = Array.isArray(pageClass) ? pageClass.filter(Boolean) : [pageClass]
  return [props.multiple ? CHECKBOX_POPPER_CLASS : '', ...pageClasses].filter(Boolean).join(' ') || undefined
})

/** 当前值：页面通过 v-model / :model-value 传给本组件，这里只读不改 */
const currentValue = computed<any>(() => attrBag.modelValue)

const selectedValues = computed<any[]>(() => (Array.isArray(currentValue.value) ? currentValue.value : []))

const valueKey = computed(() => (typeof attrBag.valueKey === 'string' ? attrBag.valueKey : ''))

/** 兼容 value-key：选项值为对象时按 valueKey 比较 */
const toValueKey = (value: any) => {
  const key = valueKey.value
  return key && value && typeof value === 'object' ? value[key] : value
}

/** 选项来自内部 el-select 已注册的 option 实例，属于扩展点，升级 Element Plus 时需回归 */
const optionList = computed(() => {
  const options = selectRef.value?.optionsArray as any[] | undefined
  if (!Array.isArray(options)) return []
  return options
    .filter((option) => !option.created)
    .map((option) => ({
      value: option.value,
      disabled: Boolean(option.disabled || option.states?.groupDisabled)
    }))
})

const availableOptions = computed(() => optionList.value.filter((option) => !option.disabled))
const availableValues = computed(() => availableOptions.value.map((option) => option.value))

const selectedKeySet = computed(() => new Set(selectedValues.value.map(toValueKey)))

const selectedAvailableCount = computed(
  () => availableValues.value.filter((value) => selectedKeySet.value.has(toValueKey(value))).length
)

const allOptionsSelected = computed(
  () =>
    availableValues.value.length > 0 &&
    selectedAvailableCount.value === availableValues.value.length
)

const selectionIndeterminate = computed(
  () => selectedAvailableCount.value > 0 && !allOptionsSelected.value
)

const showToolbar = computed(
  () =>
    props.multiple &&
    props.selectAll &&
    !slots.header &&
    (availableOptions.value.length > 0 || selectedValues.value.length > 0)
)

const hasHeader = computed(() => showToolbar.value || Boolean(slots.header))

/** 按 el-select 的方式把值回抛给页面：v-model 的 listener 在 attrs 上 */
const applyValue = (nextValue: any[]) => {
  const updateListener = attrBag['onUpdate:modelValue']
  if (typeof updateListener === 'function') updateListener(nextValue)
  else if (Array.isArray(updateListener))
    updateListener.forEach((listener) => typeof listener === 'function' && listener(nextValue))

  const changeListener = attrBag.onChange
  if (typeof changeListener === 'function') changeListener(nextValue)
  else if (Array.isArray(changeListener))
    changeListener.forEach((listener) => typeof listener === 'function' && listener(nextValue))
}

/** 选项列表外的已选值（字典变更、翻页数据、不可用项）在批量操作时保留，和现有 Trigger 页逻辑一致 */
const preservedValues = computed(() => {
  const availableKeySet = new Set(availableValues.value.map(toValueKey))
  return selectedValues.value.filter((value) => !availableKeySet.has(toValueKey(value)))
})

const toggleAllOptions = (checked: boolean | string | number) => {
  applyValue(checked ? [...preservedValues.value, ...availableValues.value] : preservedValues.value)
}

const invertSelection = () => {
  const inverted = availableValues.value.filter((value) => !selectedKeySet.value.has(toValueKey(value)))
  applyValue([...preservedValues.value, ...inverted])
}

const clearSelection = () => {
  applyValue([])
}

/** 透出内部 el-select 实例，页面通过 ref 调用 toggleMenu / popperRef / scrollbarRef 等不受影响 */
const exposedInstance = new Proxy(
  {},
  {
    get: (_target, key) => (selectRef.value as any)?.[key as string],
    has: (_target, key) => key in ((selectRef.value as any) ?? {})
  }
)
defineExpose(exposedInstance)
</script>

<style lang="scss">
// popper 被 teleport 到 body，只能使用非 scoped 样式；作用域由 .app-select-checkbox 保证
.app-select-checkbox {
  .el-select-dropdown__item {
    padding-left: 44px;
  }

  .el-select-dropdown__item::before {
    position: absolute;
    top: 50%;
    left: 20px;
    box-sizing: border-box;
    width: 14px;
    height: 14px;
    content: '';
    background-color: var(--app-color-bg-container);
    border: 1px solid var(--app-color-border);
    border-radius: var(--app-radius);
    transform: translateY(-50%);
    transition:
      background-color var(--app-motion-fast),
      border-color var(--app-motion-fast);
  }

  .el-select-dropdown__item.hover::before {
    border-color: var(--app-color-primary);
  }

  .el-select-dropdown.is-multiple .el-select-dropdown__item.is-selected::before {
    background-color: var(--app-color-primary);
    border-color: var(--app-color-primary);
  }

  // 复刻 Element Plus 的选中勾（原生选择器为 .el-select-dropdown.is-multiple .…is-selected::after），
  // 只挪到左侧 checkbox 内并改成反白色，避免右侧再出现第二个标记。
  .el-select-dropdown.is-multiple .el-select-dropdown__item.is-selected::after {
    right: auto;
    left: 21px;
    background-color: var(--app-color-white);
  }

  .el-select-dropdown__item.is-disabled::before {
    background-color: var(--app-color-fill-quaternary);
    border-color: var(--app-color-border-secondary);
  }
}

.app-select-toolbar {
  display: flex;
  gap: var(--app-space-8);
  align-items: center;
  justify-content: space-between;
  padding: var(--app-space-6) var(--app-space-20);
  border-bottom: 1px solid var(--app-color-border-secondary);
}

.app-select-toolbar__actions {
  display: flex;
  gap: var(--app-space-4);
  align-items: center;
}
</style>