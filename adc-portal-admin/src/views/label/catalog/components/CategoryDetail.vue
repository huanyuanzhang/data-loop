<template>
  <div class="cd">
    <div v-if="category" class="cd__card">

      <div class="cd__header">
        <div class="cd__header-left">
          <Icon icon="ep:info-filled" class="cd__header-icon" />
          <span class="cd__title">目录详情</span>
          <el-tag
            class="portal-status-chip"
            :type="category.status === 1 ? 'success' : 'danger'"
            effect="light"
            size="small"
            round
          >
            {{ category.status === 1 ? '已启用' : '已下线' }}
          </el-tag>
        </div>
        <div class="cd__actions">
          <el-tooltip content="新增子目录" placement="top">
            <el-button size="small" type="primary" :disabled="!canAddChild" :icon="FolderAdd" circle @click="$emit('add-child')" />
          </el-tooltip>
          <el-tooltip content="编辑目录" placement="top">
            <el-button size="small" type="warning" :icon="Edit" circle @click="$emit('edit')" />
          </el-tooltip>
          <el-tooltip :content="category.status === 1 ? '下线目录' : '启用目录'" placement="top">
            <el-button
              size="small"
              :icon="category.status === 1 ? CircleCloseFilled : CircleCheckFilled"
              :type="category.status === 1 ? 'warning' : 'success'"
              circle
              @click="$emit('toggle-status')"
            />
          </el-tooltip>
          <el-tooltip content="删除目录" placement="top">
            <el-button size="small" :icon="Delete" type="danger" circle @click="$emit('delete')" />
          </el-tooltip>
        </div>
      </div>

      <div class="cd__grid">
        <div class="cd__field">
          <span class="cd__field-label">目录名称</span>
          <span class="cd__field-value">{{ category.categoryName }}</span>
        </div>
        <div class="cd__field">
          <span class="cd__field-label">目录编码</span>
          <code class="cd__field-code">{{ category.categoryCode }}</code>
        </div>
        <div class="cd__field">
          <span class="cd__field-label">层级</span>
          <span class="cd__field-value">第 {{ category.level }} 级</span>
        </div>
        <div class="cd__field">
          <span class="cd__field-label">排序号</span>
          <span class="cd__field-value">{{ category.sortOrder }}</span>
        </div>
        <div class="cd__field cd__field--span-2">
          <span class="cd__field-label">路径</span>
          <span class="cd__field-value cd__field-value--path">{{ category.categoryPath }}</span>
        </div>
        <div class="cd__field">
          <span class="cd__field-label">状态</span>
          <span class="cd__field-value">
            <el-tag class="portal-status-chip" :type="category.status === 1 ? 'success' : 'danger'" size="small" effect="light" round>
              {{ category.status === 1 ? '启用' : '下线' }}
            </el-tag>
          </span>
        </div>
        <div class="cd__field">
          <span class="cd__field-label">子目录</span>
          <span class="cd__field-value">{{ hasChildrenText }}</span>
        </div>
        <div class="cd__field cd__field--span-2">
          <span class="cd__field-label">描述</span>
          <span class="cd__field-value" :class="{ 'cd__field-value--empty': !category.description }">
            {{ category.description || '暂无描述' }}
          </span>
        </div>
      </div>
    </div>

    <div v-else class="cd__empty">
      <div class="cd__empty-illustration">
        <Icon icon="ep:folder-opened" class="cd__empty-icon" />
      </div>
      <p class="cd__empty-text">选择一个目录查看详情</p>
    </div>
  </div>
</template>

<script lang="ts" setup>
import { computed } from 'vue'
import { FolderAdd, Edit, Delete, CircleCloseFilled, CircleCheckFilled } from '@element-plus/icons-vue'
import type { CatalogCategory } from '@/types/label/catalog'

defineOptions({ name: 'CategoryDetail' })

const props = withDefaults(defineProps<{
  category: CatalogCategory | null
  canAddChild?: boolean
}>(), {
  canAddChild: false,
})

defineEmits<{
  'add-child': []
  edit: []
  'toggle-status': []
  delete: []
}>()

const hasChildrenText = computed(() => {
  if (!props.category) return '无'
  return props.category.hasChildren ? '有' : '无'
})
</script>

<style scoped lang="scss">
.cd {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-16);

  &__card {
    background: var(--app-color-bg-container);
    border-radius: var(--app-radius-surface);
    border: 1px solid var(--app-color-border);
    box-shadow: none;
    overflow: hidden;
    position: relative;
  }


  &__header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: var(--app-space-16) var(--app-space-20);
    border-bottom: 1px solid var(--app-color-border-secondary);
    gap: var(--app-space-16);
    flex-wrap: wrap;
  }

  &__header-left {
    display: flex;
    align-items: center;
    gap: var(--app-space-8);
  }

  &__header-icon {
    font-size: var(--app-font-size-lg);
    color: var(--app-color-primary);
  }

  &__title {
    font-size: var(--app-font-size-card);
    font-weight: 600;
    color: var(--app-color-text);
  }

  &__actions {
    display: flex;
    gap: var(--app-space-6);
  }

  &__grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0 var(--app-space-24);
    padding: var(--app-space-16) var(--app-space-20) var(--app-space-20);
  }

  &__field {
    display: flex;
    flex-direction: column;
    gap: var(--app-space-2);
    padding: var(--app-space-10) 0;
    border-bottom: 1px solid var(--app-color-border-secondary);

    &--span-2 {
      grid-column: 1 / -1;
    }
  }

  &__field-label {
    font-size: var(--app-font-size);
    color: var(--app-color-text-secondary);
  }

  &__field-value {
    font-size: var(--app-font-size);
    color: var(--app-color-text);

    &--path {
      /* 等宽英文/路径按编码字号，比正文小一档 */
      font-size: calc(var(--app-font-size-sm) - 1px);
      color: var(--app-color-text-secondary);
      font-family: var(--app-font-mono);
    }

    &--empty {
      color: var(--app-color-text-secondary);
    }
  }

  &__field-code {
    /* 目录编码等宽文本按 11px，和标签编码保持同一档 */
    font-size: calc(var(--app-font-size-sm) - 1px);
    color: var(--app-color-text);
    background: var(--app-color-fill-alter);
    padding: var(--app-space-2) var(--app-space-8);
    border-radius: var(--app-radius);
    font-family: var(--app-font-mono);
    display: inline-block;
    width: fit-content;
  }

  &__empty {
    background: var(--app-color-bg-container);
    border-radius: var(--app-radius-surface);
    border: 1px solid var(--app-color-border);
    box-shadow: var(--app-shadow-none);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    min-height: 240px;
    gap: var(--app-space-8);
  }

  &__empty-illustration {
    width: 64px;
    height: 64px;
    background: var(--app-color-fill-alter);
    border-radius: var(--app-radius-circle);
    display: flex;
    align-items: center;
    justify-content: center;
  }

  &__empty-icon {
    font-size: var(--app-font-size-heading-2);
    color: var(--app-color-primary);
  }

  &__empty-text {
    font-size: var(--app-font-size);
    color: var(--app-color-text-tertiary);
    margin: 0;
  }
}
@media (max-width: 600px) {
  .cd__grid { grid-template-columns: 1fr; }
  .cd__field--span-2 { grid-column: auto; }
}
</style>
