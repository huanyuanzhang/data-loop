<template>
  <div class="cg" :class="{ 'cg--root': isRoot }">
    <div class="cg__group" :class="{ 'cg__group--root': isRoot, 'cg__group--collapsed': collapsed, 'cg__group--empty': isEmpty && !readonly }">
      <!-- 左侧逻辑列（空状态下隐藏） -->
      <div class="cg__logic-col" v-if="!(isEmpty && !readonly)" @click="!readonly && toggleLogic()">
        <div class="cg__logic-line cg__logic-line--top"></div>
        <div class="cg__logic-word" :title="readonly ? '' : '点击切换且/或'">
          {{ group.logic === 'AND' ? '且' : '或' }}
        </div>
        <div class="cg__logic-line cg__logic-line--bottom"></div>
      </div>

      <!-- 右侧内容区 -->
      <div class="cg__content">
        <!-- 非根节点的 header（根节点不显示 header） -->
        <div v-if="!isRoot" class="cg__content-header">
          <el-button
            :icon="collapsed ? Plus : Minus"
            circle
            size="small"
            text
            class="cg__toggle"
            @click="collapsed = !collapsed"
          />
          <span class="cg__content-title">条件组</span>
          <span class="cg__content-summary" v-if="collapsed">{{ summaryText }}</span>
          <el-button v-if="!readonly" size="small" text type="danger" class="cg__remove-btn" @click="$emit('remove')">删除此组</el-button>
        </div>

        <div v-show="!collapsed" class="cg__content-body">
          <template v-if="isEmpty && !readonly">
            <div class="cg__empty">
              <el-button size="small" type="primary" plain @click="addCondition">+ 添加条件</el-button>
            </div>
          </template>
          <template v-else>
            <ConditionRow
              v-for="(cond, idx) in group.conditions"
              :key="`cond-${idx}`"
              :condition="cond"
              :readonly="readonly"
              :show-add-buttons="!readonly"
              :disable-add-group="depth >= 2"
              @update:condition="(c) => updateCondition(idx, c)"
              @remove="removeCondition(idx)"
              @add-condition="addCondition"
              @add-group="addChildGroup"
            />
            <ConditionGroup
              v-for="(child, ci) in group.children"
              :key="`child-${ci}`"
              :group="child"
              :readonly="readonly"
              :is-root="false"
              :depth="isRoot ? 1 : depth + 1"
              @update:group="(g) => updateChild(ci, g)"
              @remove="removeChild(ci)"
            />
          </template>
        </div>
      </div>
    </div>
  </div>
</template>

<script lang="ts" setup>
import { ref, computed } from 'vue'
import { Plus, Minus } from '@element-plus/icons-vue'
import type { TagConditionGroup, TagLogic } from '@/types/data/retrieve'
import { createEmptyCondition, createEmptyGroup } from '../config/tag-fields'
import ConditionRow from './ConditionRow.vue'

defineOptions({ name: 'ConditionGroup' })

const props = withDefaults(defineProps<{
  group: TagConditionGroup
  readonly?: boolean
  isRoot?: boolean
  depth?: number
}>(), {
  readonly: false,
  isRoot: false,
  depth: 0
})

const emit = defineEmits<{
  'update:group': [g: TagConditionGroup]
  remove: []
}>()

const collapsed = ref(false)

const isEmpty = computed(() => props.group.conditions.length === 0 && props.group.children.length === 0)

const summaryText = computed(() => {
  const parts: string[] = []
  if (props.group.conditions.length) parts.push(`${props.group.conditions.length} 个条件`)
  if (props.group.children.length) parts.push(`${props.group.children.length} 个条件组`)
  return parts.join('，')
})

function setLogic(logic: TagLogic) {
  if (props.readonly) return
  emit('update:group', { ...props.group, logic })
}

function toggleLogic() {
  setLogic(props.group.logic === 'AND' ? 'OR' : 'AND')
}

function addCondition() {
  emit('update:group', {
    ...props.group,
    conditions: [...props.group.conditions, createEmptyCondition()]
  })
}

function removeCondition(idx: number) {
  const newConditions = props.group.conditions.filter((_, i) => i !== idx)
  const newGroup = { ...props.group, conditions: newConditions }
  if (newConditions.length === 0 && props.group.children.length === 0 && !props.isRoot) {
    emit('remove')
    return
  }
  emit('update:group', newGroup)
}

function updateCondition(idx: number, cond: TagConditionGroup['conditions'][number]) {
  const newConditions = [...props.group.conditions]
  newConditions[idx] = cond
  emit('update:group', { ...props.group, conditions: newConditions })
}

function addChildGroup() {
  emit('update:group', {
    ...props.group,
    children: [...props.group.children, createEmptyGroup()]
  })
}

function removeChild(ci: number) {
  const newChildren = props.group.children.filter((_, i) => i !== ci)
  const newGroup = { ...props.group, children: newChildren }
  if (newChildren.length === 0 && props.group.conditions.length === 0 && !props.isRoot) {
    emit('remove')
    return
  }
  emit('update:group', newGroup)
}

function updateChild(ci: number, child: TagConditionGroup) {
  const newChildren = [...props.group.children]
  newChildren[ci] = child
  emit('update:group', { ...props.group, children: newChildren })
}
</script>

<style scoped lang="scss">
.cg {
  position: relative;

  &__group {
    display: flex;
    align-items: stretch;
    border: 1px solid var(--app-color-border);
    border-radius: var(--app-radius);
    background: var(--app-color-bg-container);
    overflow: hidden;

    &--root {
      border: none;
      background: transparent;
    }

    &--empty {
      border: 1px dashed var(--app-color-primary-border);
      background: var(--app-color-bg-container);
    }
  }

  &__logic-col {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    width: 36px;
    background: var(--app-color-bg-container);
    cursor: pointer;
    user-select: none;
    position: relative;
    padding: var(--app-space-8) 0;

    &:hover .cg__logic-word {
      background: var(--app-color-primary);
      color: var(--app-color-white);
    }
  }

  &__logic-line {
    flex: 1;
    width: 2px;
    background: var(--app-color-primary-bg);
    min-height: 8px;
  }

  &__logic-word {
    width: 24px;
    height: 24px;
    border-radius: var(--app-radius);
    background: var(--app-color-bg-container);
    border: 2px solid var(--app-color-primary-border);
    color: var(--app-color-primary);
    font-size: var(--app-font-size-sm);
    font-weight: 700;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    margin: var(--app-space-4) 0;
    transition: all 0.15s ease;
  }

  &__content {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }

  &__content-header {
    display: flex;
    align-items: center;
    gap: var(--app-space-6);
    padding: var(--app-space-6) var(--app-space-10);
    background: var(--app-color-fill-alter);
    border-bottom: 1px solid var(--app-color-border);
  }

  &__toggle {
    color: var(--app-color-text-secondary);
    padding: var(--app-space-2);

    &:hover {
      color: var(--app-color-primary);
    }
  }

  &__content-title {
    font-size: var(--app-font-size-description);
    font-weight: 600;
    color: var(--app-color-primary);
  }

  &__content-summary {
    font-size: var(--app-font-size-sm);
    color: var(--app-color-primary);
  }

  &__remove-btn {
    margin-left: auto;
  }

  &__content-body {
    display: flex;
    flex-direction: column;
    gap: var(--app-space-8);
    padding: var(--app-space-10) var(--app-space-12);
  }

  &__empty {
    padding: var(--app-space-8) var(--app-space-10);
    text-align: center;
    display: flex;
    align-items: center;
    justify-content: center;
  }
}
</style>
