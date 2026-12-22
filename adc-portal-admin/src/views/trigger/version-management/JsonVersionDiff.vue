<template>
  <div class="version-diff-page">
    <div class="diff-header">
      <div>
        <strong>版本对比：V{{ left.version ?? '-' }} vs V{{ right.version ?? '-' }}</strong>
        <span>左侧为当前选中版本，右侧为所选对比版本</span>
      </div>
      <el-button @click="$emit('close')">退出对比</el-button>
    </div>

    <div class="version-summary-grid">
      <div v-for="item in [left, right]" :key="item.id || item.version" class="version-summary">
        <div class="version-summary__title">
          <el-tag class="portal-status-chip" effect="light">V{{ item.version ?? '-' }}</el-tag>
          <DictTag v-if="item.status" :type="DICT_TYPE.TRIGGER_CONFIG_VERSION_STATUS" :value="item.status" />
        </div>
        <div>创建人：{{ item.creator || '-' }}</div>
        <div>创建时间：{{ item.createTime ? formatDate(item.createTime) : '-' }}</div>
        <div>备注：{{ item.comment || '-' }}</div>
      </div>
    </div>

    <div class="diff-legend">
      <span><i class="legend-block is-removed"></i>仅左侧版本存在</span>
      <span><i class="legend-block is-added"></i>仅右侧版本存在</span>
      <span>配置内容按行对比，空白行表示该侧无此内容</span>
    </div>

    <div class="diff-editor">
      <div class="diff-pane-title">V{{ left.version ?? '-' }}</div>
      <div class="diff-pane-title">V{{ right.version ?? '-' }}</div>
      <template v-for="(row, index) in diffRows" :key="index">
        <div class="diff-line" :class="getLineClass(row.leftType)">
          <span class="line-number">{{ row.leftNumber || '' }}</span>
          <code>{{ row.leftText }}</code>
        </div>
        <div class="diff-line" :class="getLineClass(row.rightType)">
          <span class="line-number">{{ row.rightNumber || '' }}</span>
          <code>{{ row.rightText }}</code>
        </div>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { TriggerConfigVersionVO } from '@/api/trigger/config'
import { DICT_TYPE } from '@/utils/dict'
import { formatDate } from '@/utils/formatTime'

const props = defineProps<{ left: TriggerConfigVersionVO; right: TriggerConfigVersionVO }>()
defineEmits<{ close: [] }>()

type LineType = 'equal' | 'removed' | 'added' | 'empty'
interface DiffRow {
  leftText: string
  rightText: string
  leftNumber?: number
  rightNumber?: number
  leftType: LineType
  rightType: LineType
}

const stringifyConfig = (value?: Record<string, any>) => JSON.stringify(value || {}, null, 2)

const buildDiffRows = (leftText: string, rightText: string): DiffRow[] => {
  const left = leftText.split('\n')
  const right = rightText.split('\n')
  // 超大配置避免构建过大的 LCS 矩阵，退化为同位置逐行比较。
  if (left.length * right.length > 1_500_000) {
    return Array.from({ length: Math.max(left.length, right.length) }, (_, index) => ({
      leftText: left[index] || '',
      rightText: right[index] || '',
      leftNumber: left[index] == null ? undefined : index + 1,
      rightNumber: right[index] == null ? undefined : index + 1,
      leftType: left[index] == null ? 'empty' : left[index] === right[index] ? 'equal' : 'removed',
      rightType: right[index] == null ? 'empty' : left[index] === right[index] ? 'equal' : 'added'
    }))
  }

  const matrix = Array.from({ length: left.length + 1 }, () => new Uint32Array(right.length + 1))
  for (let i = left.length - 1; i >= 0; i--) {
    for (let j = right.length - 1; j >= 0; j--) {
      matrix[i][j] = left[i] === right[j]
        ? matrix[i + 1][j + 1] + 1
        : Math.max(matrix[i + 1][j], matrix[i][j + 1])
    }
  }

  const rows: DiffRow[] = []
  let leftIndex = 0
  let rightIndex = 0
  while (leftIndex < left.length || rightIndex < right.length) {
    if (leftIndex < left.length && rightIndex < right.length && left[leftIndex] === right[rightIndex]) {
      rows.push({
        leftText: left[leftIndex], rightText: right[rightIndex],
        leftNumber: leftIndex + 1, rightNumber: rightIndex + 1,
        leftType: 'equal', rightType: 'equal'
      })
      leftIndex++
      rightIndex++
      continue
    }
    const removed: Array<{ text: string; number: number }> = []
    const added: Array<{ text: string; number: number }> = []
    while (
      leftIndex < left.length && rightIndex < right.length &&
      left[leftIndex] !== right[rightIndex]
    ) {
      if (matrix[leftIndex + 1][rightIndex] >= matrix[leftIndex][rightIndex + 1]) {
        removed.push({ text: left[leftIndex], number: ++leftIndex })
      } else {
        added.push({ text: right[rightIndex], number: ++rightIndex })
      }
    }
    while (leftIndex < left.length && rightIndex >= right.length) {
      removed.push({ text: left[leftIndex], number: ++leftIndex })
    }
    while (rightIndex < right.length && leftIndex >= left.length) {
      added.push({ text: right[rightIndex], number: ++rightIndex })
    }
    for (let index = 0; index < Math.max(removed.length, added.length); index++) {
      rows.push({
        leftText: removed[index]?.text || '', rightText: added[index]?.text || '',
        leftNumber: removed[index]?.number, rightNumber: added[index]?.number,
        leftType: removed[index] ? 'removed' : 'empty',
        rightType: added[index] ? 'added' : 'empty'
      })
    }
  }
  return rows
}

