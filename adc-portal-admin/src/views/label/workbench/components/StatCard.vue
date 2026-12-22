<template>
  <div class="stat-card" :style="{ '--accent': accentColor, '--accent-bg': accentBg }">
    <el-skeleton :loading="loading" animated :rows="3">
      <template #default>
        <div class="stat-card__inner">
          <div class="stat-card__icon-wrap">
            <Icon :icon="icon" class="stat-card__icon" />
          </div>
          <div class="stat-card__body">
            <span class="stat-card__label">{{ label }}</span>
            <div class="stat-card__value-row">
              <span class="stat-card__value">
                <CountTo
                  v-if="isNumberVal"
                  :end-val="numericValue"
                  :duration="1500"
                  separator=","
                />
                <span v-else-if="isStringVal">{{ value }}</span>
                <span v-else>--</span>
              </span>
              <span v-if="suffix && isNumberVal" class="stat-card__suffix">{{ suffix }}</span>
              <span v-if="trend" class="stat-card__trend" :class="`stat-card__trend--${trend.direction}`">
                <Icon :icon="trendIcon" />
                {{ trend.value }}%
              </span>
            </div>
          </div>
        </div>
      </template>
    </el-skeleton>
  </div>
</template>

<script lang="ts" setup>
import { computed } from 'vue'
import type { StatCardProps } from '@/types/label/workbench'

defineOptions({ name: 'StatCard' })

const props = withDefaults(defineProps<StatCardProps>(), {
  suffix: '',
  loading: false,
  size: 'default',
})

const isNumberVal = computed(() => {
  return !props.loading && typeof props.value === 'number' && !Number.isNaN(props.value)
})

const isStringVal = computed(() => {
  return !props.loading && typeof props.value === 'string' && props.value.length > 0
})

const trendIcon = computed(() => {
  if (props.trend?.direction === 'up') return 'ep:caret-top'
  if (props.trend?.direction === 'down') return 'ep:caret-bottom'
  return 'ep:minus'
})

const numericValue = computed(() => {
  if (typeof props.value === 'number') return props.value
  return 0
})

const accentBg = computed(() => {
  const c = props.accentColor
  return `color-mix(in srgb, ${c} 10%, var(--app-color-bg-container))`
})
</script>

<style scoped lang="scss">
.stat-card {
  --accent: var(--app-color-primary);
  --accent-bg: var(--app-color-primary-bg);
  background: var(--app-color-bg-container);
  border-radius: var(--app-radius);
  padding: var(--app-space-20) var(--app-space-24);
  box-shadow: none;
  border: 1px solid var(--app-color-border-secondary);
  transition: all 0.25s ease;

  &:hover {
    transform: translateY(-3px);
    box-shadow: var(--app-shadow-none);
    border-color: var(--app-color-border);
  }

  &__inner {
    display: flex;
    align-items: center;
    gap: var(--app-space-16);
  }

  &__icon-wrap {
    width: 48px;
    height: 48px;
    border-radius: var(--app-radius-surface);
    background: var(--accent-bg);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    transition: transform 0.25s ease;
  }

  .stat-card:hover &__icon-wrap {
    transform: scale(1.05);
  }

  &__icon {
    font-size: var(--app-font-size-heading-3);
    color: var(--accent);
  }

  &__body {
    flex: 1;
    min-width: 0;
  }

  &__label {
    font-size: var(--app-font-size-description);
    color: var(--app-color-text-secondary);
    display: block;
    margin-bottom: var(--app-space-4);
    line-height: var(--app-line-height);
  }

  &__value-row {
    display: flex;
    align-items: baseline;
    gap: var(--app-space-6);
  }

  &__value {
    font-size: var(--app-font-size-heading-2);
    font-weight: 700;
    color: var(--app-color-text);
    line-height: 1.2;
    letter-spacing: -0.02em;

    /* 字符串值（如版本号 v1.0.0）自动缩小字号 */
    :deep(span:not([class*='count-to'])) {
      &:only-child {
        font-size: var(--app-font-size-heading-3);
      }
    }
  }

  &__suffix {
    font-size: var(--app-font-size-description);
    color: var(--app-color-primary);
  }

  &__trend {
    display: inline-flex;
    align-items: center;
    gap: var(--app-space-2);
    font-size: var(--app-font-size-sm);
    font-weight: 500;
    margin-left: auto;
    padding: var(--app-space-2) var(--app-space-8);
    border-radius: var(--app-radius);

    &--up {
      color: var(--app-color-success);
      background: var(--app-color-success-bg);
    }

    &--down {
      color: var(--app-color-error);
      background: var(--app-color-bg-container);
    }
  }
}
</style>
