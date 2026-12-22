<template>
  <div class="tt">
    <div class="tt__card">

      <div class="tt__header">
        <div class="tt__header-left">
          <Icon icon="ep:collection-tag" class="tt__header-icon" />
          <span class="tt__title">标签列表</span>
          <span v-if="tags.length" class="tt__count">{{ tags.length }} 项</span>
        </div>
        <el-tooltip v-if="canManage" content="新增标签" placement="top">
          <el-button size="small" type="primary" :icon="Plus" circle @click="$emit('add')" />
        </el-tooltip>
        <el-tag class="portal-status-chip" v-else type="info" effect="light" size="small">
          仅叶子目录可管理标签
        </el-tag>
      </div>

      <el-table
        v-loading="loading"
        border
        :data="tags"
        style="width: 100%"
        empty-text="该目录下暂无标签"
      >
        <el-table-column label="标签名称" prop="tagName" min-width="140">
          <template #default="{ row }">
            <span class="tt__tag-name">{{ row.tagName }}</span>
          </template>
        </el-table-column>
        <el-table-column label="值类型" width="240" align="center">
          <template #default="{ row }">
            <el-tag class="portal-status-chip" :type="valueTypeTagType(row.valueType)" size="small" effect="light" round>
              {{ row.valueType }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="标签值" min-width="220">
          <template #default="{ row }">
            <div class="tt__values">
              <template v-if="row.valueType === 'ENUM' && Array.isArray(row.valueConfig) && row.valueConfig.length">
                <span class="tt__values-text">{{ row.valueConfig.slice(0, 3).join('、') }}</span>
                <el-tooltip
                  v-if="row.valueConfig.length > 3"
                  effect="light"
                  placement="top"
                  :show-after="200"
                  popper-class="ttv-value-tooltip"
                >
                  <template #content>
                    <div class="ttv">
                      <div class="ttv__title">全部标签值 · {{ row.valueConfig.length }} 项</div>
                      <div class="ttv__list">
                        <span v-for="(v, i) in row.valueConfig" :key="i" class="ttv__chip">{{ v }}</span>
                      </div>
                    </div>
                  </template>
                  <span class="tt__values-more">等 {{ row.valueConfig.length }} 项</span>
                </el-tooltip>
              </template>
              <template v-else-if="row.valueType === 'NUMBER' && row.valueConfig && typeof row.valueConfig === 'object' && !Array.isArray(row.valueConfig)">
                <span class="tt__values-text">
                  {{ row.valueConfig.min !== undefined && row.valueConfig.min !== null ? row.valueConfig.min : '-∞' }}
                  ~
                  {{ row.valueConfig.max !== undefined && row.valueConfig.max !== null ? row.valueConfig.max : '+∞' }}
                </span>
                <span v-if="row.valueUnit" class="tt__values-more">{{ row.valueUnit }}</span>
              </template>
              <span v-else class="tt__values-hint">未配置</span>
            </div>
          </template>
        </el-table-column>
        <el-table-column label="状态" width="210" align="center">
          <template #default="{ row }">
            <span class="tt__status-dot" :class="row.status === 1 ? 'tt__status-dot--on' : 'tt__status-dot--off'"></span>
          </template>
        </el-table-column>
        <el-table-column fixed="right" label="操作" width="260" align="center">
          <template #default="{ row }">
            <div class="tt__actions">
              <el-tooltip content="编辑标签" placement="top">
                <el-button size="small" :icon="Edit" circle @click="$emit('edit', row)" />
              </el-tooltip>
              <el-tooltip content="删除标签" placement="top">
                <el-button size="small" :icon="Delete" type="danger" circle @click="$emit('delete', row)" />
              </el-tooltip>
            </div>
          </template>
        </el-table-column>
      </el-table>

      <div v-if="total > 0" class="tt__pagination">
        <Pagination
          :page="currentPage"
          :limit="pageSize"
          :total="total"
          :page-sizes="[10, 20, 50, 100]"
          @update:page="(val: number) => $emit('page-change', val)"
          @update:limit="(val: number) => $emit('size-change', val)"
        />
      </div>
    </div>
  </div>
</template>

<script lang="ts" setup>
import { Plus, Edit, Delete } from '@element-plus/icons-vue'
import type { CatalogTag, ValueType } from '@/types/label/catalog'

defineOptions({ name: 'TagTable' })

withDefaults(defineProps<{
  tags: CatalogTag[]
  loading?: boolean
  canManage?: boolean
  currentPage?: number
  pageSize?: number
  total?: number
}>(), {
  loading: false,
  canManage: false,
  currentPage: 1,
  pageSize: 10,
  total: 0,
})

defineEmits<{
  add: []
  edit: [tag: CatalogTag]
  delete: [tag: CatalogTag]
  'page-change': [page: number]
  'size-change': [size: number]
}>()

type TagType = 'primary' | 'success' | 'warning' | 'danger' | 'info'

const valueTypeColorMap: Partial<Record<ValueType, TagType>> = {
  ENUM: 'warning',
  NUMBER: 'primary',
  STRING: 'primary',
  BOOL: 'success'
}

function valueTypeTagType(vt: ValueType): TagType {
  return valueTypeColorMap[vt] ?? 'info'
}
</script>

<style scoped lang="scss">
.tt {
  &__card {
    background: var(--app-color-bg-container);
    border-radius: var(--app-radius-surface);
    border: 1px solid var(--app-color-border);
    box-shadow: none;
    overflow: hidden;
  }


  &__header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: var(--app-space-16) var(--app-space-20) var(--app-space-12);
  }

  &__header-left {
    display: flex;
    align-items: center;
    gap: var(--app-space-8);
  }

  &__header-icon {
    font-size: var(--app-font-size-lg);
    color: var(--app-color-success);
  }

  &__title {
    font-size: var(--app-font-size-card);
    font-weight: 600;
    color: var(--app-color-text);
  }

  &__count {
    font-size: var(--app-font-size-sm);
    color: var(--app-color-text-secondary);
    background: var(--app-color-fill-alter);
    padding: var(--app-border-width) var(--app-space-8);
    border-radius: var(--app-radius);
  }

  :deep(.el-table) {
    --el-table-bg-color: transparent;
    --el-table-tr-bg-color: transparent;

    .el-table__body tr {
      transition: background 0.12s ease;

      &:hover td {
        background: var(--app-color-bg-container) !important;
      }
    }
  }

  &__tag-name {
    font-weight: 500;
    color: var(--app-color-text);
  }

  &__code {
    /* 标签编码等宽文本按 11px，和目录树标签行保持一致 */
    font-size: calc(var(--app-font-size-sm) - 1px);
    color: var(--app-color-text-secondary);
    background: var(--app-color-fill-alter);
    padding: var(--app-border-width) var(--app-space-6);
    border-radius: var(--app-radius);
    font-family: var(--app-font-mono);
  }

  &__values {
    display: flex;
    align-items: center;
    gap: var(--app-space-6);
    flex-wrap: wrap;
  }

  &__values-text {
    font-size: var(--app-font-size-sm);
    color: var(--app-color-text-secondary);
  }

  &__values-more {
    font-size: var(--app-font-size-sm);
    color: var(--app-color-text-secondary);
    background: var(--app-color-fill-alter);
    padding: 0 var(--app-space-6);
    border-radius: var(--app-radius);
    white-space: nowrap;
  }

  &__values-hint {
    font-size: var(--app-font-size-sm);
    color: var(--app-color-text-secondary);
  }

  &__status-dot {
    display: inline-block;
    width: 8px;
    height: 8px;
    border-radius: var(--app-radius-circle);

    &--on { background: var(--app-color-success); }
    &--off { background: var(--app-color-error); }
  }

  &__actions {
    display: flex;
    gap: var(--app-space-4);
    justify-content: center;
  }

  &__pagination {
    :deep(.v-pagination) { margin: 0; }
    padding: var(--app-space-12) var(--app-space-20);
    border-top: 1px solid var(--app-color-border-secondary);
  }
}
</style>

