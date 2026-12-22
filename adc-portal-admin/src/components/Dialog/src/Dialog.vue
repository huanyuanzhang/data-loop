<script lang="ts" setup>
import { propTypes } from '@/utils/propTypes'
import { isNumber } from '@/utils/is'

defineOptions({ name: 'Dialog', inheritAttrs: false })
const attrs = useAttrs()
const slots = useSlots()
const emit = defineEmits(['update:modelValue'])
const props = defineProps({
  modelValue: propTypes.bool.def(false),
  title: propTypes.string.def('Dialog'),
  fullscreen: propTypes.bool.def(true),
  width: propTypes.oneOfType([String, Number]).def('560px'),
  scroll: propTypes.bool.def(true),
  maxHeight: propTypes.oneOfType([String, Number]).def('calc(100dvh - 220px)'),
  loading: propTypes.bool.def(false)
})
const isFullscreen = ref(false)
const bodyMaxHeight = computed(() =>
  isFullscreen.value
    ? `calc(100dvh - ${slots.footer ? 160 : 100}px)`
    : isNumber(props.maxHeight)
      ? `${props.maxHeight}px`
      : props.maxHeight
)

const requestClose = () => {
  if (props.loading) return
  const beforeClose = attrs['before-close'] || attrs.beforeClose
  if (typeof beforeClose === 'function') {
    beforeClose(() => emit('update:modelValue', false))
  } else {
    emit('update:modelValue', false)
  }
}
const updateVisible = (visible: boolean) => {
  if (visible || !props.loading) emit('update:modelValue', visible)
}
// 表单/表格类业务弹窗默认不响应遮罩点击关闭，避免误点空白丢失填写内容；
// 需要点击遮罩关闭时显式传 :close-on-click-modal="true"。
const modalCloseEnabled = computed(() => {
  const value = attrs['close-on-click-modal'] ?? attrs.closeOnClickModal
  return value === true || value === 'true'
})
</script>

<template>
  <ElDialog
    v-bind="attrs"
    :model-value="modelValue"
    :title="title"
    :fullscreen="isFullscreen"
    :width="width"
    :close-on-click-modal="!loading && modalCloseEnabled"
    :close-on-press-escape="!loading"
    :before-close="requestClose"
    :show-close="false"
    class="com-dialog"
    align-center
    append-to-body
    destroy-on-close
    lock-scroll
    draggable
    @update:model-value="updateVisible"
  >
    <template #header>
      <div class="com-dialog__heading">
        <span class="com-dialog__title">
          <slot name="title">{{ title }}</slot>
        </span>
        <div class="com-dialog__controls">
          <button
            v-if="fullscreen"
            type="button"
            :disabled="loading"
            :aria-label="isFullscreen ? '退出全屏' : '全屏'"
            @click="isFullscreen = !isFullscreen"
          >
            <Icon :icon="isFullscreen ? 'ep:copy-document' : 'ep:full-screen'" :size="16" />
          </button>
          <button type="button" :disabled="loading" aria-label="关闭弹窗" @click="requestClose">
            <Icon icon="ep:close" :size="18" />
          </button>
        </div>
      </div>
    </template>
    <ElScrollbar v-if="scroll" :max-height="bodyMaxHeight">
      <div class="com-dialog__content"><slot></slot></div>
    </ElScrollbar>
    <div
      v-else
      class="com-dialog__content com-dialog__content--scroll"
      :style="{ maxHeight: bodyMaxHeight }"
    >
      <slot></slot>
    </div>
    <template v-if="slots.footer" #footer>
      <slot name="footer" :loading="loading" :close="requestClose"></slot>
    </template>
  </ElDialog>
</template>

<style lang="scss">
.el-dialog.com-dialog {
  max-width: calc(100vw - 32px);
  padding: 0;
  border: 1px solid var(--app-color-border);
  border-radius: var(--app-radius);

  &.is-fullscreen {
    max-width: none;
    border-radius: 0;
  }

  > .el-dialog__header {
    padding: var(--app-space-16) var(--app-space-20);
    margin: 0;
    border-bottom: 1px solid var(--app-color-border-secondary);
  }

  > .el-dialog__body {
    padding: 0;
  }

  > .el-dialog__footer {
    text-align: right;
    padding: var(--app-space-12) var(--app-space-20);
    border-top: 1px solid var(--app-color-border-secondary);
  }
}

.com-dialog__heading,
.com-dialog__controls {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--app-space-8);
}

.com-dialog__title {
  color: var(--app-color-text);
  font-size: var(--app-font-size-lg);
  font-weight: 600;
}

.com-dialog__controls button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  padding: 0;
  color: var(--app-color-text-tertiary);
  cursor: pointer;
  background: transparent;
  border: 0;
  border-radius: var(--app-radius);

  &:hover:not(:disabled) {
    color: var(--app-color-primary);
    background: var(--app-color-fill-tertiary);
  }

  &:disabled {
    cursor: not-allowed;
    opacity: 0.5;
  }
}

.com-dialog__content {
  padding: var(--app-space-20);
}

.com-dialog__content--scroll {
  overflow-y: auto;
}
</style>
