<template>
  <div class="dataset-alert" :class="`is-${type}`" role="alert">
    <span v-if="showIcon" class="alert-icon">
      <Icon :icon="iconName" />
    </span>
    <div class="alert-content">
      <slot></slot>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'

/**
 * 4 种类型 alert（与 design/dataset_v1.html #pg-ds .alert 对齐）：
 *  - info:    primary-bg / 蓝字 / 蓝边
 *  - ok:      success-bg / 绿字 / 绿边
 *  - warn:    warning-bg / 橙字 / 橙边
 *  - error:   danger-bg  / 红字 / 红边
 *
 * 使用：
 *   <DatasetAlert type="info">提示文本</DatasetAlert>
 *   <DatasetAlert type="ok" :show-icon="false">…</DatasetAlert>
 */
type AlertType = 'info' | 'ok' | 'warn' | 'error'

const props = withDefaults(
  defineProps<{
    type?: AlertType
    showIcon?: boolean
  }>(),
  {
    type: 'info',
    showIcon: true
  }
)

const ICON_MAP: Record<AlertType, string> = {
  info: 'ep:info-filled',
  ok: 'ep:circle-check-filled',
  warn: 'ep:warning-filled',
  error: 'ep:circle-close-filled'
}

const iconName = computed(() => ICON_MAP[props.type])
</script>

<style scoped>
.dataset-alert {
  display: flex;
  align-items: flex-start;
  gap: var(--app-space-8);
  border-radius: var(--app-radius);
  padding: var(--app-space-8) var(--app-space-12);
  font-size: var(--app-font-size-sm);
  line-height: var(--app-line-height);
}
.alert-icon {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  font-size: var(--app-font-size);
  margin-top: var(--app-border-width);
}
.alert-content {
  flex: 1;
  min-width: 0;
}
.dataset-alert.is-info {
  background: var(--app-color-primary-bg);
  color: var(--app-color-primary);
  border: 1px solid var(--app-color-primary-border);
}
.dataset-alert.is-info .alert-icon {
  color: var(--app-color-primary);
}
.dataset-alert.is-ok {
  background: var(--app-color-success-bg);
  color: var(--app-color-success);
  border: 1px solid var(--app-color-success-border);
}
.dataset-alert.is-ok .alert-icon {
  color: var(--app-color-success);
}
.dataset-alert.is-warn {
  background: var(--app-color-warning-bg);
  color: var(--app-color-warning);
  border: 1px solid var(--app-color-warning-border);
}
.dataset-alert.is-warn .alert-icon {
  color: var(--app-color-warning);
}
.dataset-alert.is-error {
  background: var(--app-color-error-bg);
  color: var(--app-color-error);
  border: 1px solid var(--app-color-error-border);
}
.dataset-alert.is-error .alert-icon {
  color: var(--app-color-error);
}
.dataset-alert :deep(a) {
  color: inherit;
  font-weight: 500;
  cursor: pointer;
}
.dataset-alert :deep(a:hover) {
  opacity: 0.85;
}
</style>
