<template>
  <AppDialog
    v-model="visible"
    width="680px"
    top="8vh"
    align-center
    :show-close="true"
    class="version-tree-dialog"
    append-to-body
  >
    <template #header>
      <div class="vtd__header">
        <Icon icon="ep:folder-opened" class="vtd__header-icon" />
        <span class="vtd__header-title">版本目录树</span>
        <el-tag v-if="record" size="small" :type="statusType" effect="light" class="vtd__status-tag portal-status-chip">
          {{ statusText }}
        </el-tag>
        <el-tag v-if="record?.isActive === 1" size="small" type="success" effect="light" class="vtd__active-tag portal-status-chip">
          当前生效
        </el-tag>
      </div>
    </template>

    <div v-if="record" class="vtd__meta">
      <div class="vtd__meta-item">
        <span class="vtd__meta-label">版本号</span>
        <span class="vtd__meta-value vtd__meta-value--code">{{ record.versionCode }}</span>
      </div>
      <div class="vtd__meta-divider"></div>
      <div class="vtd__meta-item">
        <span class="vtd__meta-label">版本名称</span>
        <span class="vtd__meta-value">{{ record.versionName || '-' }}</span>
      </div>
    </div>

    <div class="vtd__body">
      <CategoryTree readonly :version-code="record?.versionCode" />
    </div>
  </AppDialog>
</template>

<script lang="ts" setup>
import AppDialog from '@/components/AppDialog/index.vue'
import { ref, computed } from 'vue'
import type { VersionVO } from '@/types/label/version'
import CategoryTree from '@/views/label/catalog/components/CategoryTree.vue'

defineOptions({ name: 'VersionTreeDialog' })

const visible = ref(false)
const record = ref<VersionVO | null>(null)

const STATUS_MAP: Record<number, { text: string; type: 'info' | 'warning' | 'success' | 'danger' }> = {
  0: { text: '草稿', type: 'info' },
  1: { text: '待审核', type: 'warning' },
  2: { text: '已发布', type: 'success' },
  3: { text: '已驳回', type: 'danger' },
  4: { text: '已废弃', type: 'info' }
}

const statusText = computed(() => STATUS_MAP[record.value?.status ?? 0]?.text ?? '-')
const statusType = computed(() => STATUS_MAP[record.value?.status ?? 0]?.type ?? 'info')

function open(row: VersionVO) {
  record.value = row
  visible.value = true
}

defineExpose({ open })
</script>

<style lang="scss" scoped>
.version-tree-dialog {
  :deep(.el-dialog__header) {
    padding: var(--app-space-16) var(--app-space-20);
    margin: 0;
    border-bottom: 1px solid var(--app-color-border);
  }

  :deep(.el-dialog__body) {
    padding: 0;
  }

  :deep(.el-dialog__footer) {
    display: none;
  }
}

.vtd {
  &__header {
    display: flex;
    align-items: center;
    gap: var(--app-space-8);
  }

  &__header-icon {
    font-size: var(--app-font-size-xl);
    color: var(--app-color-primary);
  }

  &__header-title {
    font-size: var(--app-font-size-lg);
    font-weight: 600;
    color: var(--app-color-text);
    flex: 1;
  }

  &__status-tag,
  &__active-tag {
    font-weight: 600;
  }

  &__meta {
    display: flex;
    align-items: center;
    gap: var(--app-space-16);
    padding: var(--app-space-12) var(--app-space-20);
    background: var(--app-color-bg-container);
    border-bottom: 1px solid var(--app-color-border);
  }

  &__meta-item {
    display: flex;
    align-items: center;
    gap: var(--app-space-8);
    min-width: 0;
  }

  &__meta-label {
    font-size: var(--app-font-size-sm);
    color: var(--app-color-text-secondary);
    flex-shrink: 0;
  }

  &__meta-value {
    font-size: var(--app-font-size-description);
    color: var(--app-color-text);
    font-weight: 500;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;

    &--code {
      font-family: var(--app-font-mono);
      color: var(--app-color-primary);
      background: var(--app-color-primary-bg);
      padding: var(--app-space-2) var(--app-space-8);
      border-radius: var(--app-radius);
      font-size: var(--app-font-size-sm);
    }
  }

  &__meta-divider {
    width: 1px;
    height: 14px;
    background: var(--app-color-primary);
  }

  &__body {
    padding: var(--app-space-16) var(--app-space-20) var(--app-space-20);
    max-height: 65vh;
    overflow: auto;
  }
}
</style>
