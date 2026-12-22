<template>
  <div class="overview-table">
    <div class="overview-table__header">
      <h3 class="overview-table__title">
        <Icon icon="ep:grid" class="overview-table__title-icon" />
        目录概览
      </h3>
    </div>
    <el-table
      border
      :data="data"
      v-loading="loading"
      style="width: 100%"
      height="550"
      @row-click="handleRowClick"
    >
      <el-table-column label="目录名称" min-width="140">
        <template #default="{ row }">
          <div class="overview-table__name-cell">
            <div
              class="overview-table__accent-bar"
              :style="{ background: rowGradient(row) }"
            ></div>
            <span class="overview-table__name">{{ row.categoryName }}</span>
          </div>
        </template>
      </el-table-column>
      <el-table-column prop="categoryCode" label="编码" min-width="120" />
      <el-table-column prop="childCategoryCount" label="二级目录数" min-width="100" align="right" />
      <el-table-column prop="tagCount" label="标签数" min-width="100" align="right">
        <template #default="{ row }">
          <span class="overview-table__count">{{ row.tagCount?.toLocaleString() }}</span>
        </template>
      </el-table-column>
      <el-table-column label="状态" min-width="100">
        <template #default="{ row }">
          <el-tag
            class="portal-status-chip"
            :type="statusMeta(row.status).tagType"
            size="small"
            effect="light"
            round
          >
            {{ statusMeta(row.status).label }}
          </el-tag>
        </template>
      </el-table-column>
    </el-table>
  </div>
</template>

<script lang="ts" setup>
import type { CategoryOverview, CategoryStatus, CategoryStatusMeta } from '@/types/label/workbench'

withDefaults(defineProps<{
  data: CategoryOverview[]
  loading?: boolean
}>(), {
  loading: false,
})

/**
 * 状态映射表（预留扩展接口）
 * 后续后端新增状态时，只需在此处补充即可
 */
const STATUS_META_MAP: Record<number, CategoryStatusMeta> = {
  0: { label: '下线',   tagType: 'info',    color: 'var(--app-color-info)' },
  1: { label: '启用',   tagType: 'success', color: 'var(--app-color-success)' },
  2: { label: '审核中', tagType: 'warning', color: 'var(--app-color-warning)' }
}

const DEFAULT_STATUS_META: CategoryStatusMeta = {
  label: '未知',
  tagType: 'primary',
  color: 'var(--app-color-primary)'
}

/**
 * 根据状态值获取元信息（label / tagType / color）
 */
function statusMeta(status: CategoryStatus): CategoryStatusMeta {
  return STATUS_META_MAP[status] ?? DEFAULT_STATUS_META
}

const rowGradient = (row: CategoryOverview) => statusMeta(row.status).color


const emit = defineEmits<{
  (e: 'row-click', row: CategoryOverview): void
}>()

const handleRowClick = (row: CategoryOverview) => {
  emit('row-click', row)
}
</script>

<style scoped lang="scss">
.overview-table {
  background: var(--app-color-bg-container);
  border-radius: var(--app-radius);
  padding: var(--app-space-4) 0 0;
  box-shadow: var(--app-shadow-none);
  border: 1px solid var(--app-color-border-secondary);

  &__header {
    padding: var(--app-space-16) var(--app-space-20) 0;
    margin-bottom: var(--app-space-4);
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

  :deep(.el-table) {
    --el-table-bg-color: transparent;
    --el-table-tr-bg-color: transparent;

    .el-table__body tr {
      transition: background 0.15s ease;
      cursor: pointer;

      &:hover td {
        background: var(--app-color-bg-container) !important;
      }
    }

    /* 表格内部滚动条美化 */
    .el-table__body-wrapper {
      &::-webkit-scrollbar {
        width: 6px;
      }
      &::-webkit-scrollbar-thumb {
        background: var(--app-color-primary);
        border-radius: var(--app-radius);
        &:hover {
          background: var(--app-color-primary);
        }
      }
      &::-webkit-scrollbar-track {
        background: transparent;
      }
    }
  }

  &__name-cell {
    display: flex;
    align-items: center;
    gap: var(--app-space-10);
  }

  &__accent-bar {
    width: 3px;
    height: 20px;
    border-radius: var(--app-radius);
    flex-shrink: 0;
  }

  &__name {
    font-weight: 500;
    color: var(--app-color-text);
    font-size: var(--app-font-size);
  }

  &__count {
    font-weight: 500;
    color: var(--app-color-text);
  }
}
</style>