const diffRows = computed(() =>
  buildDiffRows(stringifyConfig(props.left.configJson), stringifyConfig(props.right.configJson))
)
const getLineClass = (type: LineType) => `is-${type}`
</script>

<style scoped>
.version-diff-page { padding: 0 0 var(--app-space-20); }
.diff-header { display: flex; align-items: center; justify-content: space-between; padding: var(--app-space-16) var(--app-space-20); background: var(--app-color-bg-container); border-radius: var(--app-radius); }
.diff-header strong { margin-right: var(--app-space-20); font-size: var(--app-font-size-xl); }
.diff-header span, .version-summary { color: var(--app-color-text-tertiary); }
.version-summary-grid { display: grid; grid-template-columns: 1fr 1fr; gap: var(--app-space-20); margin: var(--app-space-20) 0; }
.version-summary { padding: var(--app-space-16) var(--app-space-24); border: 1px solid var(--app-color-border-secondary); border-radius: var(--app-radius); background: var(--app-color-bg-container); line-height: var(--app-line-height); }
.version-summary__title { display: flex; align-items: center; gap: var(--app-space-10); margin-bottom: var(--app-space-8); }
.diff-legend { display: flex; align-items: center; gap: var(--app-space-24); margin-bottom: var(--app-space-10); color: var(--app-color-text-secondary); }
.diff-legend span { display: inline-flex; align-items: center; gap: var(--app-space-8); }
.legend-block { width: 14px; height: 14px; border-radius: var(--app-radius); }
.legend-block.is-removed { background: var(--app-code-removed-marker); }
.legend-block.is-added { background: var(--app-code-added-marker); }
.diff-editor { display: grid; grid-template-columns: 1fr 1fr; overflow: auto; max-height: calc(100vh - 330px); border: 1px solid var(--app-code-border); border-radius: var(--app-radius); background: var(--app-code-bg); }
.diff-pane-title { position: sticky; top: 0; z-index: 2; padding: var(--app-space-8) var(--app-space-12); color: var(--app-code-text); background: var(--app-code-header-bg); border-bottom: 1px solid var(--app-code-header-border); font-weight: 600; }
.diff-pane-title:nth-child(2) { border-left: 1px solid var(--app-code-header-border); }
.diff-line { display: grid; min-width: 640px; grid-template-columns: 52px 1fr; min-height: 24px; color: var(--app-code-text); background: var(--app-code-bg); font: 13px/24px Consolas, Monaco, 'Courier New', monospace; white-space: pre; }
.diff-line:nth-of-type(even) { border-left: 1px solid var(--app-code-header-border); }
.diff-line.is-removed { background: var(--app-code-removed-bg); }
.diff-line.is-added { background: var(--app-code-added-bg); }
.diff-line.is-empty { background: var(--app-code-empty-bg); }
.line-number { padding-right: var(--app-space-10); color: var(--app-code-line-number); background: var(--app-code-line-number-bg); text-align: right; user-select: none; }
.diff-line code { padding: 0 var(--app-space-12); }
</style>
