<template>
  <div class="catalog-tag">
    <div class="catalog-tag__main">
      <span class="catalog-tag__name" :title="tag.tagName">{{ tag.tagName }}</span>
      <el-tooltip
        v-if="tag.tagLevelProgress?.isTagged"
        effect="light"
        placement="top"
        :show-after="200"
        popper-class="catalog-tag-progress-tooltip"
      >
        <template #content>
          <div class="catalog-tag-progress">
            <div
              v-for="row in progressRows(tag.tagLevelProgress)"
              :key="row.label"
              class="catalog-tag-progress__row"
            >
              {{ row.label }}：{{ row.value }}
            </div>
          </div>
        </template>
        <span class="catalog-tag__tagged-dot" role="img" aria-label="已打标"></span>
      </el-tooltip>
      <code class="catalog-tag__code" :title="tag.tagCode">{{ tag.tagCode || '—' }}</code>
      <span class="catalog-tag__count">{{ tag.countText }}</span>
      <span v-if="editable" class="catalog-tag__actions">
        <el-button link type="primary" size="small" @click="emit('edit', tag)">
          编辑
        </el-button>
        <el-button link type="danger" size="small" @click="emit('delete', tag)">
          删除
        </el-button>
      </span>
    </div>
    <div class="catalog-tag__values">
      <template v-for="chip in tag.chips" :key="`${tag.key}-${chip.key}`">
        <el-tooltip
          v-if="chip.progress"
          effect="light"
          placement="top"
          :show-after="200"
          popper-class="catalog-tag-progress-tooltip"
        >
          <template #content>
            <div class="catalog-tag-progress">
              <div
                v-for="row in progressRows(chip.progress)"
                :key="row.label"
                class="catalog-tag-progress__row"
              >
                {{ row.label }}：{{ row.value }}
              </div>
            </div>
          </template>
          <span
            class="catalog-tag__chip"
            :class="{ 'catalog-tag__chip--tagged': chip.progress.isTagged }"
          >
            {{ chip.label }}
          </span>
        </el-tooltip>
        <span v-else class="catalog-tag__chip">{{ chip.label }}</span>
      </template>
      <span v-if="!tag.chips.length" class="catalog-tag__empty">
        {{ tag.emptyValueText || '未配置' }}
      </span>
    </div>
  </div>
</template>

<script lang="ts" setup>
import type { CatalogTagRow } from '../composables/useCatalogData'
import type { TagValueProgress } from '@/types/label/catalog'

defineOptions({ name: 'CatalogTagRow' })

defineProps<{
  tag: CatalogTagRow
  editable: boolean
}>()

const emit = defineEmits<{
  edit: [tag: CatalogTagRow]
  delete: [tag: CatalogTagRow]
}>()

interface ProgressRow {
  label: string
  value: string
}

const countFormatter = new Intl.NumberFormat('en-US')

const formatCount = (value: number): string => {
  const count = Number(value)
  return countFormatter.format(Number.isFinite(count) ? count : 0)
}

/** 固定三行中文文案；数字统一千分位，供 chip 与 NUMBER/STRING 状态标识共用。 */
const progressRows = (progress?: TagValueProgress): ProgressRow[] => {
  if (!progress) return []
  return [
    { label: 'tagger 打标 clip 数', value: formatCount(progress.taggedClipCnt) },
    { label: '有标签值的 clip 数', value: formatCount(progress.taggedValuedClipCnt) },
    { label: '已打标帧数', value: formatCount(progress.taggedFrameCnt) }
  ]
}
</script>

<style scoped lang="scss">
.catalog-tag {
  min-width: 0;
  /* 稿：.tagrow border-left 3px solid #eaeef2、padding 7px 0 7px 12px、margin 5px 0 */
  margin: 5px 0;
  padding: 7px 0 7px 12px;
  border-left: 3px solid var(--catalog-line);
  font-size: 14px;
  line-height: 1.65;

  &__main {
    /* 稿：.th display flex、flex-wrap wrap、align-items baseline、gap 8px、padding 0 0 5px、透明无边框 */
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 8px;
    min-width: 0;
    padding: 0 0 5px;
    background: transparent;
    border: 0;
  }

  &__name {
    /* 稿：.tn font-size 14px、font-weight 700、color #1f2328 */
    color: var(--catalog-text);
    font-size: 14px;
    line-height: inherit;
    font-weight: 700;
  }

  &__code {
    /* 稿：.tc font-family ui-monospace,Menlo,monospace、font-size 11.5px、color #8b949e */
    color: var(--catalog-text-tertiary);
    font-family: ui-monospace, Menlo, monospace;
    font-size: 11.5px;
    line-height: inherit;
  }

  &__count {
    /* 稿：.tp font-size 11.5px、color #656d76、margin-left auto */
    margin-left: auto;
    color: var(--catalog-text-secondary);
    font-size: 11.5px;
    line-height: inherit;
    white-space: nowrap;
  }

  &__actions {
    display: inline-flex;
    align-self: center;
    align-items: center;
    gap: var(--app-space-4);
    flex-wrap: wrap;

    :deep(.el-button + .el-button) {
      margin-left: 0;
    }
  }

  &__values {
    /* 稿：.chips display flex、flex-wrap wrap、gap 5px */
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
  }

  &__chip {
    /* 稿：.chip font-size 12.5px、padding 2.5px 9px、border-radius 12px、border 1px solid #d0d7de、background #fff、行高继承 */
    padding: 2.5px 9px;
    color: var(--catalog-text);
    font-size: 12.5px;
    line-height: inherit;
    background: var(--catalog-chip-bg);
    border: 1px solid var(--catalog-chip-border);
    border-radius: 12px;
  }

  &__chip--tagged {
    color: var(--app-color-success-active);
    background: var(--app-color-success-bg);
    border-color: var(--app-color-success-border);
  }

  &__tagged-dot {
    display: inline-flex;
    flex: none;
    align-self: center;
    align-items: center;
    justify-content: center;
    width: 14px;
    height: 14px;
    cursor: help;

    &::before {
      content: '';
      width: 6px;
      height: 6px;
      background: var(--app-color-success);
      border-radius: var(--app-radius-circle);
    }
  }

  &__empty {
    /* 稿：.small font-size 12px、color #656d76 */
    color: var(--catalog-text-secondary);
    font-size: 12px;
    line-height: 1.65;
  }
}
</style>

<style lang="scss">
/* tooltip 内容挂载在 body，需非 scoped 样式；固定左对齐、1.6 行高。 */
.catalog-tag-progress-tooltip.el-popper.is-light {
  max-width: 320px;
  color: var(--app-color-text);
  background: var(--app-color-bg-elevated);
  border: 1px solid var(--app-color-border-secondary);
}

.catalog-tag-progress-tooltip.el-popper.is-light .el-popper__arrow::before {
  background: var(--app-color-bg-elevated);
  border-color: var(--app-color-border-secondary);
}

.catalog-tag-progress {
  font-size: var(--app-font-size-sm);
  line-height: 1.6;
  text-align: left;
  white-space: nowrap;

  &__row {
    line-height: 1.6;
    text-align: left;
  }
}
</style>
