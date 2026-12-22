<template>
  <div v-loading="loading" class="version-card-list">
    <button
      v-for="item in versions"
      :key="getVersionKey(item)"
      type="button"
      class="version-card"
      :class="{ 'is-selected': isSelected(item) }"
      :disabled="disabled"
      :aria-pressed="isSelected(item)"
      @click="selectVersion(item)"
    >
      <span class="version-card-head">
        <span class="version-card-title">
          <span class="version-badge">V{{ item.version ?? '-' }}</span>
          <el-tag class="portal-status-chip" v-if="isLatest(item)" type="success" effect="light" size="small">最新</el-tag>
        </span>
        <DictTag
          v-if="item.status"
          :type="DICT_TYPE.TRIGGER_CONFIG_VERSION_STATUS"
          :value="item.status"
        />
        <span v-else>-</span>
      </span>
      <span class="version-card-meta">
        <span><Icon icon="ep:user" />{{ item.creator || '-' }}</span>
        <span>
          <Icon icon="ep:calendar" />{{ item.createTime ? formatDate(item.createTime) : '-' }}
        </span>
      </span>
      <span v-if="isSelected(item)" class="version-selected-mark">
        <Icon icon="ep:check" />
      </span>
    </button>
    <el-empty
      v-if="!loading && !versions.length"
      :image-size="64"
      :description="emptyText"
      class="version-empty"
    />
  </div>
</template>

<script lang="ts" setup>
import type { TriggerConfigVersionVO } from '@/api/trigger/config'
import { DICT_TYPE } from '@/utils/dict'
import { formatDate } from '@/utils/formatTime'

defineOptions({ name: 'TriggerReleaseVersionCards' })

const props = withDefaults(
  defineProps<{
    versions: TriggerConfigVersionVO[]
    modelValue?: number | string
    loading?: boolean
    disabled?: boolean
    latestVersion?: number
    emptyText?: string
  }>(),
  {
    modelValue: '',
    loading: false,
    disabled: false,
    emptyText: '暂无可发布版本'
  }
)

const emit = defineEmits<{ 'update:modelValue': [value: number | string] }>()

const getVersionKey = (version: TriggerConfigVersionVO): number | string =>
  version.id ?? `${version.configId}-${version.version}`

const isSelected = (version: TriggerConfigVersionVO) =>
  getVersionKey(version) === props.modelValue
const isLatest = (version: TriggerConfigVersionVO) =>
  props.latestVersion != null && version.version === props.latestVersion

const selectVersion = (version: TriggerConfigVersionVO) => {
  if (props.disabled) return
  emit('update:modelValue', getVersionKey(version))
}
</script>

<style scoped>
.version-card-list {
  display: flex;
  min-height: 104px;
  flex: 1;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: var(--app-space-12);
}

.version-card {
  position: relative;
  display: flex;
  width: 220px;
  min-height: 104px;
  flex-direction: column;
  gap: var(--app-space-12);
  padding: var(--app-space-12);
  border: 1px solid var(--app-color-border);
  border-radius: var(--app-radius);
  background: var(--app-color-bg-container);
  color: var(--app-color-text);
  cursor: pointer;
  font: inherit;
  text-align: left;
  transition:
    border-color 0.18s ease,
    box-shadow 0.18s ease,
    background-color 0.18s ease;
}

.version-card:hover:not(:disabled),
.version-card.is-selected {
  border-color: var(--app-color-primary);
  background: var(--app-color-primary-bg);
  box-shadow: none;
}

.version-card:disabled {
  opacity: 1;
  cursor: default;
}

.version-card-head,
.version-card-title,
.version-card-meta,
.version-card-meta span {
  display: flex;
  align-items: center;
}

.version-card-head {
  justify-content: space-between;
  gap: var(--app-space-10);
}

.version-card-title {
  gap: var(--app-space-8);
}

.version-badge {
  display: inline-flex;
  min-width: 38px;
  height: 26px;
  align-items: center;
  justify-content: center;
  padding: 0 var(--app-space-8);
  border-radius: var(--app-radius);
  background: var(--app-color-primary);
  box-shadow: var(--app-shadow-none);
  color: var(--app-color-white);
  font-size: var(--app-font-size-description);
  font-weight: 700;
}

.version-card-meta {
  flex-direction: column;
  align-items: flex-start;
  gap: var(--app-space-6);
  color: var(--app-color-text-tertiary);
  font-size: var(--app-font-size-sm);
}

.version-card-meta span {
  gap: var(--app-space-4);
}

.version-selected-mark {
  position: absolute;
  right: 10px;
  bottom: 10px;
  display: inline-flex;
  width: 22px;
  height: 22px;
  align-items: center;
  justify-content: center;
  border-radius: var(--app-radius-circle);
  background: var(--app-color-primary);
  color: var(--app-color-white);
  font-size: var(--app-font-size);
}

.version-empty {
  width: 100%;
  padding: var(--app-space-4) 0;
}
</style>
