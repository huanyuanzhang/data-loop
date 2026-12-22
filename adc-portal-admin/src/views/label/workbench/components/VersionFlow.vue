<template>
  <div class="version-flow">
    <div class="version-flow__header">
      <div class="version-flow__header-left">
        <h3 class="version-flow__title">
          <Icon icon="ep:share" class="version-flow__title-icon" />
          版本流转
        </h3>
        <span v-if="activeVersion" class="version-flow__version-tag">
          <Icon icon="ep:tag" /> {{ activeVersion }}
        </span>
      </div>
      <el-button v-if="!loading" text size="small" @click="$emit('view-all')">查看全部</el-button>
    </div>
    <el-skeleton :loading="loading" animated :rows="2">
      <div class="version-flow__diagram">
        <template v-for="(node, i) in nodes" :key="node.key">
          <div
            class="version-flow__node"
            :class="{
              'version-flow__node--active': node.active,
              'version-flow__node--done': node.done,
            }"
          >
            <div class="version-flow__node-dot-wrap">
              <div
                class="version-flow__node-dot"
                :class="{ 'version-flow__node-dot--pulse': node.active }"
              >
                <Icon :icon="node.icon" class="version-flow__node-icon" />
              </div>
            </div>
            <span class="version-flow__node-label">{{ node.label }}</span>
          </div>
          <div v-if="i < nodes.length - 1" class="version-flow__connector">
            <div class="version-flow__connector-line" :class="{ 'version-flow__connector-line--active': nodes[i + 1]?.done }"></div>
          </div>
        </template>
      </div>

      <div class="version-flow__desc">
        <h4 class="version-flow__desc-title">版本生命周期</h4>
        <ul class="version-flow__desc-list">
          <li v-for="node in nodes" :key="node.key" class="version-flow__desc-item">
            <span class="version-flow__desc-stage" :class="{ 'version-flow__desc-stage--active': node.active || node.done }">{{ node.label }}</span>
            <span class="version-flow__desc-text">{{ node.desc }}</span>
          </li>
        </ul>
      </div>
    </el-skeleton>
  </div>
</template>

<script lang="ts" setup>
import { computed } from 'vue'
import type { CategoryOverview, OperationLog } from '@/types/label/workbench'

const props = withDefaults(defineProps<{
  loading?: boolean
  overviews?: CategoryOverview[]
  operations?: OperationLog[]
}>(), {
  loading: false,
  overviews: () => [],
  operations: () => [],
})

defineEmits<{
  (e: 'view-all'): void
}>()

const stages = ['draft', 'pending', 'published', 'rejected', 'deprecated'] as const
type Stage = (typeof stages)[number]

const stageMeta: Record<Stage, { label: string; icon: string; desc: string }> = {
  draft:      { label: '草稿(0)',   icon: 'ep:edit-pen',      desc: '创建版本后可编辑标签树，此时不影响线上' },
  pending:    { label: '待审核(1)', icon: 'ep:view',          desc: '编辑完成后提交审核，等待审核人确认' },
  published:  { label: '已发布(2)', icon: 'ep:circle-check',  desc: '审核通过后发布上线，设为当前生效版本' },
  rejected:   { label: '已驳回(3)', icon: 'ep:close',         desc: '审核不通过，可修改后重新提交' },
  deprecated: { label: '已废弃(4)', icon: 'ep:delete',        desc: '旧版本被新版本替代后废弃' },
}

const activeVersion = computed(() => {
  if (props.overviews.length === 0) return ''
  // status === 1 表示启用
  const active = props.overviews.find(o => o.status === 1)
  return active ? `${active.categoryName}` : ''
})

const currentStage = computed<Stage>(() => {
  if (props.operations.length === 0) return 'draft'
  const last = props.operations[0]
  if (last.action.includes('废弃')) return 'deprecated'
  if (last.action.includes('发布')) return 'published'
  if (last.action.includes('驳回') || (last.action.includes('审核') && last.status === 'failed')) return 'rejected'
  if (last.action.includes('审核') && last.status === 'success') return 'published'
  if (last.action.includes('审核')) return 'pending'
  if (last.action.includes('创建')) return 'draft'
  return 'draft'
})

const nodes = computed(() => {
  const active = currentStage.value
  const activeIdx = stages.indexOf(active)

  return stages.map((key, i) => ({
    key,
    ...stageMeta[key],
    active: key === active,
    done: i < activeIdx,
  }))
})
</script>

