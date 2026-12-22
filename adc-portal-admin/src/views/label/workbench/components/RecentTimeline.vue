<template>
  <div class="recent-timeline">
    <div class="recent-timeline__header">
      <h3 class="recent-timeline__title">
        <Icon icon="ep:clock" class="recent-timeline__title-icon" />
        最近操作
      </h3>
      <el-button text size="small">查看全部</el-button>
    </div>
    <el-skeleton :loading="loading" animated :rows="5" :style="{ '--el-skeleton-row-height': '48px' }">
      <el-timeline>
        <el-timeline-item
          v-for="item in data"
          :key="item.id"
          :timestamp="item.createdAt"
          placement="top"
          :hollow="true"
          :color="dotColor(item.status)"
        >
          <div class="recent-timeline__item">
            <el-tag
              class="portal-status-chip"
              :type="tagType(item.action)"
              size="small"
              effect="light"
              round
            >
              {{ item.action }}
            </el-tag>
            <span class="recent-timeline__desc">
              <span class="recent-timeline__target">{{ item.target }}</span>
              <span class="recent-timeline__operator">— {{ item.operator }}</span>
            </span>
          </div>
        </el-timeline-item>
      </el-timeline>
    </el-skeleton>
  </div>
</template>

<script lang="ts" setup>
import type { OperationLog } from '@/types/label/workbench'

withDefaults(defineProps<{
  data: OperationLog[]
  loading?: boolean
}>(), {
  loading: false,
})

const dotColor = (status?: string) => {
  const map: Record<string, string> = {
    success: '#10B981',
    failed: '#EF4444',
    pending: '#F59E0B',
  }
  return (status && map[status]) || '#6366F1'
}

const tagType = (action: string): 'primary' | 'success' | 'warning' | 'info' | 'danger' => {
  if (action.includes('创建') || action.includes('上传')) return 'primary'
  if (action.includes('发布')) return 'success'
  if (action.includes('审核') || action.includes('提交')) return 'warning'
  if (action.includes('驳回') || action.includes('删除')) return 'danger'
  return 'info'
}
</script>

<style scoped lang="scss">
.recent-timeline {
  background: var(--app-color-bg-container);
  border-radius: var(--app-radius);
  padding: var(--app-space-20);
  box-shadow: var(--app-shadow-none);
  border: 1px solid var(--app-color-border-secondary);

  &__header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: var(--app-space-16);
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

  :deep(.el-timeline) {
    padding-left: 0;

    .el-timeline-item__timestamp {
      color: var(--app-color-primary);
      font-size: var(--app-font-size-sm);
      margin-bottom: var(--app-space-4);
    }
  }

  &__item {
    display: flex;
    align-items: flex-start;
    gap: var(--app-space-8);
    flex-wrap: wrap;
  }

  &__desc {
    color: var(--app-color-text);
    font-size: var(--app-font-size-description);
    line-height: var(--app-line-height);
    flex: 1;
    min-width: 0;
  }

  &__target {
    color: var(--app-color-text);
    font-weight: 500;
  }

  &__operator {
    color: var(--app-color-primary);
  }
}
</style>
