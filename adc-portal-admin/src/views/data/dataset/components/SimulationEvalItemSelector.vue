<script setup lang="ts">
import { computed } from 'vue'
import type { LogsimEvaluationConfig } from '@/api/logsim/task'

defineOptions({ name: 'SimulationEvalItemSelector' })

interface SelectedEvaluationItem {
  key: string
  evalName: string
  evalCmd: string
  evalDesc: string
  imageUrl: string
  dockerRunTemplate?: string
}

const props = defineProps<{
  modelValue: SelectedEvaluationItem[]
  configs: LogsimEvaluationConfig[]
  specialEvalCommands?: string[]
  loading?: boolean
}>()

const emit = defineEmits<{
  'update:modelValue': [value: SelectedEvaluationItem[]]
}>()

const selectedKeys = computed(() => props.modelValue.map((item) => item.key))
const specialEvalCommandSet = computed(
  () => new Set((props.specialEvalCommands || []).map((command) => command.trim()).filter(Boolean))
)
const treeData = computed(() =>
  props.configs.map((config) => ({
    id: `group:${config.id}`,
    label: config.name,
    children: config.items.map((item, index) => ({
      id: `${config.id}:${index}`,
      label: formatLabel(item.evalDesc || '', item.evalCmd),
      leaf: true,
      special: specialEvalCommandSet.value.has(item.evalCmd.trim()),
      selectedItem: {
        key: `${config.id}:${index}`,
        evalName: config.name,
        evalCmd: item.evalCmd,
        evalDesc: item.evalDesc || '',
        imageUrl: config.imageUrl,
        dockerRunTemplate: config.dockerRunTemplate
      } satisfies SelectedEvaluationItem
    }))
  }))
)

const formatLabel = (desc: string, command: string) => {
  if (desc && command) return `${desc}:${command}`
  return desc || command || '未命名评测项'
}

const handleCheck = (_data: unknown, state: { checkedNodes: any[] }) => {
  emit(
    'update:modelValue',
    state.checkedNodes
      .filter((node) => node.leaf && node.selectedItem)
      .map((node) => node.selectedItem as SelectedEvaluationItem)
  )
}
</script>

<template>
  <div v-loading="loading" class="evaluation-selector">
    <el-tree
      v-if="treeData.length"
      :data="treeData"
      node-key="id"
      show-checkbox
      default-expand-all
      :default-checked-keys="selectedKeys"
      :props="{ label: 'label', children: 'children' }"
      @check="handleCheck"
    >
      <template #default="{ data }">
        <span class="evaluation-tree-node">
          <span class="evaluation-tree-node__label">{{ data.label }}</span>
          <el-tag
            v-if="data.special"
            class="evaluation-tree-node__tag"
            size="small"
            type="primary"
            effect="light"
          >
            Clip需参数
          </el-tag>
        </span>
      </template>
    </el-tree>
    <el-empty v-else-if="!loading" description="当前任务类型暂无评测配置" :image-size="72" />
  </div>
</template>

<style scoped lang="scss">
.evaluation-selector {
  width: 100%;
  min-height: 120px;
  max-height: 280px;
  padding: var(--app-space-8);
  overflow: auto;
  border: 1px solid var(--app-color-border-secondary);
  border-radius: var(--app-radius);
}

.evaluation-tree-node {
  display: inline-flex;
  flex: 1;
  min-width: 0;
  align-items: center;
  gap: var(--app-space-6);
}

.evaluation-tree-node__label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.evaluation-tree-node__tag {
  flex: none;
  margin-left: auto;
}

.evaluation-selector :deep(.el-tree-node__content) {
  display: flex;
}
</style>