<style lang="scss">
/* 标签值 tooltip：popper 挂载于 body，需非 scoped 样式 */
.ttv-value-tooltip {
  &.el-popper {
    padding: var(--app-space-12) var(--app-space-16);
    max-width: 380px;
    background: var(--app-color-bg-elevated);
    border: 1px solid var(--app-color-primary-border);
    border-radius: var(--app-radius);
    box-shadow: var(--app-shadow-none);
  }

  .el-popper__arrow::before {
    background: var(--app-color-bg-elevated);
    border-color: var(--app-color-primary-border);
  }
}

.ttv {
  &__title {
    font-size: var(--app-font-size-sm);
    font-weight: 500;
    color: var(--app-color-text-tertiary);
    margin-bottom: var(--app-space-10);
  }

  &__list {
    display: flex;
    flex-wrap: wrap;
    gap: var(--app-space-6);
    max-height: 240px;
    overflow-y: auto;
    padding-right: var(--app-space-2);
  }

  &__chip {
    font-size: var(--app-font-size-sm);
    line-height: 1.5;
    color: var(--app-color-text-secondary);
    background: var(--app-color-fill-tertiary);
    border: 1px solid var(--app-color-border-secondary);
    padding: var(--app-space-2) var(--app-space-10);
    border-radius: var(--app-radius);
    white-space: nowrap;
  }
}
</style>
