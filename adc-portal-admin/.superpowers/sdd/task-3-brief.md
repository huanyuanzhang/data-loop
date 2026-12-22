# Task 3: StatCard 组件 — `src/views/label/workbench/components/StatCard.vue`

**Files:**
- Create: `src/views/label/workbench/components/StatCard.vue`

**Interfaces:**
- Consumes: `StatCardProps` from `@/types/label/workbench`
- Produces: 自包含统计卡片组件

- [ ] **Step 1: 创建 StatCard 组件**

```vue
<template>
  <div
    class="stat-card"
    :class="[`stat-card--${size}`]"
    :style="{ '--stat-card-accent': accentColor }"
  >
    <el-skeleton :loading="loading" animated :rows="4">
      <template #default>
        <slot name="icon">
          <div class="stat-card__icon">
            <Icon :icon="icon" />
          </div>
        </slot>
        <div class="stat-card__bar" />
        <div class="stat-card__body">
          <slot name="label">
            <div class="stat-card__label">{{ label }}</div>
          </slot>
          <div class="stat-card__value-row">
            <slot name="value">
              <span class="stat-card__value">
                <CountTo
                  v-if="isNumberVal"
                  :end-val="numericValue"
                  :duration="1500"
                  separator=","
                />
                <span v-else>--</span>
              </span>
            </slot>
            <slot name="suffix">
              <span v-if="suffix" class="stat-card__suffix">{{ suffix }}</span>
            </slot>
            <span v-if="trend" class="stat-card__trend" :class="`stat-card__trend--${trend.direction}`">
              <Icon
                :icon="trend.direction === 'up' ? 'ep:caret-top' : trend.direction === 'down' ? 'ep:caret-bottom' : 'ep:minus'"
              />
              {{ trend.value }}%
            </span>
          </div>
        </div>
        <slot name="extra" />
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
  trend: undefined
})

defineSlots<{
  icon?: () => any
  label?: () => any
  value?: () => any
  suffix?: () => any
  extra?: () => any
}>()

const isNumberVal = computed(() => {
  return !props.loading && typeof props.value === 'number' && !Number.isNaN(props.value)
})

const numericValue = computed(() => {
  if (typeof props.value === 'number') return props.value
  return 0
})
</script>

<style scoped lang="scss">
.stat-card {
  --stat-card-accent: #1890ff;
  position: relative;
  background: var(--el-bg-color);
  border-radius: 8px;
  padding: 20px;
  overflow: hidden;
  transition: box-shadow 0.3s;

  &:hover {
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.08);
  }

  &--small {
    padding: 14px;
  }

  &__bar {
    position: absolute;
    top: 0;
    left: 0;
    width: 4px;
    height: 100%;
    background: var(--stat-card-accent);
    border-radius: 4px 0 0 4px;
  }

  &__icon {
    position: absolute;
    top: 12px;
    right: 16px;
    font-size: 48px;
    color: var(--stat-card-accent);
    opacity: 0.12;
    line-height: 1;
    pointer-events: none;
  }

  &__body {
    position: relative;
    z-index: 1;
  }

  &__label {
    font-size: 14px;
    color: var(--el-text-color-secondary);
    margin-bottom: 8px;
  }

  &__value-row {
    display: flex;
    align-items: baseline;
    gap: 6px;
  }

  &__value {
    font-size: 28px;
    font-weight: 600;
    color: var(--el-text-color-primary);
    line-height: 1.2;
  }

  &__suffix {
    font-size: 14px;
    color: var(--el-text-color-secondary);
  }

  &__trend {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    font-size: 12px;
    margin-left: auto;

    &--up {
      color: var(--el-color-success);
    }

    &--down {
      color: var(--el-color-danger);
    }

    &--flat {
      color: var(--el-text-color-secondary);
    }
  }
}
</style>
```

注：`CountTo` 是项目已有全局组件（`src/components/CountTo/`），会被自动导入，无需手动 import。

- [ ] **Step 2: 验证**

```bash
pnpm.CMD ts:check
```
