<script setup lang="ts">
/** 保持 Element Dialog 的原生属性/插槽，供复杂业务弹窗使用统一外观和关闭保护。 */
defineOptions({ name: 'AppDialog', inheritAttrs: false })
const props = withDefaults(defineProps<{ modelValue?: boolean; loading?: boolean }>(), {
  modelValue: false,
  loading: false
})
const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>()
const attrs = useAttrs()
const enabled = (kebab: string, camel: string) => attrs[kebab] !== false && attrs[camel] !== false
// 表单/表格类业务弹窗默认不响应遮罩点击关闭，避免误点空白丢失填写内容；
// 需要点击遮罩关闭时显式传 :close-on-click-modal="true"。
const modalCloseEnabled = (kebab: string, camel: string) => {
  const value = attrs[kebab] ?? attrs[camel]
  return value === true || value === 'true'
}
const close = (done: (cancel?: boolean) => void) => {
  if (props.loading) return
  const beforeClose = attrs['before-close'] || attrs.beforeClose
  if (typeof beforeClose === 'function') beforeClose(done)
  else done()
}
const update = (value: boolean) => {
  if (value || !props.loading) emit('update:modelValue', value)
}
</script>

<template>
  <ElDialog
    v-bind="attrs" :model-value="modelValue" class="app-dialog" align-center
    :close-on-click-modal="!loading && modalCloseEnabled('close-on-click-modal', 'closeOnClickModal')"
    :close-on-press-escape="!loading && enabled('close-on-press-escape', 'closeOnPressEscape')"
    :show-close="!loading && enabled('show-close', 'showClose')" :before-close="close"
    @update:model-value="update">
    <template v-for="(_, name) in $slots" #[name]="slotProps">
      <slot :name="name" v-bind="slotProps || {}"></slot>
    </template>
  </ElDialog>
</template>

<style lang="scss">
.el-dialog.app-dialog {
  max-width: calc(100vw - 32px);
  padding: 0;
  color: var(--app-color-text-secondary);
  background: var(--app-color-bg-elevated);
  border: 1px solid var(--app-color-border);
  border-radius: var(--app-radius);

  > .el-dialog__header {
    padding: var(--app-space-20) var(--app-space-48) var(--app-space-16) var(--app-space-20);
    margin: 0;
    border-bottom: 1px solid var(--app-color-border-secondary);
  }

  > .el-dialog__body {
    max-height: max(120px, calc(100dvh - 220px));
    padding: var(--app-space-20);
    overflow: auto;
  }

  > .el-dialog__footer {
    text-align: right;
    padding: var(--app-space-12) var(--app-space-20);
    border-top: 1px solid var(--app-color-border-secondary);
  }

  &.is-fullscreen {
    display: flex;
    flex-direction: column;
    max-width: none;
    border-radius: 0;

    > .el-dialog__body {
      flex: 1;
      min-height: 0;
      max-height: none;
    }
  }
}
</style>
