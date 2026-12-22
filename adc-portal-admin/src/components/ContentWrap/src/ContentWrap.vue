<script lang="ts" setup>
import { propTypes } from '@/utils/propTypes'
import { useDesign } from '@/hooks/web/useDesign'

defineOptions({ name: 'ContentWrap' })

const { getPrefixCls } = useDesign()

const prefixCls = getPrefixCls('content-wrap')

const props = defineProps({
  title: propTypes.string.def(''),
  message: propTypes.string.def(''),
  description: propTypes.string.def(''),
  bodyStyle: propTypes.object.def(undefined)
})
const slots = useSlots()
const hasHeader = computed(
  () =>
    !!(
      props.title ||
      props.description ||
      slots.header ||
      slots['title-prefix'] ||
      slots['title-suffix']
    )
)
const resolvedBodyStyle = computed(() => props.bodyStyle || {
  padding: hasHeader.value
    ? 'var(--app-space-16) var(--app-space-24) var(--app-space-24)'
    : 'var(--app-space-20) var(--app-space-24) var(--app-space-24)'
})
</script>

<template>
  <ElCard :body-style="resolvedBodyStyle" :class="[prefixCls, 'page-surface']" shadow="never">
    <template v-if="hasHeader" #header>
      <header class="page-surface__header">
        <div class="page-surface__heading-main">
          <div
            v-if="title || message || $slots['title-prefix'] || $slots['title-suffix']"
            class="page-surface__heading"
          >
            <slot name="title-prefix"></slot>
            <span v-if="title" class="page-surface__title">{{ title }}</span>
            <ElTooltip v-if="message" effect="dark" placement="right">
              <template #content><div class="max-w-200px">{{ message }}</div></template>
              <Icon :size="14" icon="ep:question-filled" />
            </ElTooltip>
            <slot name="title-suffix"></slot>
          </div>
          <p v-if="description" class="section-desc">{{ description }}</p>
        </div>
        <div v-if="$slots.header" class="page-surface__actions"><slot name="header"></slot></div>
      </header>
    </template>
    <slot></slot>
  </ElCard>
</template>

<style lang="scss" scoped>
.page-surface {
  margin-bottom: var(--app-space-16);
  border-color: var(--app-color-border);
  border-radius: var(--app-surface-radius);
  box-shadow: none;

  :deep(.el-card__header) {
    padding: var(--app-space-20) var(--app-space-24) 0;
    border: 0;
  }

  :deep(.el-card) {
    background: var(--app-color-fill-quaternary);
    border-radius: var(--app-radius);
    border-color: var(--app-color-border-secondary);
    box-shadow: none;
  }
}

.page-surface__header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--app-space-16);
  padding-bottom: var(--app-space-16);
  border-bottom: 1px solid var(--app-color-border-secondary);
}
.page-surface__heading-main { min-width: 0; }
.page-surface__actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: var(--app-space-8);
}
.page-surface__heading {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--app-space-8);
}

.page-surface__title {
  color: var(--app-color-text);
  font-size: var(--app-font-size-xl);
  line-height: var(--app-line-height-title);
  font-weight: var(--app-font-weight-strong);
}

.section-desc {
  margin: var(--app-space-4) 0 0;
  color: var(--app-color-text-secondary);
  font-size: var(--app-font-size-description);
  line-height: var(--app-line-height-description);
}

@media (max-width: 768px) {
  .page-surface__header { flex-direction: column; }
  .page-surface :deep(.el-card__body),
  .page-surface :deep(.el-card__header) {
    padding: var(--app-space-16) !important;
  }
}
</style>