<style scoped lang="scss">
.version-flow {
  background: var(--app-color-bg-container);
  border-radius: var(--app-radius);
  padding: var(--app-space-20) var(--app-space-24) var(--app-space-24);
  box-shadow: var(--app-shadow-none);
  border: 1px solid var(--app-color-border-secondary);

  &__header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: var(--app-space-24);
  }

  &__header-left {
    display: flex;
    align-items: center;
    gap: var(--app-space-12);
  }

  &__title {
    font-size: var(--app-font-size-card);
    font-weight: 600;
    color: var(--app-color-text);
    display: flex;
    align-items: center;
    gap: var(--app-space-8);
    margin: 0;
  }

  &__title-icon {
    font-size: var(--app-font-size-lg);
    color: var(--app-color-primary);
  }

  &__version-tag {
    font-size: var(--app-font-size-sm);
    color: var(--app-color-primary);
    background: var(--app-color-primary-bg);
    padding: var(--app-space-2) var(--app-space-10);
    border-radius: var(--app-radius);
    display: inline-flex;
    align-items: center;
    gap: var(--app-space-4);
  }

  &__diagram {
    display: flex;
    align-items: flex-start;
    justify-content: center;
    gap: 0;
    position: relative;
  }

  &__node {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--app-space-4);
    flex: 1;
    max-width: 100px;
    position: relative;
    cursor: default;
  }

  &__node-dot-wrap {
    display: flex;
    align-items: center;
    justify-content: center;
    position: relative;
  }

  &__node-dot {
    width: 42px;
    height: 42px;
    border-radius: var(--app-radius-circle);
    background: var(--app-color-fill-secondary);
    display: flex;
    align-items: center;
    justify-content: center;
    transition: all 0.3s ease;
    position: relative;
    z-index: 1;
    color: var(--app-color-text-tertiary);

    &--pulse {
      animation: pulse-ring 2s ease-in-out infinite;
    }
  }

  &__node--done &__node-dot {
    background: var(--app-color-primary);
    color: var(--app-color-white);
  }

  &__node--active &__node-dot {
    background: var(--app-color-primary);
    color: var(--app-color-white);
    box-shadow: var(--app-shadow-none);
  }

  @keyframes pulse-ring {
    0%   { box-shadow: 0 0 0 0 color-mix(in srgb, var(--app-color-primary) 40%, transparent); }
    70%  { box-shadow: 0 0 0 14px color-mix(in srgb, var(--app-color-primary) 0%, transparent); }
    100% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--app-color-primary) 0%, transparent); }
  }

  &__connector {
    flex: 0 0 48px;
    display: flex;
    align-items: center;
    padding-top: var(--app-space-20);
  }

  &__connector-line {
    width: 100%;
    height: 2px;
    background: var(--app-color-border);
    border-radius: var(--app-radius);
    transition: background 0.3s ease;

    &--active {
      background: var(--app-color-primary);
    }
  }

  &__node-icon {
    font-size: var(--app-font-size-xl);
  }

  &__node-label {
    font-size: var(--app-font-size-sm);
    font-weight: 500;
    color: var(--app-color-text-secondary);
    margin-top: var(--app-space-6);
  }

  &__node--active &__node-label {
    color: var(--app-color-primary);
    font-weight: 600;
  }

  &__node--done &__node-label {
    color: var(--app-color-primary);
  }

  &__desc {
    margin-top: var(--app-space-24);
    background: var(--app-color-bg-container);
    border: 1px solid var(--app-color-border);
    border-radius: var(--app-radius);
    padding: var(--app-space-16);
  }

  &__desc-title {
    font-size: var(--app-font-size);
    font-weight: 600;
    color: var(--app-color-text);
    margin: 0 0 var(--app-space-10);
  }

  &__desc-list {
    list-style: none;
    padding: 0;
    margin: 0;
  }

  &__desc-item {
    padding: var(--app-space-6) 0;
    font-size: var(--app-font-size-description);
    line-height: var(--app-line-height);
    color: var(--app-color-text-secondary);
    display: flex;
    gap: var(--app-space-8);
  }

  &__desc-stage {
    font-weight: 600;
    color: var(--app-color-text-tertiary);
    white-space: nowrap;
    min-width: 52px;

    &--active {
      color: var(--app-color-primary);
    }
  }

  &__desc-text {
    color: var(--app-color-text-secondary);
  }
}
</style>
