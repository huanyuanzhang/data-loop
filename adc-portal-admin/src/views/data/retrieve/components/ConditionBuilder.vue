<template>
  <div class="cb" :class="{ 'cb--standalone': standalone }">
    <div class="cb__panel" v-if="standalone">
      <div class="cb__header">
        <div class="cb__header-left">
          <Icon icon="ep:filter" class="cb__icon" />
          <span class="cb__title">条件构建器</span>
        </div>
        <div class="cb__header-right" v-if="!readonly">
          <el-button size="small" text @click="handleReset">
            <el-icon><RefreshLeft /></el-icon> 重置
          </el-button>
        </div>
      </div>
      <div class="cb__desc">
        可视化添加多个筛选条件，支持 AND / OR 嵌套组合
      </div>
    </div>

    <div class="cb__body">
      <ConditionGroup
        :group="modelValue"
        :readonly="readonly"
        :is-root="true"
        @update:group="handleUpdate"
      />
    </div>
  </div>
</template>

<script lang="ts" setup>
import { RefreshLeft } from '@element-plus/icons-vue'
import type { TagConditionGroup } from '@/types/data/retrieve'
import { createEmptyGroup } from '../config/tag-fields'
import ConditionGroup from './ConditionGroup.vue'

defineOptions({ name: 'ConditionBuilder' })

const props = withDefaults(defineProps<{
  modelValue: TagConditionGroup
  readonly?: boolean
  standalone?: boolean
}>(), {
  readonly: false,
  standalone: true
})

const emit = defineEmits<{
  'update:modelValue': [g: TagConditionGroup]
}>()

function handleUpdate(g: TagConditionGroup) {
  emit('update:modelValue', g)
}

function handleReset() {
  emit('update:modelValue', createEmptyGroup())
}
</script>

<style scoped lang="scss">
.cb {
  &--standalone {
    .cb__panel {
      background: var(--app-color-bg-container);
      border-radius: var(--app-radius);
      border: 1px solid var(--app-color-border-secondary);
      box-shadow: none;
      padding: var(--app-space-16) var(--app-space-16) 0;
      margin-bottom: var(--app-space-12);
    }
  }

  &__header {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  &__header-left {
    display: flex;
    align-items: center;
    gap: var(--app-space-8);
  }

  &__icon {
    font-size: var(--app-font-size-lg);
    color: var(--app-color-primary);
  }

  &__title {
    font-size: var(--app-font-size-card);
    font-weight: 600;
    color: var(--app-color-text);
  }

  &__desc {
    font-size: var(--app-font-size-sm);
    color: var(--app-color-primary);
    margin: var(--app-space-4) 0 var(--app-space-12);
    padding-left: var(--app-space-24);
  }

  &__body {
    padding-left: var(--app-space-4);
  }
}
</style>
